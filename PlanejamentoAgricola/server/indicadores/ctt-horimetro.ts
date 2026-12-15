export type LeituraHorimetro = { codEquipamento: number; dia: string; hora: string; leitura: number; origem: "posto" | "automotivo" };

/** Diferença cronológica; leituras ambíguas ou decrescentes não são estimadas. */
export function calcularHorasHorimetro(leituras: LeituraHorimetro[]): number | null {
  const validas = leituras.filter((r) => Number.isFinite(r.leitura) && r.leitura > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.dia));
  if (validas.length < 2) return null;
  const porDia = new Map<string, LeituraHorimetro[]>();
  for (const r of validas) porDia.set(r.dia, [...(porDia.get(r.dia) ?? []), r]);
  for (const registros of porDia.values()) {
    if (registros.length > 1 && registros.some((r) => !/^\d{2}:\d{2}/.test(r.hora)) && new Set(registros.map((r) => r.leitura)).size > 1) return null;
  }
  const ordenadas = [...validas].sort((a, b) => a.dia.localeCompare(b.dia) || a.hora.localeCompare(b.hora));
  for (let i = 1; i < ordenadas.length; i++) {
    const anterior = ordenadas[i - 1], atual = ordenadas[i];
    if (anterior.dia === atual.dia && anterior.hora === atual.hora && anterior.leitura !== atual.leitura) return null;
    if (atual.leitura < anterior.leitura) return null;
  }
  const horas = ordenadas.at(-1)!.leitura - ordenadas[0].leitura;
  return horas > 0 ? Math.round(horas * 100) / 100 : null;
}
