import { strict as assert } from "node:assert";
import { test } from "node:test";
import { calcularHorasHorimetro, type LeituraHorimetro } from "../server/indicadores/ctt-horimetro";
const leitura = (dia: string, hora: string, valor: number): LeituraHorimetro => ({ codEquipamento: 4001, dia, hora, leitura: valor, origem: "posto" });
test("usa primeira e última leitura em ordem cronológica", () => {
  assert.equal(calcularHorasHorimetro([leitura("2026-12-03", "12:00", 120), leitura("2026-12-01", "08:00", 100), leitura("2026-12-02", "08:00", 109)]), 20);
});
test("calcula com regressão intermediária, usando apenas os extremos", () => {
  assert.equal(calcularHorasHorimetro([leitura("2026-12-01", "08:00", 100), leitura("2026-12-02", "08:00", 90), leitura("2026-12-03", "08:00", 120)]), 20);
});
test("não calcula com leitura insuficiente, final menor ou ordem ambígua nos extremos", () => {
  assert.equal(calcularHorasHorimetro([leitura("2026-12-01", "08:00", 100)]), null);
  assert.equal(calcularHorasHorimetro([leitura("2026-12-01", "08:00", 100), leitura("2026-12-03", "08:00", 90)]), null);
  assert.equal(calcularHorasHorimetro([leitura("2026-12-01", "", 100), leitura("2026-12-01", "08:00", 105)]), null);
  assert.equal(calcularHorasHorimetro([leitura("2026-12-01", "08:00", 100), leitura("2026-12-01", "08:00", 105)]), null);
});
