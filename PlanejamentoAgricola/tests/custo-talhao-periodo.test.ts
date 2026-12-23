import { strict as assert } from "node:assert";
import { test } from "node:test";
import { parseCostTalhaoPeriod } from "../server/custo-talhao";

test("aceita período de meses independente de safra", () => {
  const filtros = parseCostTalhaoPeriod({ inicio: "202401", fim: "202612" });
  assert.equal(filtros.inicio, "202401");
  assert.equal(filtros.fim, "202612");
});

test("rejeita meses inválidos, ausentes ou em ordem inversa", () => {
  assert.throws(() => parseCostTalhaoPeriod({ inicio: "202413", fim: "202501" }));
  assert.throws(() => parseCostTalhaoPeriod({ inicio: "202502", fim: "202501" }));
  assert.throws(() => parseCostTalhaoPeriod({ inicio: "202501" }));
});
