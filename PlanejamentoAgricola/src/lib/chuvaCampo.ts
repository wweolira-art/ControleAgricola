export type HistoricoCampo = {FAZENDA:number; CAMPO:string; INICIO:string; FIM:string|null};
export type LeituraPonto = {FAZENDA:number; PONTO:string; DIA:string; MM:number};
export type DiaCampo = {campo:string; dia:string; mm:number; pontos:string[]};
export type LoteCampo = {chave:string; area:number|null};
export type ChuvaMensalCampo = {mm:number|null; completa:boolean; pontos:string[]; campos:string[]};

export function campoNaData(historico:HistoricoCampo[], dia:string) {
  const campos=new Map<number,string>();
  for (const h of [...historico].sort((a,b)=>a.INICIO.localeCompare(b.INICIO))) {
    if (h.INICIO<=dia && (!h.FIM || h.FIM>=dia) && h.CAMPO?.trim())
      campos.set(h.FAZENDA,h.CAMPO.trim().toUpperCase());
  }
  return campos;
}

export function agruparChuvaCampos(rows:LeituraPonto[], historico:HistoricoCampo[]):DiaCampo[] {
  const mapas=new Map<string,Map<number,string>>();
  const pontos=new Map<string,{campo:string;dia:string;ponto:string;mm:number}>();
  const ambiguos=new Set<string>();
  for (const r of rows) {
    if (!mapas.has(r.DIA)) mapas.set(r.DIA,campoNaData(historico,r.DIA));
    const campo=mapas.get(r.DIA)?.get(r.FAZENDA);
    if (!campo || r.MM==null || !Number.isFinite(r.MM) || r.MM<0) continue;
    const chave=r.PONTO+"|"+r.DIA;
    const anterior=pontos.get(chave);
    if (anterior && (anterior.campo!==campo || anterior.mm!==r.MM)) ambiguos.add(chave);
    else pontos.set(chave,{campo,dia:r.DIA,ponto:r.PONTO,mm:r.MM});
  }
  const dias=new Map<string,{campo:string;dia:string;soma:number;pontos:string[]}>();
  for (const [chave,p] of pontos) {
    if (ambiguos.has(chave)) continue;
    const k=p.campo+"|"+p.dia;
    const d=dias.get(k) ?? {campo:p.campo,dia:p.dia,soma:0,pontos:[]};
    d.soma+=p.mm; d.pontos.push(p.ponto); dias.set(k,d);
  }
  return [...dias.values()].map(d=>({campo:d.campo,dia:d.dia,mm:d.soma/d.pontos.length,pontos:d.pontos.sort()}));
}

// Uma leitura representativa por fazenda e dia, compartilhada pelos gráficos.
export function chuvaPorFazenda(dias:DiaCampo[], historico:HistoricoCampo[]) {
  const indice=new Map(dias.map(d=>[d.campo+"|"+d.dia,d.mm]));
  const datas=[...new Set(dias.map(d=>d.dia))];
  const result:{FAZENDA:number;DIA:string;MM:number}[]=[];
  for (const dia of datas) for (const [fazenda,campo] of campoNaData(historico,dia)) {
    const mm=indice.get(campo+"|"+dia);
    if (mm!=null) result.push({FAZENDA:fazenda,DIA:dia,MM:mm});
  }
  return result;
}

export function chuvaPonderadaCampos(dias:DiaCampo[], historico:HistoricoCampo[],
  lotes:LoteCampo[], inicio:string, fim:string) {
  const leituras=new Map(dias.map(d=>[d.campo+"|"+d.dia,d]));
  const meses=new Map<string,ChuvaMensalCampo>();
  const fazendas=new Map(lotes.map(l=>[l.chave,Number(l.chave.split(":")[0])]));
  for (let t=Date.parse(inicio+"T00:00:00Z");t<=Date.parse(fim+"T00:00:00Z");t+=86400000) {
    const dia=new Date(t).toISOString().slice(0,10), mes=dia.slice(0,7);
    const campos=campoNaData(historico,dia);
    const areas=new Map<string,number>();
    let valido=lotes.length>0;
    for (const lote of lotes) {
      const campo=campos.get(fazendas.get(lote.chave)!);
      if (!campo || !(lote.area!=null && lote.area>0)) {valido=false;continue;}
      areas.set(campo,(areas.get(campo)??0)+lote.area);
    }
    const m=meses.get(mes)??{mm:0,completa:true,pontos:[],campos:[]};
    m.completa=m.completa && valido;
    const pontos=new Set(m.pontos), nomes=new Set(m.campos);
    let soma=0,total=0;
    for (const [campo,area] of areas) {
      nomes.add(campo); total+=area;
      const leitura=leituras.get(campo+"|"+dia);
      if (!leitura) {m.completa=false;continue;}
      soma+=leitura.mm*area;
      leitura.pontos.forEach(p=>pontos.add(p));
    }
    m.pontos=[...pontos].sort(); m.campos=[...nomes].sort();
    m.mm=m.completa && total>0 ? (m.mm??0)+soma/total : null;
    meses.set(mes,m);
  }
  return meses;
}
