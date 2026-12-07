import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { abrirRepositorioBiometria } from "../server/agrocontrol-biometria-repositorio.js";

test("recebe e conserva o tipo de linha sem atribuir um tipo ao histórico", () => {
  const pasta = mkdtempSync(join(tmpdir(), "biometria-espacamento-"));
  const arquivo = join(pasta, "teste.db");
  const db = new DatabaseSync(arquivo);
  db.exec(`CREATE TABLE analise_biometrica_itens (code INTEGER PRIMARY KEY);
    INSERT INTO analise_biometrica_itens VALUES (1);
    CREATE TABLE analise_biometrica_lancamentos (id INTEGER PRIMARY KEY, collected_at TEXT, data_label TEXT, point_code TEXT, item_code INTEGER, farm_code TEXT, field_code TEXT, variety TEXT, value REAL, updated_at TEXT,
      UNIQUE(collected_at, point_code, item_code, farm_code, field_code, variety, value));
    INSERT INTO analise_biometrica_lancamentos VALUES (1, '2026-01-01', '01/01/2026', '1', 1, '1', '1', 'A', 2, '2026-01-01');`);
  db.close();
  const repo = abrirRepositorioBiometria(arquivo);
  try {
    const usuario = { idUsuario: 1, nome: "Teste", perfil: "admin" };
    const entrada = { data: "2026-01-02", codPonto: 1, codItem: 1, codFazenda: 1, codTalhao: 1, variedade: "A", valor: 2, tipoLinha: "dupla", idEnvio: "teste" };
    const recebidos = repo.gravar([entrada], usuario);
    assert.equal(recebidos[0].tipo_linha, "dupla");
    assert.equal(repo.gravar([entrada], usuario)[0].tipo_linha, "dupla");
    assert.equal(repo.listar()[0].tipo_linha, null);
  } finally {
    repo.fechar();
    rmSync(pasta, { recursive: true, force: true });
  }
});
