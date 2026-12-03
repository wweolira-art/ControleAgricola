export function toneladasNoPeriodo(meses: number[] | null | undefined, selecionados: number[], totalSafra?: number | null) {
  if (!meses) return selecionados.length ? null : totalSafra ?? null;
  return (selecionados.length ? selecionados : meses.map((_, index) => index)).reduce((sum, index) => sum + (meses[index] ?? 0), 0);
}

export function custoPorTonelada(custo: number, toneladas: number | null) {
  return toneladas != null && toneladas > 0 && Number.isFinite(toneladas) && Number.isFinite(custo) ? custo / toneladas : null;
}

export function moagemRealizadaPorCentros(areas: { center: string; area: number | null; realizadaMeses?: (number | null)[] }[], selecionados: number[]) {
  const valores = areas.filter((item) => {
    const nome = item.center.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\bde\b/g, "").replace(/\s+/g, " ").trim();
    return ["colheita mecanizada", "colheita cana mecanizada", "colheita manual", "colheita cana manual"].includes(nome);
  }).map((item) => {
    if (selecionados.length) {
      const values = selecionados.map((index) => item.realizadaMeses?.[index]);
      return values.some((value) => value != null) ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
    }
    return item.realizadaMeses?.some((value) => value != null)
      ? item.realizadaMeses.reduce<number>((sum, value) => sum + (value ?? 0), 0) : item.area;
  }).filter((value): value is number => value != null && Number.isFinite(value));
  return { total: valores.length ? valores.reduce((sum, value) => sum + value, 0) : null, informados: valores.length };
}
