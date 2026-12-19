import {campoNaData, type DiaCampo, type HistoricoCampo} from "./chuvaCampo";
import type {MesAgua} from "./laminaBiometria";
import {fases, type ConfigKc} from "./balancoHidrico";

export type CicloCana = {FAZENDA:number; TALHAO:number; PLANTIO:string|null; ULTIMO_CORTE:string|null; AREA?:number|null};
export type MeteoDia = {fazenda:number; dia:string; fonte:string; eto:number|null; chuva:number|null};
export type ModoMeteo = "historico" | "previsao";
export const kcReferencia:Record<string,string> = {
  Inicial:"0,40", Desenvolvimento:"0,80", "Pleno desenvolvimento":"1,25", Maturação:"0,75",
};
const diaMs=86400000;
const valido=(v:number|null|undefined):v is number=>v!=null && Number.isFinite(v) && v>=0;
const soma=(v:(number|null)[])=>v.length && v.every(x=>x!=null) ? (v as number[]).reduce((a,b)=>a+b,0) : null;

// Durações indicativas, ajustáveis por fase mensal no painel.
export function kcDoCiclo(dia:string, ciclo:CicloCana|undefined, config:ConfigKc) {
  const inicio=[ciclo?.PLANTIO,ciclo?.ULTIMO_CORTE].filter((s):s is string=>
    !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && s>"1900-01-01" && s<=dia).sort().at(-1);
  const idade=inicio ? Math.floor((Date.parse(dia)-Date.parse(inicio))/diaMs) : null;
  const manual=config.faseMes[dia.slice(0,7)];
  const fase=manual || (idade==null ? null : idade<60 ? fases[0] : idade<180 ? fases[1] : idade<330 ? fases[2] : fases[3]);
  const coef=(f:string)=>{
    const v=Number((config.coeficientes[f] || kcReferencia[f] || "").replace(",","."));
    return Number.isFinite(v) && v>0 ? v : null;
  };
  const kc=fase ? coef(fase) : null;
  return {fase,kc,idade};
}

type Entrada = {
  meses:MesAgua[]; inicio:string; fim:string; hoje:string; modo:ModoMeteo;
  lotes:{chave:string; area:number|null}[]; ciclos:CicloCana[]; meteo:MeteoDia[];
  historico:HistoricoCampo[]; dias:DiaCampo[]; config:ConfigKc;
  irrigacaoDisponivel:boolean; chuvaDisponivel:boolean;
};

export function balancoDiario(p:Entrada) {
  const ciclos=new Map(p.ciclos.map(c=>[c.FAZENDA+":"+c.TALHAO,c]));
  const meteo=new Map(p.meteo.map(m=>[m.fazenda+"|"+m.dia+"|"+m.fonte,m]));
  const chuva=new Map(p.dias.map(d=>[d.campo+"|"+d.dia,d]));
  const area=p.lotes.reduce((s,l)=>s+(valido(l.area)?l.area:0),0);
  const areaValida=area>0 && p.lotes.every(l=>valido(l.area) && l.area>0);
  const linhas=p.meses.map(m=>{
    const faltas=new Set<string>(), chuvas:(number|null)[]=[], chuvasRegistradas:number[]=[], etos:(number|null)[]=[], etcs:(number|null)[]=[];
    const campos=new Set<string>(), pontos=new Set<string>(), fasesUsadas=new Set<string>();
    let dias=0;
    let coberturaObservada=0,diasEstimados=0,areaDiasEstimada=0,coberturaTotal=0;
    const datasIncompletas:string[]=[];
    const saldosComparaveis:number[]=[], aportesComparaveis:number[]=[], etcsComparaveis:number[]=[];
    for (let t=Date.parse(p.inicio+"T00:00:00Z");t<=Date.parse(p.fim+"T00:00:00Z");t+=diaMs) {
      const dia=new Date(t).toISOString().slice(0,10);
      if (dia.slice(0,7)!==m.mes || (p.modo==="historico" ? dia>=p.hoje : dia<p.hoje)) continue;
      dias++;
      const mapaCampo=campoNaData(p.historico,dia);
      let c=0,pesoChuva=0,pesoObservado=0,pesoEstimado=0,e=0,et=0, chuvaOk=areaValida, etoOk=areaValida, etcOk=areaValida;
      if (!areaValida) faltas.add("Área física de um ou mais talhões");
      for (const lote of p.lotes) {
        if (!(lote.area!=null && lote.area>0)) continue;
        const fazenda=Number(lote.chave.split(":")[0]), peso=lote.area/area;
        const fonte=p.modo==="historico" ? "archive" : "forecast";
        const met=meteo.get(fazenda+"|"+dia+"|"+fonte);
        if (p.modo==="historico") {
          const campo=mapaCampo.get(fazenda);
          const leitura=campo ? chuva.get(campo+"|"+dia) : undefined;
          if (campo) campos.add(campo);
          if (leitura && valido(leitura.mm)) {
            c+=leitura.mm*peso; pesoChuva+=peso; pesoObservado+=peso;
            leitura.pontos.forEach(x=>pontos.add(x));
          } else if (valido(met?.chuva)) {
            c+=met.chuva*peso; pesoChuva+=peso; pesoEstimado+=peso;
          } else {
            chuvaOk=false;
            faltas.add(!p.chuvaDisponivel ? "Consulta de pluviômetros e chuva Open-Meteo: "+fazenda :
              !campo ? "Vínculo Campo/fazenda e chuva Open-Meteo: "+fazenda : "Chuva observada e Open-Meteo: "+campo+" / "+fazenda);
          }
        } else if (!valido(met?.chuva)) {chuvaOk=false;faltas.add("Previsão de chuva: fazenda "+fazenda);}
        else {c+=met.chuva*peso;pesoChuva+=peso;pesoEstimado+=peso;}
        if (!valido(met?.eto)) {etoOk=false;etcOk=false;faltas.add("ETo "+fonte+": fazenda "+fazenda);continue;}
        e+=met.eto*peso;
        const ciclo=kcDoCiclo(dia,ciclos.get(lote.chave),p.config);
        if (ciclo.fase) fasesUsadas.add(ciclo.fase);
        if (ciclo.kc==null) {etcOk=false;faltas.add("Fase/Kc: talhão "+lote.chave);}
        else et+=met.eto*ciclo.kc*peso;
      }
      if (!chuvaOk || !etoOk || !etcOk) datasIncompletas.push(dia);
      if (areaValida) coberturaObservada+=pesoObservado;
      if (areaValida) coberturaTotal+=pesoChuva;
      if (pesoEstimado>0) {diasEstimados++;areaDiasEstimada+=pesoEstimado;}
      if (areaValida && pesoChuva>0) chuvasRegistradas.push(c/pesoChuva);
      const aplicacoesDia=m.operacoes.filter(o=>o.DIA===dia);
      if (p.modo==="historico" && p.irrigacaoDisponivel && chuvaOk && pesoEstimado===0 && etcOk) {
        const aguaDia=aplicacoesDia.reduce((s,o)=>s+o.VOLUME,0)/(10*area);
        aportesComparaveis.push(c+aguaDia);
        etcsComparaveis.push(et);
        saldosComparaveis.push(c+aguaDia-et);
      }
      chuvas.push(chuvaOk?c:null); etos.push(etoOk?e:null); etcs.push(etcOk?et:null);
    }
    const chuvaMes=soma(chuvas), eto=soma(etos), etc=soma(etcs);
    const chuvaRegistrada=chuvasRegistradas.length ? chuvasRegistradas.reduce((a,b)=>a+b,0) : null;
    const saldoParcial=saldosComparaveis.length ? saldosComparaveis.reduce((a,b)=>a+b,0) : null;
    const aporteParcial=aportesComparaveis.reduce((a,b)=>a+b,0), etcParcial=etcsComparaveis.reduce((a,b)=>a+b,0);
    const operacoes=m.operacoes.filter(o=>p.modo==="historico" ? o.DIA<p.hoje : o.DIA>=p.hoje);
    const irrigacao=p.irrigacaoDisponivel && areaValida && (operacoes.length || p.modo==="historico")
      ? operacoes.reduce((s,o)=>s+o.VOLUME,0)/(10*area) : null;
    if (dias && irrigacao==null) faltas.add("Irrigação registrada ou área física");
    const aporte=soma([chuvaMes,irrigacao]);
    const saldo=aporte!=null && etc!=null ? aporte-etc : null;
    return {mes:m.mes,dias,coberturaObservada,coberturaTotal,diasEstimados,areaDiasEstimada,chuva:chuvaMes,chuvaRegistrada,diasChuva:chuvasRegistradas.length,
      diasChuvaCompleta:chuvas.filter(v=>v!=null).length,
      saldoParcial,diasComparaveis:saldosComparaveis.length,aporteComparavel:aporteParcial,etcComparavel:etcParcial,
      atendimentoParcial:etcParcial>0 ? aporteParcial/etcParcial*100 : null,irrigacao,eto,etc,aporte,saldo,
      atendimento:aporte!=null && etc!=null && etc>0 ? aporte/etc*100 : null,
      faltas:[...faltas],datasIncompletas,campos:[...campos],pontos:[...pontos],fases:[...fasesUsadas],kc:null,fase:null};
  }).filter(m=>m.dias>0);
  const total=(k:"chuva"|"irrigacao"|"eto"|"etc"|"aporte"|"saldo")=>soma(linhas.map(m=>m[k]));
  const aporte=total("aporte"), etc=total("etc");
  const chuvaRegistrada=linhas.some(m=>m.chuvaRegistrada!=null) ? linhas.reduce((s,m)=>s+(m.chuvaRegistrada??0),0) : null;
  const saldoParcial=linhas.some(m=>m.saldoParcial!=null) ? linhas.reduce((s,m)=>s+(m.saldoParcial??0),0) : null;
  const aporteComparavel=linhas.reduce((s,m)=>s+m.aporteComparavel,0);
  const etcComparavel=linhas.reduce((s,m)=>s+m.etcComparavel,0);
  return {linhas,chuva:total("chuva"),chuvaRegistrada,diasChuva:linhas.reduce((s,m)=>s+m.diasChuva,0),
    coberturaPluviometrica:linhas.length ? 100*linhas.reduce((s,m)=>s+m.coberturaObservada,0)/linhas.reduce((s,m)=>s+m.dias,0) : null,
    coberturaComplementada:linhas.length ? 100*linhas.reduce((s,m)=>s+m.coberturaTotal,0)/linhas.reduce((s,m)=>s+m.dias,0) : null,
    diasEstimados:linhas.reduce((s,m)=>s+m.diasEstimados,0),
    diasChuvaCompleta:linhas.reduce((s,m)=>s+m.diasChuvaCompleta,0),
    saldoParcial,diasComparaveis:linhas.reduce((s,m)=>s+m.diasComparaveis,0),
    atendimentoParcial:etcComparavel>0 ? aporteComparavel/etcComparavel*100 : null,
    dias:linhas.reduce((s,m)=>s+m.dias,0),irrigacao:total("irrigacao"),eto:total("eto"),etc,aporte,saldo:total("saldo"),
    atendimento:aporte!=null && etc!=null && etc>0 ? aporte/etc*100 : null};
}
