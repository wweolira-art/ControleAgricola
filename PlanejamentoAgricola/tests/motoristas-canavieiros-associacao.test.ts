import assert from "node:assert/strict";
import { test } from "node:test";
import { associarCaminhaoFinanceiro } from "../src/lib/motoristas-canavieiros-associacao.ts";

test("associa a frota 3017 ao caminhão com a produção exibida", () => {
  const caminhoes = [
    { equipTag: "131225", frota: "3017", toneladaColhida: 4995.4, liquido: 3150.2624 },
    { equipTag: "3017", frota: "3017", toneladaColhida: 0, liquido: 0 },
  ];
  assert.equal(associarCaminhaoFinanceiro("3017", 4995.4, caminhoes)?.liquido, 3150.2624);
  assert.equal(associarCaminhaoFinanceiro("3017", 123, caminhoes), null);
});
