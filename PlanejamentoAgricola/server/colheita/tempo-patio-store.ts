import type Database from "better-sqlite3";
import { diaUtcFromIso } from "./ords-common.js";

export function prepararTempoPatio(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS entrada_cana_tempo_patio_local (
    chave TEXT PRIMARY KEY, data_iso TEXT NOT NULL, dados_json TEXT NOT NULL, atualizado_em TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tempo_patio_data ON entrada_cana_tempo_patio_local(data_iso);`);
}

export function salvarTempoPatio(db: Database.Database, item: Record<string, unknown>) {
  const data = diaUtcFromIso(item.data_movimento);
  const pesagem = String(item.pesagem ?? "").trim();
  const fazenda = String(item.fazenda ?? "").trim();
  const talhao = String(item.talhao ?? "").trim();
  if (!data || !pesagem || !fazenda || !talhao) throw new Error("Tempo de pátio exige data, pesagem, fazenda e talhão.");
  prepararTempoPatio(db);
  const chave = JSON.stringify([data, pesagem, fazenda, talhao]);
  db.prepare(`INSERT INTO entrada_cana_tempo_patio_local (chave, data_iso, dados_json, atualizado_em)
    VALUES (?, ?, ?, ?) ON CONFLICT(chave) DO UPDATE SET dados_json=excluded.dados_json, atualizado_em=excluded.atualizado_em`)
    .run(chave, data, JSON.stringify(item), new Date().toISOString());
}

export function consultarTempoPatio(db: Database.Database, inicio: string | null, fim: string | null) {
  prepararTempoPatio(db);
  const rows = db.prepare(`SELECT dados_json FROM entrada_cana_tempo_patio_local
    WHERE (@inicio IS NULL OR data_iso >= @inicio) AND (@fim IS NULL OR data_iso <= @fim)
    ORDER BY data_iso DESC, chave`).all({ inicio, fim }) as { dados_json: string }[];
  return rows.map(row => JSON.parse(row.dados_json) as Record<string, unknown>);
}
