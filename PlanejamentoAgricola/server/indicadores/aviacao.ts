import fs from "node:fs";
import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { geojsonPath } from "./mapa-fazendas.js";
import { localizarAplicacao, prepararContornos } from "./aviacao-geometria.js";
import type { VooFeature, VooImportacao } from "../../src/lib/aviacao-kml.js";

function erro(message: string): never { throw Object.assign(new Error(message), { status: 400 }); }
function tabela(database: Database.Database) {
  database.exec(`CREATE TABLE IF NOT EXISTS aviacao_voos (id TEXT PRIMARY KEY, arquivo TEXT NOT NULL, data_voo TEXT NOT NULL, importado_em TEXT NOT NULL, dados_json TEXT NOT NULL, servico TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS aviacao_voos_data_idx ON aviacao_voos(data_voo);`);
  const colunas = database.prepare("PRAGMA table_info(aviacao_voos)").all() as Array<{ name: string }>;
  if (!colunas.some((coluna) => coluna.name === "servico")) database.exec("ALTER TABLE aviacao_voos ADD COLUMN servico TEXT NOT NULL DEFAULT ''");
}
function validarDados(data: string, servico: unknown) {
  const date = new Date(`${data}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data ?? "") || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== data) erro("Data do voo inválida.");
  if (servico != null && (typeof servico !== "string" || servico.trim().length > 200)) erro("Informe um serviço com até 200 caracteres.");
  return String(servico ?? "").trim();
}
function validar(input: VooImportacao) {
  validarDados(input?.data, input?.servico);
  if (input.dataOriginal) validarDados(input.dataOriginal, "");
  if (!Array.isArray(input.features) || !input.features.length || input.features.length > 3000) erro("Quantidade de geometrias inválida.");
  let n = 0, applications = 0;
  for (const f of input.features) {
    if (f?.type !== "Feature" || !f.geometry || !["Polygon", "LineString"].includes(f.geometry.type) || !["aplicacao", "trajeto"].includes(f.properties?.tipo)) erro("Geometria de voo inválida.");
    if ((f.geometry.type === "Polygon") !== (f.properties.tipo === "aplicacao")) erro("Tipo de geometria incompatível.");
    const rings = f.geometry.type === "Polygon" ? f.geometry.coordinates : [f.geometry.coordinates];
    if (!Array.isArray(rings) || !rings.length) erro("Coordenadas ausentes.");
    for (const ring of rings) {
      if (!Array.isArray(ring) || ring.length < (f.geometry.type === "Polygon" ? 4 : 2)) erro("Coordenadas insuficientes.");
      n += ring.length;
      if (n > 300000) erro("O arquivo contém coordenadas demais.");
      for (const p of ring) if (!Array.isArray(p) || p.length !== 2 || !p.every((v) => typeof v === "number" && Number.isFinite(v)) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) erro("Coordenadas inválidas.");
      if (f.geometry.type === "Polygon" && (ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1])) erro("Polígono não está fechado.");
    }
    if (f.properties.tipo === "aplicacao") applications++;
  }
  if (!applications) erro("Não há polígonos de aplicação no voo.");
}
export function importarVoo(input: VooImportacao, database: Database.Database, geoPath = geojsonPath()) {
  validar(input);
  const raw = JSON.parse(fs.readFileSync(geoPath, "utf8"));
  const contornos = prepararContornos(raw.features ?? []);
  if (!contornos.length) erro("A camada de fazendas não contém talhões identificáveis.");
  const features = input.features.map((f: VooFeature) => ({ ...f, properties: { nome: String(f.properties.nome ?? "").slice(0, 150), tipo: f.properties.tipo, talhoes: f.geometry.type === "Polygon" ? localizarAplicacao(f.geometry.coordinates, contornos) : [] } }));
  const id = createHash("sha256").update(JSON.stringify({ data: input.dataOriginal || input.data, features: input.features })).digest("hex");
  tabela(database);
  const result = database.prepare("INSERT OR IGNORE INTO aviacao_voos(id,arquivo,data_voo,importado_em,dados_json,servico) VALUES (?,?,?,?,?,?)").run(id, String(input.nomeArquivo ?? "voo.kmz").slice(0, 255), input.data, new Date().toISOString(), JSON.stringify(features), String(input.servico ?? "").trim());
  const aplicacoes = features.filter((f) => f.properties.tipo === "aplicacao");
  return { id, data: input.data, inserido: result.changes > 0, aplicacoes: aplicacoes.length, semTalhao: aplicacoes.filter((f) => !f.properties.talhoes.length).length, associacoes: [...new Map(aplicacoes.flatMap((f) => f.properties.talhoes).map((t) => [`${t.codFazenda}:${t.codTalhao}`, t])).values()] };
}
export function listarVoosParaEdicao(database: Database.Database) {
  tabela(database);
  return database.prepare("SELECT id, arquivo, data_voo AS data, servico, importado_em AS importadoEm FROM aviacao_voos ORDER BY data_voo DESC, importado_em DESC").all() as Array<{ id: string; arquivo: string; data: string; servico: string; importadoEm: string }>;
}
export function atualizarVoo(id: string, dados: { data: string; servico?: string }, database: Database.Database) {
  if (!/^[a-f0-9]{64}$/.test(id)) erro("Voo inválido.");
  const servico = validarDados(dados?.data, dados?.servico);
  tabela(database);
  const result = database.prepare("UPDATE aviacao_voos SET data_voo = ?, servico = ? WHERE id = ?").run(dados.data, servico, id);
  if (!result.changes) throw Object.assign(new Error("Voo não encontrado."), { status: 404 });
  return { id, data: dados.data, servico };
}
export function listarVoos(inicio: string | undefined, fim: string | undefined, database: Database.Database, geoPath = geojsonPath()) {
  if ((inicio && !/^\d{4}-\d{2}-\d{2}$/.test(inicio)) || (fim && !/^\d{4}-\d{2}-\d{2}$/.test(fim)) || (inicio && fim && inicio > fim)) erro("Período inválido.");
  tabela(database);
  const rows = database.prepare("SELECT id,arquivo,data_voo,servico,importado_em,dados_json FROM aviacao_voos WHERE (? = '' OR data_voo >= ?) AND (? = '' OR data_voo <= ?) ORDER BY data_voo DESC, importado_em DESC").all(inicio ?? "", inicio ?? "", fim ?? "", fim ?? "") as Array<{ id: string; arquivo: string; data_voo: string; servico: string; importado_em: string; dados_json: string }>;
  const geojson = JSON.parse(fs.readFileSync(geoPath, "utf8"));
  return { voos: rows.map((row) => ({ id: row.id, arquivo: row.arquivo, data: row.data_voo, servico: row.servico, importadoEm: row.importado_em, features: JSON.parse(row.dados_json) })), geojson };
}
