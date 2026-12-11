import { test } from "node:test";
import { strict as assert } from "node:assert";
import { activeQueryCount, beginQuery, cancelQueries, subscribeQueries } from "../src/lib/query-cancellation";

test("cancela consultas ativas e permite uma nova consulta", () => {
  let updates = 0;
  const unsubscribe = subscribeQueries(() => { updates++; });
  const a = beginQuery(), b = beginQuery();
  assert.equal(activeQueryCount(), 2);
  cancelQueries();
  assert.equal(a.signal.aborted, true);
  assert.equal(b.signal.aborted, true);
  assert.equal(activeQueryCount(), 0);
  const next = beginQuery();
  a.finish();
  assert.equal(activeQueryCount(), 1);
  assert.equal(next.signal.aborted, false);
  next.finish(); b.finish();
  assert.equal(activeQueryCount(), 0);
  assert.ok(updates >= 4);
  unsubscribe();
});
