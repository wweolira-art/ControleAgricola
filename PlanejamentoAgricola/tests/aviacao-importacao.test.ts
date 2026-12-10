import { strict as assert } from "node:assert";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { atualizarVoo, importarVoo, listarVoos, listarVoosParaEdicao } from "../server/indicadores/aviacao.ts";
import type { VooImportacao } from "../src/lib/aviacao-kml.ts";

test("grava voo, identifica talhão, evita repetição e filtra por data", () => {
  const dir = mkdtempSync(join(tmpdir(), "aviacao-teste-"));
  const arquivo = join(dir, "fazendas.json");
  const quadrado = [[[0,0],[2,0],[2,2],[0,2],[0,0]]];
  writeFileSync(arquivo, JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", properties: { Cod_fazend: 10, Lote: 2, Fazenda: "Teste" }, geometry: { type: "Polygon", coordinates: quadrado } }] }));
  const db = new Database(":memory:");
  try {
    const voo: VooImportacao = { nomeArquivo: "voo.kmz", data: "2026-09-23", features: [
      { type: "Feature", properties: { nome: "Tiro 1", tipo: "aplicacao" }, geometry: { type: "Polygon", coordinates: [[[0.5,0.5],[1,0.5],[1,1],[0.5,1],[0.5,0.5]]] } },
      { type: "Feature", properties: { nome: "Trajeto", tipo: "trajeto" }, geometry: { type: "LineString", coordinates: [[0,0],[1,1]] } },
    ] };
    const result = importarVoo(voo, db, arquivo);
    assert.equal(result.inserido, true);
    assert.deepEqual(result.associacoes.map((a) => [a.codFazenda, a.codTalhao]), [[10, 2]]);
    assert.equal(importarVoo({ ...voo, nomeArquivo: "renomeado.kmz" }, db, arquivo).inserido, false);
    const lista = listarVoos("2026-09-01", "2026-09-30", db, arquivo);
    assert.equal(lista.voos.length, 1);
    assert.equal(lista.voos[0].features.length, 2);
    assert.equal(listarVoos("2026-10-01", "2026-10-31", db, arquivo).voos.length, 0);
    atualizarVoo(result.id, { data: voo.data, talhoes: [{ codFazenda: 10, codTalhao: 2, data: "2026-10-02", servico: " Aplicação de adubo " }] }, db);
    assert.equal(listarVoosParaEdicao(db)[0].talhoes[0].servico, "Aplicação de adubo");
    assert.equal(listarVoos("2026-09-01", "2026-09-30", db, arquivo).voos.length, 0);
    assert.equal(listarVoos("2026-10-01", "2026-10-31", db, arquivo).voos[0].talhoes[0].servico, "Aplicação de adubo");
    assert.equal(importarVoo({ ...voo, data: "2026-10-02", dataOriginal: "2026-09-23" }, db, arquivo).inserido, false);
    assert.throws(() => atualizarVoo(result.id, { data: voo.data, talhoes: [{ codFazenda: 10, codTalhao: 2, data: "2026-02-30", servico: "X" }] }, db), /Data/);
    assert.equal(listarVoosParaEdicao(db)[0].talhoes[0].data, "2026-10-02");
    assert.throws(() => importarVoo({ ...voo, data: "2026-02-30" }, db, arquivo), /Data/);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("adiciona serviço aos voos já existentes sem alterar seus dados", () => {
  const db = new Database(":memory:");
  try {
    db.exec(`CREATE TABLE aviacao_voos (id TEXT PRIMARY KEY, arquivo TEXT NOT NULL, data_voo TEXT NOT NULL, importado_em TEXT NOT NULL, dados_json TEXT NOT NULL);
      INSERT INTO aviacao_voos VALUES ('antigo', 'voo.kmz', '2026-09-23', '2026-09-24', '[]');`);
    const rows = listarVoosParaEdicao(db);
    assert.equal(rows[0].arquivo, "voo.kmz");
    assert.equal(rows[0].servicoLegado, "");
    assert.equal(rows[0].data, "2026-09-23");
  } finally { db.close(); }
});

test("mantém datas e serviços independentes para talhões do mesmo voo", () => {
  const dir = mkdtempSync(join(tmpdir(), "aviacao-talhoes-"));
  const arquivo = join(dir, "fazendas.json");
  const poligono = (x: number) => [[[x,0],[x+1,0],[x+1,1],[x,1],[x,0]]];
  writeFileSync(arquivo, JSON.stringify({ type: "FeatureCollection", features: [1, 2].map((n) => ({ type: "Feature", properties: { Cod_fazend: 10, Lote: n, Fazenda: "Teste" }, geometry: { type: "Polygon", coordinates: poligono(n * 2) } })) }));
  const db = new Database(":memory:");
  try {
    const voo: VooImportacao = { nomeArquivo: "voo.kmz", data: "2026-09-01", talhoes: [
      { codFazenda: 10, codTalhao: 1, data: "2026-09-02", servico: "Adubo" },
      { codFazenda: 10, codTalhao: 2, data: "2026-10-03", servico: "Pulverização" },
    ], features: [1, 2].map((n) => ({ type: "Feature" as const, properties: { nome: "Faixa", tipo: "aplicacao" as const }, geometry: { type: "Polygon" as const, coordinates: poligono(n * 2 + 0.1) } })) };
    importarVoo(voo, db, arquivo);
    const setembro = listarVoos("2026-09-01", "2026-09-30", db, arquivo).voos[0];
    const outubro = listarVoos("2026-10-01", "2026-10-31", db, arquivo).voos[0];
    assert.deepEqual(setembro.talhoes.map((t) => [t.codTalhao, t.data, t.servico]), [[1, "2026-09-02", "Adubo"]]);
    assert.deepEqual(outubro.talhoes.map((t) => [t.codTalhao, t.data, t.servico]), [[2, "2026-10-03", "Pulverização"]]);
    assert.equal(setembro.features.length, 1);
    assert.equal(outubro.features.length, 1);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
