import { strict as assert } from "node:assert";
import { test } from "node:test";
import { paradaPertenceAoLocal, pertenceASelecao } from "../server/indicadores/irrigacao";

test("filtra paradas pelo campo e fazenda sem atribuir locais ausentes", () => {
  assert.equal(paradaPertenceAoLocal("Campo A", null, "Campo A", 10), true);
  assert.equal(paradaPertenceAoLocal("Campo A", null, "Campo B", 10), false);
  assert.equal(paradaPertenceAoLocal("Campo A", null, "Sem campo", null), false);
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 11), false);
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 10), true);
  assert.equal(paradaPertenceAoLocal(null, null, "Sem campo", null), true);
});

test("seleções múltiplas incluem somente códigos escolhidos", () => {
  assert.equal(pertenceASelecao([], null), true);
  assert.equal(pertenceASelecao([10, 11], 10), true);
  assert.equal(pertenceASelecao([10, 11], 11), true);
  assert.equal(pertenceASelecao([10, 11], 12), false);
  assert.equal(pertenceASelecao([0, 3], 0), true);
  assert.equal(pertenceASelecao([0, 3], null), false);
});

test("filtra paradas pelo talhão sem incluir paradas sem localização", () => {
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 10, 3, 3), true);
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 10, 3, 4), false);
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 10, 3, null), false);
  assert.equal(paradaPertenceAoLocal(null, 10, "Campo A", 11, 3, 3), false);
  assert.equal(paradaPertenceAoLocal(null, null, "Campo A", 10, 0, 0), true);
});
