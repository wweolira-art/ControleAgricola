import assert from "node:assert/strict";
import { test } from "node:test";
import { calcularProducaoEquipamento, periodosProducaoEquipamento } from "./producao-equipamento-periodo.js";

test("calcula ontem, semana, mês e safra na troca de ano e safra", () => {
  assert.deepEqual(periodosProducaoEquipamento("2025-09-01"), { hoje: "2025-09-01", ontem: "2025-08-31", semanaInicio: "2025-09-01", mesInicio: "2025-09-01", safraInicio: "2025-09-01", consultaInicio: "2025-08-31" });
  const row = (data: string, toneladas: number) => ({ data, toneladas, categoria: "colhedora" as const, codEquipamento: 5001, equipTag: "5001" });
  const [result] = calcularProducaoEquipamento([row("2026-08-31", 100), row("2026-09-01", 20), row("2026-12-01", 30), row("2026-12-02", 40), row("2026-12-03", 50), row("2026-12-04", 999)], "2026-12-03");
  assert.deepEqual([result.dia, result.semana, result.mes, result.acumulado], [40, 120, 120, 140]);
});

test("mantém categorias separadas e exclui produção fora do intervalo", () => {
  const rows = calcularProducaoEquipamento([
    { data: "2026-11-30", categoria: "trator", codEquipamento: 4001, equipTag: "4001", toneladas: 12 },
    { data: "2026-12-02", categoria: "caminhao", codEquipamento: 3001, equipTag: "3001", toneladas: 20 },
    { data: "2026-12-03", categoria: "colhedora", codEquipamento: 5001, equipTag: "5001", toneladas: 30 },
  ], "2026-12-03");
  assert.deepEqual(rows.map((row) => row.categoria), ["colhedora", "trator", "caminhao"]);
  assert.deepEqual([rows[1].dia, rows[1].semana, rows[1].mes, rows[1].acumulado], [0, 12, 0, 12]);
  assert.deepEqual([rows[2].dia, rows[2].semana, rows[2].mes, rows[2].acumulado], [20, 20, 20, 20]);
});
