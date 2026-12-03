export function toneladasNoPeriodo(meses: number[] | null | undefined, selecionados: number[], totalSafra?: number | null) {
  if (!meses) return selecionados.length ? null : totalSafra ?? null;
  return (selecionados.length ? selecionados : meses.map((_, index) => index)).reduce((sum, index) => sum + (meses[index] ?? 0), 0);
}

export function custoPorTonelada(custo: number, toneladas: number | null) {
  return toneladas != null && toneladas > 0 && Number.isFinite(toneladas) && Number.isFinite(custo) ? custo / toneladas : null;
}
