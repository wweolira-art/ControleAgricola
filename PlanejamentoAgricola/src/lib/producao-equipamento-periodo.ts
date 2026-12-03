export type ProducaoEquipamentoDia = { data: string; categoria: "colhedora" | "trator" | "caminhao"; codEquipamento: number; equipTag: string; toneladas: number };

export function periodosProducaoEquipamento(hoje: string) {
  const data = new Date(`${hoje}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hoje) || Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== hoje) throw new Error("Data de referência inválida.");
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const anterior = new Date(data); anterior.setUTCDate(anterior.getUTCDate() - 1);
  const segunda = new Date(data); segunda.setUTCDate(segunda.getUTCDate() - ((segunda.getUTCDay() + 6) % 7));
  const mesInicio = `${hoje.slice(0, 7)}-01`;
  const safraInicio = `${data.getUTCMonth() >= 8 ? data.getUTCFullYear() : data.getUTCFullYear() - 1}-09-01`;
  const ontem = iso(anterior), semanaInicio = iso(segunda);
  return { hoje, ontem, semanaInicio, mesInicio, safraInicio, consultaInicio: [ontem, semanaInicio, mesInicio, safraInicio].sort()[0] };
}

export function calcularProducaoEquipamento(rows: ProducaoEquipamentoDia[], hoje: string) {
  const periodo = periodosProducaoEquipamento(hoje);
  const mapa = new Map<string, { categoria: ProducaoEquipamentoDia["categoria"]; codEquipamento: number; equipamento: string; dia: number; semana: number; mes: number; acumulado: number }>();
  for (const row of rows) {
    if (!row.data || row.data > hoje || !Number.isFinite(row.toneladas)) continue;
    const key = `${row.categoria}:${row.codEquipamento}`;
    const item = mapa.get(key) ?? { categoria: row.categoria, codEquipamento: row.codEquipamento, equipamento: row.equipTag || String(row.codEquipamento), dia: 0, semana: 0, mes: 0, acumulado: 0 };
    if (row.data === periodo.ontem) item.dia += row.toneladas;
    if (row.data >= periodo.semanaInicio) item.semana += row.toneladas;
    if (row.data >= periodo.mesInicio) item.mes += row.toneladas;
    if (row.data >= periodo.safraInicio) item.acumulado += row.toneladas;
    mapa.set(key, item);
  }
  const ordem = { colhedora: 0, trator: 1, caminhao: 2 };
  return [...mapa.values()].sort((a, b) => ordem[a.categoria] - ordem[b.categoria] || a.equipamento.localeCompare(b.equipamento, "pt-BR", { numeric: true }));
}
