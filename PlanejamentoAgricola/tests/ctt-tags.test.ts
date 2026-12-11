import { strict as assert } from "node:assert";
import { test } from "node:test";
import { equipamentosCttComTag } from "../server/indicadores/ctt-tags";

test("seleciona tags e tipos simultaneamente vigentes e remove duplicatas", () => {
  const tags = [
    { codEquipamento: 1, dataInicial: "2026-01-01", dataFinal: null },
    { codEquipamento: 1, dataInicial: "2026-06-01", dataFinal: null },
    { codEquipamento: 2, dataInicial: "2026-01-01", dataFinal: "2026-09-30" },
    { codEquipamento: 3, dataInicial: "2026-10-15", dataFinal: null },
    { codEquipamento: 4, dataInicial: "2026-10-01", dataFinal: null },
  ];
  const tipos = new Map([
    [1, [{ tipo: 81, inicio: "2026-01-01", fim: null }]],
    [2, [{ tipo: 93, inicio: "2026-01-01", fim: null }]],
    [3, [{ tipo: 93, inicio: "2026-10-01", fim: "2026-10-10" }]],
    [4, [{ tipo: 30, inicio: "2026-01-01", fim: null }]],
  ]);
  assert.deepEqual(equipamentosCttComTag(tags, tipos, "2026-10-01", "2026-10-31"), [{ cod: 1, categoria: "colhedora" }, { cod: 4, categoria: "caminhao" }]);
});
