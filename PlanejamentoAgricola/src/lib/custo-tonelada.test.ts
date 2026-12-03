import assert from "node:assert/strict";
import { test } from "node:test";
import { custoPorTonelada, toneladasNoPeriodo } from "./custo-tonelada.js";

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
