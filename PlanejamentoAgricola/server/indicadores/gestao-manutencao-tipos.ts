import type Database from "better-sqlite3";

export type TipoManutencaoLocal = "corretiva" | "preventiva" | "preditiva" | "melhoria";
const tipos = new Set(["corretiva", "preventiva", "preditiva", "melhoria"]);
function tabela(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS manutencao_tipo_material_requisicao (
    numero_requisicao INTEGER NOT NULL,
    cod_material INTEGER NOT NULL,
    tipo TEXT NOT NULL CHECK(tipo IN ('corretiva','preventiva','preditiva','melhoria')),
    PRIMARY KEY(numero_requisicao, cod_material)
  )`);
}
function validar(requisicao: unknown, material: unknown) {
  if (!Number.isSafeInteger(requisicao) || Number(requisicao) <= 0 || !Number.isSafeInteger(material) || Number(material) <= 0)
    throw Object.assign(new Error("Requisição ou código do material inválido."), { status: 400 });
}
export function carregarTiposLocais(db: Database.Database) {
  tabela(db);
  const rows = db.prepare("SELECT numero_requisicao, cod_material, tipo FROM manutencao_tipo_material_requisicao").all() as Array<{ numero_requisicao: number; cod_material: number; tipo: TipoManutencaoLocal }>;
  return new Map(rows.map((r) => [`${r.numero_requisicao}:${r.cod_material}`, r.tipo]));
}
export function salvarTipoLocal(db: Database.Database, requisicao: unknown, material: unknown, tipo: unknown) {
  validar(requisicao, material);
  if (typeof tipo !== "string" || !tipos.has(tipo)) throw Object.assign(new Error("Tipo de manutenção inválido."), { status: 400 });
  tabela(db);
  db.prepare("INSERT INTO manutencao_tipo_material_requisicao (numero_requisicao, cod_material, tipo) VALUES (?, ?, ?) ON CONFLICT(numero_requisicao, cod_material) DO UPDATE SET tipo=excluded.tipo").run(requisicao, material, tipo);
}
export function removerTipoLocal(db: Database.Database, requisicao: unknown, material: unknown) {
  validar(requisicao, material); tabela(db);
  db.prepare("DELETE FROM manutencao_tipo_material_requisicao WHERE numero_requisicao=? AND cod_material=?").run(requisicao, material);
}
