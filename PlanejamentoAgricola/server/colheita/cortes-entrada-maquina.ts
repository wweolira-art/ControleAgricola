export type EntradaParaCorte = { fazenda: unknown; talhao: unknown; data: unknown; maquina?: unknown };
export type FazendaParaCorte = { codigo: number; nome: string };
export type VinculoFazendaCorte = { descricaoUsina: string; codSistema: number | null };
export type TagColheita = { tag: string; equipamento: number; inicio: string | null; fim: string | null; tipo: number | null; tipoInicio: string | null; tipoFim: string | null };

function tagChave(value: unknown) {
  const text=String(value ?? "").trim().toUpperCase();
  return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, "") : text;
}

/** Aceita somente tags com um único equipamento e tipo colhedora vigentes no dia. */
export function filtrarEntradasColhedeira(entradas: EntradaParaCorte[], tags: TagColheita[]) {
  const porTag=new Map<string, TagColheita[]>();
  for (const t of tags) { const key=tagChave(t.tag); if (!key) continue; const valores=porTag.get(key) ?? []; valores.push(t); porTag.set(key,valores); }
  return entradas.filter(r=>{
    const dia=String(r.data ?? "").slice(0,10), key=tagChave(r.maquina);
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
    const vigentes=(porTag.get(key) ?? []).filter(t=>(!t.inicio || t.inicio<=dia) && (!t.fim || t.fim>=dia));
    const equipamentos=new Set(vigentes.map(t=>t.equipamento));
    if (equipamentos.size!==1) return false;
    const tipos=new Set(vigentes.filter(t=>t.tipo != null && (!t.tipoInicio || t.tipoInicio<=dia) && (!t.tipoFim || t.tipoFim>=dia)).map(t=>t.tipo));
    return tipos.size===1 && tipos.has(81);
  });
}

function nomeChave(value: unknown): string {
  return String(value ?? "").trim().replace(/^\d+\s*[-–—]\s*/, "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
}
function adicionar(map: Map<string, Set<number>>, key: string, codigo: number) {
  if (!key || !Number.isSafeInteger(codigo) || codigo <= 0) return;
  const ids = map.get(key) ?? new Set<number>(); ids.add(codigo); map.set(key, ids);
}
/** Resolve apenas associações únicas e usa a última data até a referência. */
export function ultimosCortesEntrada(entradas: EntradaParaCorte[], fazendas: FazendaParaCorte[], vinculos: VinculoFazendaCorte[], referencia: string) {
  const nomes = new Map<string, Set<number>>(), mapeados = new Map<string, Set<number>>();
  const codigos = new Set(fazendas.map(f => f.codigo));
  for (const f of fazendas) adicionar(nomes, nomeChave(f.nome), f.codigo);
  for (const v of vinculos) if (v.codSistema != null && codigos.has(v.codSistema)) adicionar(mapeados, String(v.descricaoUsina ?? "").trim().toUpperCase(), v.codSistema);
  const result = new Map<string, string>();
  for (const r of entradas) {
    const descricao=String(r.fazenda ?? "").trim(), dia=String(r.data ?? "").slice(0,10), talhao=Number(r.talhao);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia>referencia || !Number.isSafeInteger(talhao) || talhao<=0) continue;
    const mapping=mapeados.get(descricao.toUpperCase());
    let codigo:number|undefined;
    if (mapping) { if (mapping.size!==1) continue; codigo=[...mapping][0]; }
    else if (/^\d+$/.test(descricao) && codigos.has(Number(descricao))) codigo=Number(descricao);
    else { const candidates=nomes.get(nomeChave(descricao)); if (candidates?.size===1) codigo=[...candidates][0]; }
    if (codigo == null) continue;
    const key=`${codigo}:${talhao}`; if (dia>(result.get(key)??"")) result.set(key,dia);
  }
  return result;
}
