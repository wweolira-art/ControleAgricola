export type Agua = { FAZENDA:number; TALHAO:number; AREA:number; VOLUME:number };

// Mesmo cálculo do card MM/HA de Irrigação. Cada 10 m³ por hectare equivalem a 1 mm.
export function laminaAcumulada(rows: Agua[]) {
  const area = rows.reduce((s,r) => s + r.AREA, 0);
  const volume = Math.round(rows.reduce((s,r) => s + r.VOLUME, 0) * 100) / 100;
  return { area, mm: area > 0 ? Math.round(volume / area / 10 * 100) / 100 : null };
}
