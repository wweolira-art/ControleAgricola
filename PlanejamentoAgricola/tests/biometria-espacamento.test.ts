import { strict as assert } from "node:assert";
import { test } from "node:test";
import { resumirEspacamento } from "../src/lib/biometria-espacamento.js";

test("identifica o espaçamento informado e sinaliza dados ausentes ou divergentes", () => {
  assert.equal(resumirEspacamento(["simples", "simples"]), "simples");
  assert.equal(resumirEspacamento(["dupla"]), "dupla");
  assert.equal(resumirEspacamento([null, undefined]), null);
  assert.equal(resumirEspacamento(["simples", "dupla"]), "divergente");
});
