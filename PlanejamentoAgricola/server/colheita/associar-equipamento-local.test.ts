import assert from "node:assert/strict";
import { test } from "node:test";
import Database from "better-sqlite3";
import { associarEquipamentoLocal } from "./associar-equipamento-local.js";

for (const tipo of ["caminhao", "maquina"] as const) {
  test(`associação local de ${tipo} respeita equipamento e período e permite limpar`, () => {
    const db = new Database(":memory:");
    try {
      const tabela = `entrada_cana_${tipo}_local`;
      db.exec(`CREATE TABLE ${tabela} (chave TEXT PRIMARY KEY, ${tipo} TEXT, data_iso TEXT, dados_json TEXT, atualizado_em TEXT${tipo === "maquina" ? ", cod_equipamento TEXT" : ""})`);
      const insert = db.prepare(`INSERT INTO ${tabela} (chave, ${tipo}, data_iso, dados_json) VALUES (?, ?, ?, ?)`);
      insert.run("a", "12", "2026-11-01", JSON.stringify({ codEquipamento: null, peso: 42 }));
      insert.run("b", "12", "2026-11-02", JSON.stringify({ codEquipamento: 4 }));
      insert.run("c", "13", "2026-11-01", JSON.stringify({ codEquipamento: 5 }));
      const rows = associarEquipamentoLocal(db, tipo, "12", "2026-11-01", "2026-11-01", 123);
      assert.equal(rows.length, 1);
      const read = () => (db.prepare(`SELECT chave, dados_json${tipo === "maquina" ? ", cod_equipamento" : ""} FROM ${tabela} ORDER BY chave`).all() as { chave: string; dados_json: string; cod_equipamento?: string | null }[]);
      let saved = read();
      assert.deepEqual(JSON.parse(saved[0].dados_json), { codEquipamento: 123, peso: 42 });
      assert.equal(JSON.parse(saved[1].dados_json).codEquipamento, 4);
      assert.equal(JSON.parse(saved[2].dados_json).codEquipamento, 5);
      if (tipo === "maquina") assert.equal(saved[0].cod_equipamento, "123");
      associarEquipamentoLocal(db, tipo, "12", "2026-11-01", "2026-11-01", null);
      saved = read();
      assert.equal(JSON.parse(saved[0].dados_json).codEquipamento, null);
      if (tipo === "maquina") assert.equal(saved[0].cod_equipamento, null);
    } finally { db.close(); }
  });
}

test("falha em um registro desfaz toda a associação", () => {
  const db = new Database(":memory:");
  try {
    db.exec(`CREATE TABLE entrada_cana_caminhao_local (chave TEXT PRIMARY KEY, caminhao TEXT, data_iso TEXT, dados_json TEXT, atualizado_em TEXT);
      INSERT INTO entrada_cana_caminhao_local VALUES ('a', '12', '2026-11-01', '{}', NULL), ('b', '12', '2026-11-01', '{}', NULL);
      CREATE TRIGGER falha BEFORE UPDATE ON entrada_cana_caminhao_local WHEN OLD.chave = 'b' BEGIN SELECT RAISE(ABORT, 'falha simulada'); END;`);
    assert.throws(() => associarEquipamentoLocal(db, "caminhao", "12", "2026-11-01", "2026-11-01", 123), /falha simulada/);
    assert.equal((db.prepare("SELECT dados_json FROM entrada_cana_caminhao_local WHERE chave = 'a'").get() as { dados_json: string }).dados_json, "{}");
  } finally { db.close(); }
});
