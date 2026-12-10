import { strict as assert } from "node:assert";
import { test } from "node:test";
import { periodoBiometria } from "../src/lib/periodo-biometria.ts";

test("período da safra corrente começa em setembro e termina no dia atual", () => {
  assert.deepEqual(periodoBiometria(new Date(2026, 11, 9)), { inicio: "2026-09-01", fim: "2026-12-09" });
  assert.deepEqual(periodoBiometria(new Date(2027, 0, 15)), { inicio: "2026-09-01", fim: "2027-01-15" });
  assert.deepEqual(periodoBiometria(new Date(2027, 8, 1)), { inicio: "2027-09-01", fim: "2027-09-01" });
});
