import { strict as assert } from "node:assert";
import { test } from "node:test";
import Database from "better-sqlite3";
import { carregarTiposLocais, removerTipoLocal, salvarTipoLocal } from "./gestao-manutencao-tipos";

test("tipo local é específico para requisição e material e pode voltar ao padrão", () => {
  const db = new Database(":memory:");
  try {
    salvarTipoLocal(db, 133853, 24001, "preventiva");
    salvarTipoLocal(db, 133853, 24002, "melhoria");
    salvarTipoLocal(db, 133854, 24001, "preditiva");
    salvarTipoLocal(db, 133853, 24001, "corretiva");
    const tipos = carregarTiposLocais(db);
    assert.equal(tipos.get("133853:24001"), "corretiva");
    assert.equal(tipos.get("133853:24002"), "melhoria");
    assert.equal(tipos.get("133854:24001"), "preditiva");
    assert.throws(() => salvarTipoLocal(db, 133853, 24001, "desconhecido"), /inválido/);
    assert.throws(() => salvarTipoLocal(db, null, 24001, "melhoria"), /inválido/);
    removerTipoLocal(db, 133853, 24001);
    assert.equal(carregarTiposLocais(db).has("133853:24001"), false);
    assert.equal(carregarTiposLocais(db).size, 2);
  } finally { db.close(); }
});
