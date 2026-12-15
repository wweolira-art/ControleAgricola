export type LeituraHorimetro = { codEquipamento: number; dia: string; hora: string; leitura: number; origem: "posto" | "automotivo" };

/** Usa as leituras extremas; só rejeita ambiguidades que impeçam identificá-las. */
export function calcularHorasHorimetro(leituras: LeituraHorimetro[]): number | null {
  const validas = leituras.filter((r) => Number.isFinite(r.leitura) && r.leitura > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.dia));
  if (validas.length < 2) return null;
  const ordenadas = [...validas].sort((a, b) => a.dia.localeCompare(b.dia) || a.hora.localeCompare(b.hora));
  const primeira = ordenadas[0], ultima = ordenadas.at(-1)!;
  for (const extremo of [primeira, ultima]) {
    const noDia = ordenadas.filter((r) => r.dia === extremo.dia);
    if (noDia.some((r) => !/^\d{2}:\d{2}/.test(r.hora)) && new Set(noDia.map((r) => r.leitura)).size > 1) return null;
    const noHorario = noDia.filter((r) => r.hora === extremo.hora);
    if (new Set(noHorario.map((r) => r.leitura)).size > 1) return null;
  }
  const horas = ultima.leitura - primeira.leitura;
  return horas > 0 ? Math.round(horas * 100) / 100 : null;
}
