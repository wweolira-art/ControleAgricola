import { strict as assert } from "node:assert";
import { test } from "node:test";
import { paradaPertenceAoLocal } from "../server/indicadores/irrigacao";

test("filtra paradas pelo campo e fazenda sem atribuir locais ausentes", () => {
  assert.equal(paradaPertenceAoLocal("Campo A", null, "Campo A", 10), true);
  assert.equal(paradaPertenceAoLocal("Campo A", null, "Campo B", 10), false);
  assert.equal(paradaPertenceAoLocal("Campo A", null, "Sem campo", null), false);
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 11), false);
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 10), true);
  assert.equal(paradaPertenceAoLocal(null, null, "Sem campo", null), true);
});
