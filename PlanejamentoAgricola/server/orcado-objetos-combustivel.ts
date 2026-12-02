import type { CompareViewRow } from "../src/lib/reportAggregate.js";

type LancamentoObjeto = { grupo: string; empenho: string; objeto: string; descricao: string; mes: number; orcado: number; realizado: number };
const money = (value: number) => Math.round(value * 100) / 100;
const sum = (values: number[]) => money(values.reduce((total, value) => total + value, 0));

/** Desdobra apenas combustíveis, usando os valores efetivos de cada objeto. */
export function detalharObjetosCombustivel(groups: CompareViewRow[], lancamentos: LancamentoObjeto[]): CompareViewRow[] {
  const objetos = new Map<string, Map<string, CompareViewRow>>();
  for (const item of lancamentos) {
    if (item.mes < 0 || item.mes >= 12) continue;
    const empenhoKey = `empenho-${item.grupo}-${item.empenho}`;
    const map = objetos.get(empenhoKey) ?? new Map<string, CompareViewRow>();
    const key = `objeto-${item.objeto || "sem-objeto"}`;
    const row = map.get(key) ?? {
      key, label: item.objeto ? `${item.objeto} — ${item.descricao || "Sem descrição"}` : "Sem objeto de custo",
      orcado: Array(12).fill(0), realizado: Array(12).fill(0), variacao: Array(12).fill(0),
      orcadoTotal: 0, realizadoTotal: 0, variacaoTotal: 0,
    };
    row.orcado[item.mes] = money(row.orcado[item.mes] + item.orcado);
    row.realizado[item.mes] = money(row.realizado[item.mes] + item.realizado);
    map.set(key, row); objetos.set(empenhoKey, map);
  }
  return groups.map((group) => {
    const nome = group.label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    if (!nome.includes("COMBUSTIVEIS E LUBRIFICANTES")) return group;
    return { ...group, sources: (group.sources ?? []).map((empenho) => {
      const map = objetos.get(empenho.key);
      if (!map) return empenho;
      const sources = [...map.values()].map((row) => {
        const orcadoTotal = sum(row.orcado), realizadoTotal = sum(row.realizado);
        return { ...row, variacao: row.orcado.map((value, index) => money(row.realizado[index] - value)), orcadoTotal, realizadoTotal, variacaoTotal: money(realizadoTotal - orcadoTotal) };
      }).filter((row) => row.orcado.some(Boolean) || row.realizado.some(Boolean)).sort((a, b) => a.label.localeCompare(b.label, "pt-BR", { numeric: true }));
      return { ...empenho, sources };
    }) };
  });
}
