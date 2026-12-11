type Tag = { codEquipamento: number; dataInicial: string; dataFinal: string | null };
type Tipo = { tipo: number; inicio: string; fim: string | null };
export type CategoriaCtt = "colhedora" | "trator" | "caminhao";

/** Inclui somente equipamentos cuja tag e tipo coincidam em ao menos um dia do filtro. */
export function equipamentosCttComTag(tags: Tag[], tipos: Map<number, Tipo[]>, inicio: string, fim: string) {
  const encontrados = new Map<string, { cod: number; categoria: CategoriaCtt }>();
  for (const tag of tags) {
    for (const tipo of tipos.get(tag.codEquipamento) ?? []) {
      const categoria = tipo.tipo === 81 ? "colhedora" : tipo.tipo === 93 ? "trator" : tipo.tipo === 30 ? "caminhao" : null;
      if (!categoria) continue;
      const primeiro = [inicio, tag.dataInicial, tipo.inicio].filter(Boolean).sort().at(-1)!;
      const ultimo = [fim, tag.dataFinal, tipo.fim].filter((v): v is string => Boolean(v)).sort()[0];
      if (primeiro > ultimo) continue;
      encontrados.set(`${categoria}:${tag.codEquipamento}`, { cod: tag.codEquipamento, categoria });
    }
  }
  return [...encontrados.values()];
}
