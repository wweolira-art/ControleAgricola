import type Database from "better-sqlite3";

/** Atualiza apenas entradas do equipamento e período escolhidos, em uma transação. */
export function associarEquipamentoLocal(
  db: Database.Database,
  tipo: "caminhao" | "maquina",
  numero: string,
  dataInicio: string,
  dataFim: string,
  codEquipamento: number | null,
) {
  const tabela = tipo === "caminhao" ? "entrada_cana_caminhao_local" : "entrada_cana_maquina_local";
  const coluna = tipo === "caminhao" ? "caminhao" : "maquina";
  const rows = db.prepare(`SELECT chave, dados_json FROM ${tabela} WHERE ${coluna} = ? AND data_iso >= ? AND data_iso <= ?${tipo === "maquina" ? " AND equipamento_manual = 0" : ""}`).all(numero, dataInicio, dataFim) as { chave: string; dados_json: string }[];
  const update = db.prepare(tipo === "caminhao"
    ? `UPDATE entrada_cana_caminhao_local SET dados_json = ?, atualizado_em = ? WHERE chave = ?`
    : `UPDATE entrada_cana_maquina_local SET dados_json = ?, atualizado_em = ?, cod_equipamento = ? WHERE chave = ?`);
  return db.transaction(() => {
    const agora = new Date().toISOString();
    return rows.map(({ chave, dados_json }) => {
      const row = { ...JSON.parse(dados_json), codEquipamento };
      if (tipo === "caminhao") update.run(JSON.stringify(row), agora, chave);
      else update.run(JSON.stringify(row), agora, codEquipamento == null ? null : String(codEquipamento), chave);
      return row as Record<string, unknown>;
    });
  })();
}
