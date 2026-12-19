import assert from "node:assert/strict";
import test from "node:test";
import { resumoInsumos, type Produto } from "../../src/lib/insumosBiometria";

const base: Produto = {
  FAZENDA: 41700, TALHAO: 35, DIA: "2026-10-28", OPERACAO: "ADUBAÇÃO",
  APLICACAO: "a", CODIGO: 1, PRODUTO: "Adubo", UNIDADE: "KG", HECTARES: 7.03, QUANTIDADE: 1406,
};

test("produtos na mesma aplicação compartilham a área da atividade", () => {
  const [g] = resumoInsumos([base, {...base, CODIGO: 2, PRODUTO: "Micro", QUANTIDADE: 140.6}]);
  assert.equal(g.area, 7.03);
  assert.equal(g.quantidade, 2);
  assert.equal(g.unidades[0].somaDoses?.toFixed(2), "220.00");
  assert.deepEqual(g.unidades[0].barras.map(b => b.dose?.toFixed(2)), ["200.00","20.00"]);
});

test("pondera por área de cada talhão e inclui reaplicações no mesmo dia", () => {
  const rows = [
    {...base, HECTARES: 2, QUANTIDADE: 20},
    {...base, HECTARES: 8, QUANTIDADE: 160, TALHAO: 36, APLICACAO: "b"},
    {...base, HECTARES: 2, QUANTIDADE: 60, APLICACAO: "c"},
  ];
  assert.equal(resumoInsumos(rows)[0].unidades[0].barras[0].dose, 20);
  assert.equal(resumoInsumos(rows.filter(r => r.TALHAO === 36))[0].area, 8);
  assert.equal(resumoInsumos(rows.slice(0, 2))[0].unidades[0].barras[0].dose, 18);
});

test("separa atividades e escalas por unidade e não divide por zero", () => {
  const grupos = resumoInsumos([base, {...base, UNIDADE:"LT"}, {...base, UNIDADE:"UN"},
    {...base, OPERACAO:"APLICAÇÃO DE CALCÁRIO"}, {...base, OPERACAO:"APLICAÇÃO DE GESSO"},
    {...base, OPERACAO:"TRATAMENTO DE SOQUEIRA", HECTARES:0}]);
  assert.deepEqual(grupos.map(g => g.unidades.length), [3,1,1,1]);
  assert.deepEqual(grupos[0].unidades.map(u => u.medida), ["kg/ha","L/ha","UN/ha"]);
  assert.equal(grupos[0].area, 7.03);
  assert.equal(grupos[3].unidades[0].somaDoses, null);
});

test("soma as doses por produto mesmo quando os apontamentos são distintos", () => {
  const [g] = resumoInsumos([base, {...base, APLICACAO:"b", CODIGO:2, QUANTIDADE:140.6}]);
  assert.equal(g.area, 14.06);
  assert.equal(g.unidades[0].somaDoses?.toFixed(2), "220.00");
});
