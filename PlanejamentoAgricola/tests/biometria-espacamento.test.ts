import { strict as assert } from "node:assert";
import { test } from "node:test";
import { identificarEspacamentoPeloCalculo, resumirEspacamento } from "../src/lib/biometria-espacamento.js";

test("identifica o espaçamento informado e sinaliza dados ausentes ou divergentes", () => {
  assert.equal(resumirEspacamento(["simples", "simples"]), "simples");
  assert.equal(resumirEspacamento(["dupla"]), "dupla");
  assert.equal(resumirEspacamento([null, undefined]), null);
  assert.equal(resumirEspacamento(["simples", "dupla"]), "divergente");
});

test("identifica o fator do cálculo biométrico com tolerância ao arredondamento", () => {
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [10], pesoPorCana: [1.2], tch: [80.04] }), "simples");
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [10], pesoPorCana: [1.2], tch: [60] }), "dupla");
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [10], pesoPorCana: [1.2], tch: [80.03] }), "simples");
});

test("não deduz tipo quando dados são ausentes, incompatíveis, nulos ou misturados", () => {
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [10], pesoPorCana: [], tch: [60] }), null);
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [10], pesoPorCana: [1.2], tch: [70] }), null);
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [0], pesoPorCana: [1], tch: [0] }), null);
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [10, 11], pesoPorCana: [1.2], tch: [60] }), null);
  assert.equal(identificarEspacamentoPeloCalculo({ canaPorMetro: [0.01], pesoPorCana: [0.1], tch: [0.006] }), null);
});
