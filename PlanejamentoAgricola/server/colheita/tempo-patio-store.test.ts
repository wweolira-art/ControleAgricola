import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { consultarTempoPatio, salvarTempoPatio } from "./tempo-patio-store.js";

test("importações locais atualizam a pesagem sem duplicar e respeitam o período", () => {
  const db = new Database(":memory:");
  try {
    const item = { pesagem: "123", fazenda: "Marcação", talhao: "3", data_movimento: "2026-12-10T00:00:00", tempo_patio: "01:15" };
    salvarTempoPatio(db, item);
    salvarTempoPatio(db, { ...item, tempo_patio: "01:30" });
    salvarTempoPatio(db, { ...item, talhao: "4" });
    assert.equal(consultarTempoPatio(db, "2026-12-10", "2026-12-10").length, 2);
    assert.equal(consultarTempoPatio(db, "2026-12-11", "2026-12-31").length, 0);
    assert.equal(consultarTempoPatio(db, null, null).find(row => row.talhao === "3")?.tempo_patio, "01:30");
    assert.throws(() => salvarTempoPatio(db, { ...item, pesagem: "" }));
  } finally { db.close(); }
});
