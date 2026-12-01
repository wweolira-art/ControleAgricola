import assert from "node:assert/strict";
import { test } from "node:test";
import Database from "better-sqlite3";
import { criarCadastroFrentistas } from "./frentistas-transporte.js";

test("cadastra, altera e associa caminhões a frentistas locais", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE entrada_cana_caminhao_local (caminhao TEXT); INSERT INTO entrada_cana_caminhao_local VALUES ('3011'), ('3011'), ('2030')");
    const cadastro = criarCadastroFrentistas(db);
    cadastro.salvar(" Ana "); cadastro.salvar("Bruno");
    assert.deepEqual(cadastro.caminhoes(), ["2030", "3011"]);
    assert.throws(() => cadastro.salvar("ana"), /Já existe/);
    assert.throws(() => cadastro.vincular("3011", 999), /Selecione/);
    cadastro.vincular("3011", 1);
    cadastro.salvarCombustivel(1, "2026-11-01", "2026-11-30", 125.35);
    cadastro.salvarCombustivel(2, "2026-11-01", "2026-11-30", 230);
    assert.equal(cadastro.combustivel(1, "2026-11-01", "2026-11-30"), 125.35);
    assert.equal(cadastro.combustivel(2, "2026-11-01", "2026-11-30"), 230);
    assert.equal(cadastro.combustivel(1, "2026-12-01", "2026-12-31"), 0);
    assert.deepEqual(cadastro.vinculos(), [{ caminhao: "3011", frentistaId: 1, frentista: "Ana" }]);
    assert.throws(() => cadastro.excluir(1), /Remova os vínculos/);
    cadastro.salvar("Ana Silva", 1);
    assert.equal((cadastro.vinculos()[0] as { frentista: string }).frentista, "Ana Silva");
    cadastro.vincular("3011", 2);
    assert.deepEqual(cadastro.vinculos(), [{ caminhao: "3011", frentistaId: 2, frentista: "Bruno" }]);
    cadastro.desvincular("3011");
    assert.throws(() => cadastro.excluir(2), /combustível/);
    cadastro.salvarCombustivel(2, "2026-11-01", "2026-11-30", 0);
    cadastro.excluir(2);
    assert.equal(cadastro.vinculos().length, 0);
    assert.equal(cadastro.listar().length, 1);
  } finally { db.close(); }
});
