import { db } from "../db.js";
import { scanOrdsCollection, selfHrefFromItem, toNumber } from "../colheita/ords-common.js";

export type ParadaColheitaOrdsLocal = {
  chave: string;
  apiId: string | null;
  apiHref: string | null;
  motivo: string;
  observacao: string | null;
  inicio: string;
  fim: string;
  maquina: number | null;
  codEquipamento: number | null;
};

function iso(value: unknown) {
  if (value == null || String(value).trim() === "") return null;
  const date = new Date(String(value));
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function mapParadaColheitaOrds(item: Record<string, unknown>): ParadaColheitaOrdsLocal | null {
  const inicio = iso(item.datahorainicial ?? item.data_hora_inicial);
  const fim = iso(item.datahorafinal ?? item.data_hora_final);
  const motivo = String(item.motivoparada ?? item.motivo_parada ?? "").trim();
  if (!inicio || !fim || !motivo || fim <= inicio) return null;
  const apiId = item.id == null || String(item.id).trim() === "" ? null : String(item.id);
  const apiHref = selfHrefFromItem(item);
  const observacao = String(item.observacao ?? item.observação ?? item.observacoes ?? item.observações ?? item.obs ?? item.observation ?? "").trim() || null;
  return {
    chave: apiHref ?? (apiId ? `id:${apiId}` : `registro:${inicio}:${fim}:${motivo}`),
    apiId, apiHref, motivo, observacao, inicio, fim,
    maquina: toNumber(item.maquina ?? item.equipamento ?? item.frota),
    codEquipamento: toNumber(item.codequipamento ?? item.cod_equipamento ?? item.cod_eqpto),
  };
}

const INSERT = `INSERT INTO paradas_colheita_ords_local
  (chave, api_id, api_href, motivo, observacao, inicio, fim, maquina, cod_equipamento, atualizado_em)
  VALUES (@chave, @apiId, @apiHref, @motivo, @observacao, @inicio, @fim, @maquina, @codEquipamento, @atualizadoEm)
  ON CONFLICT(chave) DO UPDATE SET api_id=COALESCE(excluded.api_id, paradas_colheita_ords_local.api_id), api_href=excluded.api_href,
    motivo=excluded.motivo, observacao=excluded.observacao, inicio=excluded.inicio,
    fim=excluded.fim, maquina=excluded.maquina, cod_equipamento=excluded.cod_equipamento,
    atualizado_em=excluded.atualizado_em`;

export function salvarParadaColheitaOrdsLocal(row: ParadaColheitaOrdsLocal) {
  db.prepare(INSERT).run({ ...row, atualizadoEm: new Date().toISOString() });
}

export function deletarParadaColheitaOrdsLocal(apiHref: string) {
  db.prepare("DELETE FROM paradas_colheita_ords_local WHERE api_href = ? OR chave = ?").run(apiHref, apiHref);
}

export function listarParadasColheitaOrdsLocal(dataInicio: string, dataFim: string): ParadaColheitaOrdsLocal[] {
  const start = new Date(`${dataInicio}T00:00:00Z`);
  const end = new Date(`${dataFim}T00:00:00Z`);
  // Janela ampla para incluir eventos que cruzam a mudança do dia de colheita às 07:00.
  start.setUTCDate(start.getUTCDate() - 1);
  end.setUTCDate(end.getUTCDate() + 2);
  const rows = db.prepare(`SELECT chave, api_id, api_href, motivo, observacao, inicio, fim, maquina, cod_equipamento
    FROM paradas_colheita_ords_local WHERE fim > ? AND inicio < ? ORDER BY inicio DESC`)
    .all(start.toISOString(), end.toISOString()) as Array<{
      chave: string; api_id: string | null; api_href: string | null;
      motivo: string; observacao: string | null; inicio: string; fim: string;
      maquina: number | null; cod_equipamento: number | null;
    }>;
  return rows.map((row) => ({
    chave: row.chave, apiId: row.api_id, apiHref: row.api_href,
    motivo: row.motivo, observacao: row.observacao, inicio: row.inicio, fim: row.fim,
    maquina: row.maquina, codEquipamento: row.cod_equipamento,
  }));
}

export async function buscarParadaColheitaOrds(baseUrl: string, row: Pick<ParadaColheitaOrdsLocal, "inicio" | "fim" | "motivo">) {
  const collected = await scanOrdsCollection(baseUrl, {
    match: (item) => iso(item.datahorainicial ?? item.data_hora_inicial) === row.inicio
      && iso(item.datahorafinal ?? item.data_hora_final) === row.fim
      && String(item.motivoparada ?? item.motivo_parada ?? "").trim() === row.motivo,
    map: (item) => mapParadaColheitaOrds(item) as Record<string, unknown>,
  });
  return (collected.dados as unknown as ParadaColheitaOrdsLocal[])[0] ?? null;
}

/** A substituição da cópia só ocorre após a coleção ORDS ter sido lida por completo. */
export async function sincronizarParadasColheitaLocal(baseUrl: string) {
  const collected = await scanOrdsCollection(baseUrl, {
    match: () => true,
    map: (item) => mapParadaColheitaOrds(item) as Record<string, unknown> | null,
  });
  if (collected.hasMore) throw new Error("A ORDS retornou paradas parciais; a cópia local foi mantida.");
  const rows = collected.dados as unknown as ParadaColheitaOrdsLocal[];
  if (!rows.length) throw new Error("A ORDS não retornou paradas válidas; a cópia local foi mantida.");
  db.transaction(() => {
    db.prepare("DELETE FROM paradas_colheita_ords_local").run();
    const insert = db.prepare(INSERT);
    const atualizadoEm = new Date().toISOString();
    for (const row of rows) insert.run({ ...row, atualizadoEm });
  })();
  return { importados: rows.length, paginasOrds: collected.pages };
}
