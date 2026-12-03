import assert from "node:assert/strict";
import { test } from "node:test";
import { custoPorTonelada, moagemRealizadaPorCentros, toneladasNoPeriodo } from "./custo-tonelada.js";

test("divide os custos pela tonelagem do mesmo período", () => {
  const planejada = [100, 200, 300], realizada = [80, 160, 240];
  assert.equal(custoPorTonelada(3000, toneladasNoPeriodo(planejada, [1, 2])), 6);
  assert.equal(custoPorTonelada(2000, toneladasNoPeriodo(realizada, [1, 2])), 5);
  assert.equal(toneladasNoPeriodo(planejada, []), 600);
  assert.equal(custoPorTonelada(100, toneladasNoPeriodo([0], [0])), null);
});

test("não distribui uma moagem anual histórica pelos meses sem dados", () => {
  assert.equal(toneladasNoPeriodo(null, [], 500), 500);
  assert.equal(toneladasNoPeriodo(null, [0], 500), null);
  assert.equal(toneladasNoPeriodo(null, []), null);
});

test("soma as linhas realizadas das duas colheitas e respeita o recorte mensal", () => {
  const areas = [
    { center: "Colheita mecanizada", area: 999, realizadaMeses: [100, 200, null] },
    { center: "Colheita manual", area: 999, realizadaMeses: [30, 40, null] },
    { center: "Plantio", area: 900, realizadaMeses: [900, 900, 900] },
  ];
  assert.deepEqual(moagemRealizadaPorCentros(areas, []), { total: 370, informados: 2 });
  assert.deepEqual(moagemRealizadaPorCentros(areas, [1]), { total: 240, informados: 2 });
  assert.deepEqual(moagemRealizadaPorCentros(areas, [2]), { total: null, informados: 0 });
  assert.deepEqual(moagemRealizadaPorCentros([{ center: "Colheita manual", area: 50 }], []), { total: 50, informados: 1 });
  assert.deepEqual(moagemRealizadaPorCentros([{ center: "Colheita manual", area: 50 }], [1]), { total: null, informados: 0 });
});
