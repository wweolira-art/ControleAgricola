export type Agua = { FAZENDA:number; TALHAO:number; HECTARES:number | null } & (
  { DIA:null } | { DIA:string; NUMERO:number; ITEM:number; EQUIPAMENTO:number; AREA:number; VOLUME:number }
);
type Aplicacao = Extract<Agua, {DIA:string}>;
export type MesAgua = {
  mes:string; area:number; mm:number | null; chuva:number | null; operacoes:Aplicacao[];
  mmHa?:number | null;
};

export function periodoIrrigacao(inicio:string, fim:string, safra?:string) {
  const ano = safra ? 2000 + Number(safra.split("/")[0].slice(-2))
    : Number(fim.slice(0,4)) - (fim.slice(5) < "09-01" ? 1 : 0);
  const de = ano + "-09-01", ate = (ano + 1) + "-08-31";
  return {inicio: inicio > de ? inicio : de, fim: fim < ate ? fim : ate};
}

export function resumoIrrigacao(rows:Agua[], lotes:Map<string,{areaHa:number|null}>,
  inicio:string, fim:string, chuva:Map<string,number>) {
  const areas = new Map<string,number>();
  for (const [chave,lote] of lotes) if (lote.areaHa != null && lote.areaHa > 0) areas.set(chave,lote.areaHa);
  const meses = new Map<string,MesAgua>();
  for (let anoMes = inicio.slice(0,7); anoMes <= fim.slice(0,7) && inicio <= fim;) {
    meses.set(anoMes, {mes:anoMes, area:0, mm:0, chuva:chuva.get(anoMes) ?? null, operacoes:[]});
    const [ano, mes] = anoMes.split("-").map(Number);
    anoMes = new Date(Date.UTC(ano, mes, 1)).toISOString().slice(0,7);
  }
  let area = 0, quantidade = 0;
  for (const r of rows) {
    const chave = r.FAZENDA + ":" + r.TALHAO;
    const lote = lotes.get(chave);
    if (!lote) continue;
    areas.set(chave, r.HECTARES != null && r.HECTARES > 0 ? r.HECTARES : lote.areaHa ?? 0);
    if (r.DIA == null || r.DIA < inicio || r.DIA > fim || !(r.AREA > 0 && r.VOLUME > 0)) continue;
    const mes = meses.get(r.DIA.slice(0,7))!;
    mes.operacoes.push(r);
    mes.area += r.AREA;
    area += r.AREA;
    quantidade++;
  }
  // O volume inclui todas as reaplicações. A área física entra uma única vez,
  // inclusive para talhões selecionados sem irrigação. Dez m³ por ha equivalem a 1 mm.
  const hectares = [...areas.values()].reduce((s,a) => s + a, 0);
  const semArea = [...lotes.keys()].filter(k => !(areas.get(k)! > 0));
  const completo = hectares > 0 && !semArea.length;
  let mm = 0;
  for (const mes of meses.values()) {
    const volume = mes.operacoes.reduce((s,r) => s + r.VOLUME, 0);
    // A aba Irrigação apresenta a média da lâmina ponderada pela área aplicada.
    mes.mmHa = mes.area > 0 ? volume / mes.area / 10 : null;
    mes.mm = completo ? volume / (10 * hectares) : null;
    mm += mes.mm ?? 0;
  }
  return {meses:[...meses.values()], hectares:completo ? hectares : null,
    area, quantidade, mm:completo ? mm : null,
    mmHa:area > 0 ? [...meses.values()].reduce((s,m)=>s+m.operacoes.reduce((v,r)=>v+r.VOLUME,0),0)/area/10 : null,
    talhoes:areas.size, semArea};
}
