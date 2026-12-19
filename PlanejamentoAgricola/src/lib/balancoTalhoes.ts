import {campoNaData, type DiaCampo, type HistoricoCampo} from "./chuvaCampo";
import {kcDoCiclo, type CicloCana, type MeteoDia, type ModoMeteo} from "./balancoDiario";
import type {ConfigKc} from "./balancoHidrico";

export type IrrigacaoDia = {FAZENDA:number; TALHAO:number; DIA:string; ID:string;
  AREA:number|null; VOLUME:number|null; AREAS_DISTINTAS?:number};
const positivo=(v:number|null|undefined):v is number=>v!=null && Number.isFinite(v) && v>0;
const valido=(v:number|null|undefined):v is number=>v!=null && Number.isFinite(v) && v>=0;
const soma=(vs:(number|null)[]):number|null=>vs.length && vs.every(v=>v!=null)
  ? (vs as number[]).reduce((a,b)=>a+b,0) : null;
const diasEntre=(inicio:string,fim:string)=>{
  const ds:string[]=[];
  for(let t=Date.parse(inicio);t<=Date.parse(fim);t+=86400000) ds.push(new Date(t).toISOString().slice(0,10));
  return ds;
};
export type DiaBalanco = {
  dia:string; inicioCiclo:string|null; idade:number|null; fase:string|null; kc:number|null;
  chuvaObservada:number|null; chuvaEstimada:number|null; origemChuva:string;
  chuva:number|null; areaIrrigada:number|null; volume:number|null; laminaAplicada:number|null;
  irrigacao:number|null; estadoIrrigacao:string; eto:number|null; etc:number|null;
  aporte:number|null; saldo:number|null; atendimento:number|null; acumulado:number|null;
  faltas:string[];
};
export type TalhaoBalanco = {
  chave:string; fazenda:number; talhao:number; area:number|null; dias:DiaBalanco[];
  areaIrrigada:number|null; volume:number|null; laminaAplicada:number|null; irrigacao:number|null;
  chuvaObservada:number|null; chuvaEstimada:number|null; chuva:number|null; eto:number|null;
  etc:number|null; aporte:number|null; saldo:number|null; atendimento:number|null;
  saldoComparavel:number|null; diasComparaveis:number;
  cobertura:number; qualidade:string[]; inicioCiclo:string|null; idade:number|null; fase:string|null; kc:number|null;
};
type Entrada = {
  inicio:string; fim:string; hoje:string; modo:ModoMeteo; lotes:{chave:string;area:number|null}[];
  ciclos:CicloCana[]; meteo:MeteoDia[]; historico:HistoricoCampo[]; chuva:DiaCampo[];
  irrigacoes:IrrigacaoDia[]; irrigacaoDisponivel:boolean; config:ConfigKc;
};

export function calcularBalancoTalhoes(p:Entrada):TalhaoBalanco[] {
  const ciclos=new Map(p.ciclos.map(c=>[c.FAZENDA+":"+c.TALHAO,c]));
  const meteo=new Map(p.meteo.map(m=>[m.fazenda+"|"+m.dia+"|"+m.fonte,m]));
  const chuva=new Map(p.chuva.map(d=>[d.campo+"|"+d.dia,d]));
  const datas=diasEntre(p.inicio,p.fim).filter(d=>p.modo==="historico"?d<p.hoje:d>=p.hoje);
  const campos=new Map(datas.map(d=>[d,campoNaData(p.historico,d)]));
  const aplicacoes=new Map<string,Map<string,IrrigacaoDia>>();
  for(const a of p.irrigacoes) {
    const k=a.FAZENDA+":"+a.TALHAO+"|"+a.DIA;
    const grupo=aplicacoes.get(k)??new Map<string,IrrigacaoDia>();
    const ant=grupo.get(a.ID);
    // Uma chave de área pode aparecer para vários equipamentos.
    if(ant && (ant.VOLUME!==a.VOLUME || ant.AREA!==a.AREA))
      grupo.set(a.ID,{...a,VOLUME:null,AREA:null});
    else if(!ant) grupo.set(a.ID,a);
    aplicacoes.set(k,grupo);
  }
  const unicos=new Map(p.lotes.map(l=>[l.chave,l]));
  return [...unicos.values()].map(l=>{
    const [fazenda,talhao]=l.chave.split(":").map(Number);
    const ciclo=ciclos.get(l.chave);
    const area=positivo(ciclo?.AREA)?ciclo.AREA:null;
    let acumulado:number|null=0;
    const dias:DiaBalanco[]=datas.map(dia=>{
      const faltas:string[]=[];
      const met=meteo.get(fazenda+"|"+dia+"|"+(p.modo==="historico"?"archive":"forecast"));
      const campo=campos.get(dia)?.get(fazenda);
      const leitura=campo?chuva.get(campo+"|"+dia):undefined;
      const observada=p.modo==="historico" && valido(leitura?.mm)?leitura.mm:null;
      const estimada=observada==null && valido(met?.chuva)?met.chuva:null;
      const chuvaDia=observada??estimada;
      const origemChuva=observada!=null ? "Campo "+campo+" · "+leitura!.pontos.join(", ")
        : estimada!=null ? "Open-Meteo · "+p.modo : "Indisponível";
      if(chuvaDia==null) faltas.push("Precipitação");
      const k=kcDoCiclo(dia,ciclo,{coeficientes:p.config.coeficientes,faseMes:{}});
      const inicioCiclo=[ciclo?.PLANTIO,ciclo?.ULTIMO_CORTE].filter((s):s is string=>
        !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && s>"1900-01-01" && s<=dia).sort().at(-1)??null;
      if(k.kc==null) faltas.push("Data de plantio ou último corte / Kc");
      const eto=valido(met?.eto)?met.eto:null;
      if(eto==null) faltas.push("ETo");
      const etc=eto!=null && k.kc!=null ? eto*k.kc : null;
      const ops=[...(aplicacoes.get(l.chave+"|"+dia)?.values()??[])];
      const volumeValido=ops.every(a=>valido(a.VOLUME) && positivo(a.AREA) && (a.AREAS_DISTINTAS??1)<=1);
      const conhecido=p.irrigacaoDisponivel && volumeValido && (ops.length>0 || p.modo==="historico");
      const volume=conhecido ? ops.reduce((s,a)=>s+(a.VOLUME??0),0) : null;
      const areaIrrigada=conhecido ? ops.reduce((s,a)=>s+(a.AREA??0),0) : null;
      const estadoIrrigacao=!p.irrigacaoDisponivel || !volumeValido ? "Indisponível"
        : ops.length ? "Apontada" : "Sem apontamento";
      if(estadoIrrigacao!=="Apontada") faltas.push(estadoIrrigacao==="Sem apontamento"
        ? "Irrigação sem apontamento (zero registrado)" : "Irrigação indisponível");
      if(area==null) faltas.push("Área cadastrada");
      const irrigacao=volume!=null && area!=null ? volume/(area*10) : null;
      const laminaAplicada=volume!=null && positivo(areaIrrigada) ? volume/(areaIrrigada*10) : null;
      const aporte=chuvaDia!=null && irrigacao!=null ? chuvaDia+irrigacao : null;
      const saldo=aporte!=null && etc!=null ? aporte-etc : null;
      acumulado=acumulado!=null && saldo!=null ? acumulado+saldo : null;
      return {dia,inicioCiclo,idade:k.idade,fase:k.fase,kc:k.kc,chuvaObservada:observada,
        chuvaEstimada:estimada,origemChuva,chuva:chuvaDia,areaIrrigada,volume,laminaAplicada,
        irrigacao,estadoIrrigacao,eto,etc,aporte,saldo,atendimento:aporte!=null && positivo(etc)?aporte/etc*100:null,
        acumulado,faltas};
    });
    const total=(key:"chuva"|"eto"|"etc"|"aporte"|"saldo"|"irrigacao"|"volume"|"areaIrrigada")=>soma(dias.map(d=>d[key]));
    const parcela=(key:"chuvaObservada"|"chuvaEstimada")=>{
      const vals=dias.map(d=>d[key]).filter(valido);
      return vals.length ? vals.reduce((a,b)=>a+b,0) : null;
    };
    const volume=total("volume"), areaIrrigada=total("areaIrrigada"), aporte=total("aporte"), etc=total("etc");
    const ultimo=dias.at(-1);
    const qualidade=[...new Set(dias.flatMap(d=>d.faltas))];
    if(dias.some(d=>d.chuvaEstimada!=null)) qualidade.push("Chuva estimada Open-Meteo");
    if(p.modo==="previsao") qualidade.push("Previsão meteorológica");
    const comparaveis=dias.filter(d=>d.saldo!=null);
    return {chave:l.chave,fazenda,talhao,area,dias,volume,areaIrrigada,
      laminaAplicada:volume!=null && positivo(areaIrrigada)?volume/(areaIrrigada*10):null,
      irrigacao:total("irrigacao"),chuvaObservada:parcela("chuvaObservada"),chuvaEstimada:parcela("chuvaEstimada"),
      chuva:total("chuva"),eto:total("eto"),etc,aporte,saldo:total("saldo"),
      atendimento:aporte!=null && positivo(etc)?aporte/etc*100:null,
      saldoComparavel:comparaveis.length?comparaveis.reduce((s,d)=>s+d.saldo!,0):null,
      diasComparaveis:comparaveis.length,
      cobertura:dias.length?100*dias.filter(d=>d.chuvaObservada!=null).length/dias.length:0,
      qualidade,inicioCiclo:ultimo?.inicioCiclo??null,idade:ultimo?.idade??null,fase:ultimo?.fase??null,kc:ultimo?.kc??null};
  });
}

export function consolidarBalancoTalhoes(talhoes:TalhaoBalanco[]) {
  const area=talhoes.reduce((s,t)=>s+(t.area??0),0);
  const areaCompleta=area>0 && talhoes.every(t=>positivo(t.area));
  const media=(valores:{area:number|null;v:number|null}[])=>areaCompleta && valores.length &&
    valores.every(x=>positivo(x.area) && x.v!=null)
    ? valores.reduce((s,x)=>s+x.area!*x.v!,0)/area : null;
  const total=(k:"chuva"|"irrigacao"|"eto"|"etc"|"aporte"|"saldo")=>media(talhoes.map(t=>({area:t.area,v:t[k]})));
  const meses=[...new Set(talhoes.flatMap(t=>t.dias.map(d=>d.dia.slice(0,7))))].sort();
  const linhas=meses.map(mes=>{
    const parcial=talhoes.map(t=>({area:t.area,dias:t.dias.filter(d=>d.dia.startsWith(mes))}));
    const valor=(k:"chuva"|"irrigacao"|"eto"|"etc"|"aporte"|"saldo")=>
      media(parcial.map(t=>({area:t.area,v:soma(t.dias.map(d=>d[k]))})));
    return {mes,chuva:valor("chuva"),irrigacao:valor("irrigacao"),eto:valor("eto"),
      etc:valor("etc"),aporte:valor("aporte"),saldo:valor("saldo"),
      estimado:parcial.some(t=>t.dias.some(d=>d.chuvaEstimada!=null || d.estadoIrrigacao==="Sem apontamento"))};
  });
  const aporte=total("aporte"), etc=total("etc");
  const negativos=talhoes.filter(t=>t.saldo!=null && t.saldo<0 && positivo(t.area));
  const areaConhecida=talhoes.reduce((s,t)=>s+(t.saldo!=null?(t.area??0):0),0);
  const saldoComparavel=media(talhoes.map(t=>({area:t.area,v:t.saldoComparavel})));
  return {area:areaCompleta?area:null,linhas,chuva:total("chuva"),irrigacao:total("irrigacao"),saldoComparavel,
    eto:total("eto"),etc,aporte,saldo:total("saldo"),atendimento:aporte!=null && positivo(etc)?aporte/etc*100:null,
    cobertura:media(talhoes.map(t=>({area:t.area,v:t.cobertura}))),
    percentualAreaNegativa:areaCompleta && areaConhecida===area ? 100*negativos.reduce((s,t)=>s+t.area!,0)/area : null,
    areaConhecida,ranking:negativos.sort((a,b)=>a.saldo!-b.saldo!)};
}
