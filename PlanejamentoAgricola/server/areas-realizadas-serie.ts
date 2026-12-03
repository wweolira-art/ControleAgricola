export const CENTROS_AREAS_AUTOMATICAS = ["P.SOLO", "T.C.S.", "PLANTIO", "CORTE SEMENTE"] as const;
export type CentroAreaAutomatica = (typeof CENTROS_AREAS_AUTOMATICAS)[number];

/** Transforma as somas por AAAAMM em séries na ordem setembro a agosto. */
export function seriesAreasRealizadas(rows: Array<{ centro: CentroAreaAutomatica; anomes: number; valor: number }>, startYear: number) {
  const series = Object.fromEntries(CENTROS_AREAS_AUTOMATICAS.map((centro) => [centro, Array<number>(12).fill(0)])) as Record<CentroAreaAutomatica, number[]>;
  for (const row of rows) {
    const year = Math.floor(row.anomes / 100), month = row.anomes % 100;
    const index = (year - startYear) * 12 + month - 9;
    if (month < 1 || month > 12 || index < 0 || index >= 12 || !Number.isInteger(index) || !Number.isFinite(row.valor)) continue;
    series[row.centro][index] += row.valor;
  }
  return series;
}
