import fs from "node:fs";
import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import { geojsonPath } from "./mapa-fazendas.js";
import { localizarAplicacao, prepararContornos } from "./aviacao-geometria.js";
import type { DadoTalhaoVoo, VooFeature, VooImportacao } from "../../src/lib/aviacao-kml.js";

function erro(message: string): never { throw Object.assign(new Error(message), { status: 400 }); }
function tabela(database: Database.Database) {
  database.exec(`CREATE TABLE IF NOT EXISTS aviacao_voos (id TEXT PRIMARY KEY, arquivo TEXT NOT NULL, data_voo TEXT NOT NULL, importado_em TEXT NOT NULL, dados_json TEXT NOT NULL, servico TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS aviacao_voos_data_idx ON aviacao_voos(data_voo);`);
  const colunas = database.prepare("PRAGMA table_info(aviacao_voos)").all() as Array<{ name: string }>;
  if (!colunas.some((coluna) => coluna.name === "servico")) database.exec("ALTER TABLE aviacao_voos ADD COLUMN servico TEXT NOT NULL DEFAULT ''");
  database.exec(`CREATE TABLE IF NOT EXISTS aviacao_talhoes (voo_id TEXT NOT NULL REFERENCES aviacao_voos(id) ON DELETE CASCADE, cod_fazenda INTEGER NOT NULL, cod_talhao INTEGER NOT NULL, data_aplicacao TEXT NOT NULL, servico TEXT NOT NULL DEFAULT '', PRIMARY KEY(voo_id, cod_fazenda, cod_talhao));
    CREATE INDEX IF NOT EXISTS aviacao_talhoes_data_idx ON aviacao_talhoes(data_aplicacao);`);
}
function validarDados(data: string, servico: unknown) {
  const date = new Date(`${data}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data ?? "") || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== data) erro("Data do voo inválida.");
  if (servico != null && (typeof servico !== "string" || servico.trim().length > 200)) erro("Informe um serviço com até 200 caracteres.");
  return String(servico ?? "").trim();
}
function validar(input: VooImportacao) {
  validarDados(input?.data, "");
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
function prepararVoo(input: VooImportacao, geoPath: string) {
  validar(input);
  const raw = JSON.parse(fs.readFileSync(geoPath, "utf8"));
  const contornos = prepararContornos(raw.features ?? []);
  if (!contornos.length) erro("A camada de fazendas não contém talhões identificáveis.");
  const features = input.features.map((f: VooFeature) => ({ ...f, properties: { nome: String(f.properties.nome ?? "").slice(0, 150), tipo: f.properties.tipo, talhoes: f.geometry.type === "Polygon" ? localizarAplicacao(f.geometry.coordinates, contornos) : [] } }));
  const aplicacoes = features.filter((f) => f.properties.tipo === "aplicacao");
  const associacoes = [...new Map(aplicacoes.flatMap((f) => f.properties.talhoes).map((t) => [`${t.codFazenda}:${t.codTalhao}`, t])).values()];
  return { features, aplicacoes, associacoes };
}
export function previsualizarVoo(input: VooImportacao, geoPath = geojsonPath()) {
  const { aplicacoes, associacoes } = prepararVoo(input, geoPath);
  return { aplicacoes: aplicacoes.length, semTalhao: aplicacoes.filter((f) => !f.properties.talhoes.length).length, associacoes };
}
function validarTalhoes(dados: DadoTalhaoVoo[] | undefined, associados: Array<{codFazenda: number; codTalhao: number}>, dataPadrao: string) {
  if (dados != null && !Array.isArray(dados)) erro("Dados dos talhões inválidos.");
  const permitidos = new Set(associados.map((t) => `${t.codFazenda}:${t.codTalhao}`));
  const items = new Map<string, DadoTalhaoVoo>();
  for (const item of dados ?? []) {
    const chave = `${item?.codFazenda}:${item?.codTalhao}`;
    if (!permitidos.has(chave) || items.has(chave)) erro("Talhão inválido ou duplicado para este voo.");
    const servico = validarDados(item.data, item.servico);
    items.set(chave, { codFazenda: item.codFazenda, codTalhao: item.codTalhao, data: item.data, servico });
  }
  return associados.map((t) => items.get(`${t.codFazenda}:${t.codTalhao}`) ?? { ...t, data: dataPadrao, servico: "" });
}
function salvarTalhoes(database: Database.Database, id: string, items: DadoTalhaoVoo[]) {
  const save = database.prepare("INSERT INTO aviacao_talhoes(voo_id,cod_fazenda,cod_talhao,data_aplicacao,servico) VALUES (?,?,?,?,?) ON CONFLICT(voo_id,cod_fazenda,cod_talhao) DO UPDATE SET data_aplicacao=excluded.data_aplicacao,servico=excluded.servico");
  for (const t of items) save.run(id, t.codFazenda, t.codTalhao, t.data, t.servico);
}
export function importarVoo(input: VooImportacao, database: Database.Database, geoPath = geojsonPath()) {
  const { features, aplicacoes, associacoes } = prepararVoo(input, geoPath);
  const talhoes = validarTalhoes(input.talhoes, associacoes, input.data);
  const id = createHash("sha256").update(JSON.stringify({ data: input.dataOriginal || input.data, features: input.features })).digest("hex");
  tabela(database);
  const inserido = database.transaction(() => {
    const result = database.prepare("INSERT OR IGNORE INTO aviacao_voos(id,arquivo,data_voo,importado_em,dados_json) VALUES (?,?,?,?,?)").run(id, String(input.nomeArquivo ?? "voo.kmz").slice(0, 255), input.data, new Date().toISOString(), JSON.stringify(features));
    if (result.changes) salvarTalhoes(database, id, talhoes);
    return result.changes > 0;
  })();
  return { id, data: input.data, inserido, aplicacoes: aplicacoes.length, semTalhao: aplicacoes.filter((f) => !f.properties.talhoes.length).length, associacoes };
}
type StoredVoo = { id: string; arquivo: string; data: string; servico: string; importadoEm: string; dados_json: string };
function dadosVoo(row: StoredVoo, database: Database.Database) {
  const features = JSON.parse(row.dados_json) as Array<{properties: {talhoes: Array<{codFazenda: number; codTalhao: number; fazenda: string}>}}>;
  const associados = [...new Map(features.flatMap((f) => f.properties.talhoes ?? []).map((t) => [`${t.codFazenda}:${t.codTalhao}`, t])).values()];
  const stored = database.prepare("SELECT cod_fazenda AS codFazenda, cod_talhao AS codTalhao, data_aplicacao AS data, servico FROM aviacao_talhoes WHERE voo_id=?").all(row.id) as DadoTalhaoVoo[];
  const values = new Map(stored.map((t) => [`${t.codFazenda}:${t.codTalhao}`, t]));
  return { ...row, features, talhoes: associados.map((t) => ({ ...t, data: values.get(`${t.codFazenda}:${t.codTalhao}`)?.data ?? row.data, servico: values.get(`${t.codFazenda}:${t.codTalhao}`)?.servico ?? "" })) };
}
export function listarVoosParaEdicao(database: Database.Database) {
  tabela(database);
  const rows = database.prepare("SELECT id,arquivo,data_voo AS data,servico,importado_em AS importadoEm,dados_json FROM aviacao_voos ORDER BY data_voo DESC,importado_em DESC").all() as StoredVoo[];
  return rows.map((row) => { const v = dadosVoo(row, database); return { id: v.id, arquivo: v.arquivo, data: v.data, servicoLegado: v.servico, importadoEm: v.importadoEm, talhoes: v.talhoes }; });
}
export function atualizarVoo(id: string, dados: { data: string; talhoes: DadoTalhaoVoo[] }, database: Database.Database) {
  if (!/^[a-f0-9]{64}$/.test(id)) erro("Voo inválido.");
  validarDados(dados?.data, "");
  tabela(database);
  const row = database.prepare("SELECT id,arquivo,data_voo AS data,servico,importado_em AS importadoEm,dados_json FROM aviacao_voos WHERE id=?").get(id) as StoredVoo | undefined;
  if (!row) throw Object.assign(new Error("Voo não encontrado."), { status: 404 });
  if (!Array.isArray(dados.talhoes)) erro("Informe os dados de cada talhão.");
  const atuais = dadosVoo(row, database).talhoes;
  if (dados.talhoes.length !== atuais.length) erro("Informe todos os talhões identificados no voo.");
  const talhoes = validarTalhoes(dados.talhoes, atuais, dados.data);
  database.transaction(() => { database.prepare("UPDATE aviacao_voos SET data_voo=? WHERE id=?").run(dados.data, id); salvarTalhoes(database, id, talhoes); })();
  return { id, data: dados.data, talhoes };
}
export function listarVoos(inicio: string | undefined, fim: string | undefined, database: Database.Database, geoPath = geojsonPath()) {
  if ((inicio && !/^\d{4}-\d{2}-\d{2}$/.test(inicio)) || (fim && !/^\d{4}-\d{2}-\d{2}$/.test(fim)) || (inicio && fim && inicio > fim)) erro("Período inválido.");
  tabela(database);
  const rows = database.prepare("SELECT id,arquivo,data_voo AS data,servico,importado_em AS importadoEm,dados_json FROM aviacao_voos ORDER BY data_voo DESC,importado_em DESC").all() as StoredVoo[];
  const geojson = JSON.parse(fs.readFileSync(geoPath, "utf8"));
  const dentro = (data: string) => (!inicio || data >= inicio) && (!fim || data <= fim);
  const voos = rows.flatMap((row) => {
    const voo = dadosVoo(row, database);
    const mapa = new Map(voo.talhoes.map((t) => [`${t.codFazenda}:${t.codTalhao}`, t]));
    const features = voo.features.flatMap((f) => {
      const properties = f.properties as typeof f.properties & { tipo: string };
      if (properties.tipo === "trajeto") return [f];
      const talhoes = (properties.talhoes ?? []).map((t) => mapa.get(`${t.codFazenda}:${t.codTalhao}`)).filter((t): t is NonNullable<typeof t> => Boolean(t) && dentro(t!.data));
      if (!talhoes.length && ((properties.talhoes?.length ?? 0) > 0 || !dentro(voo.data))) return [];
      return [{ ...f, properties: { ...properties, talhoes } }];
    });
    if (!features.some((f) => (f.properties as { tipo?: string }).tipo === "aplicacao")) return [];
    return [{ id: voo.id, arquivo: voo.arquivo, data: voo.data, servicoLegado: voo.servico, importadoEm: voo.importadoEm, talhoes: voo.talhoes.filter((t) => dentro(t.data)), features }];
  });
  return { voos, geojson };
}
