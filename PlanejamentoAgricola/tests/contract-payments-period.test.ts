import { strict as assert } from "node:assert";
import { test } from "node:test";
import { pendingPaymentsThroughMonth } from "../src/lib/contract-payments-print";

test("inclui vencimentos anteriores e do mês inteiro, sem data ou meses futuros", () => {
  const row = (vencimento: string | null) => ({ contratoJatoba: "1", empresa: "", vencimento, parcela: 1, valorTotal: 10, gef: "", local: "" });
  const result = pendingPaymentsThroughMonth([row("2027-01-01"), row("2026-12-31"), row(null), row("2026-11-30"), row("2026-12-01")], "2026-12");
  assert.deepEqual(result.map((item) => item.vencimento), ["2026-11-30", "2026-12-01", "2026-12-31"]);
});
