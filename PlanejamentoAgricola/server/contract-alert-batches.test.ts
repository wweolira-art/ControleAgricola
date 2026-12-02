import assert from "node:assert/strict";
import { test } from "node:test";
import { splitContractAlertBatches } from "./contract-alert-batches.js";

test("divide uma lista extensa sem cortar avisos nem ultrapassar o limite", () => {
  const items = Array.from({ length: 39 }, (_, id) => ({ id, text: `<pre>${id} ${"x".repeat(260)}</pre>` }));
  const batches = splitContractAlertBatches(items, "<b>Avisos</b>", (item) => item.text);
  assert.ok(batches.length > 1);
  assert.deepEqual(batches.flatMap((batch) => batch.items.map((item) => item.id)), items.map((item) => item.id));
  for (const batch of batches) {
    assert.ok(batch.text.length <= 3500);
    assert.ok(batch.text.startsWith("<b>Avisos</b>\n"));
    for (const item of batch.items) assert.ok(batch.text.includes(item.text));
  }
});

test("não gera mensagem vazia e rejeita aviso individual grande", () => {
  assert.deepEqual(splitContractAlertBatches([], "cabeçalho", String), []);
  assert.throws(() => splitContractAlertBatches(["x".repeat(3500)], "cabeçalho", String), /excede/);
});
