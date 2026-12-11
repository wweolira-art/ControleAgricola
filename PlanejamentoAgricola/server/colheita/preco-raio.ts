import {
  ORDS_MAX_ROWS,
  scanOrdsCollection,
  selfHrefFromItem,
  toNumber,
} from "./ords-common.js";
import { randomUUID } from "node:crypto";
import { db } from "../db.js";

const DEFAULT_ORDS_URL =
  "https://g58645a2c384a96-bd1.adb.sa-saopaulo-1.oraclecloudapps.com/ords/admin/precoraio/";

function baseUrl() {
  const fromEnv = process.env.ORDS_PRECO_RAIO_URL?.trim() || process.env.PRECO_RAIO_ORDS_URL?.trim();
  return (fromEnv || DEFAULT_ORDS_URL).replace(/\/?$/, "/");
}

export interface PrecoRaioRow {
  raio: number | null;
  preco: number | null;
  producao: number | null;
  dataInicio: string | null;
  dataFinal: string | null;
  selfHref?: string | null;
}

type PrecoRaioLocal = {
  chave: string;
  raio: number;
  preco: number | null;
  data_inicio: string;
  data_final: string | null;
};

function rowLocal(row: PrecoRaioLocal): PrecoRaioRow {
  return {
    raio: row.raio,
    preco: row.preco,
    producao: row.preco,
    dataInicio: row.data_inicio,
    dataFinal: row.data_final,
    selfHref: row.chave,
  };
}

function numberValue(value: unknown) {
  if (typeof value === "string") return toNumber(value.replace(/\./g, "").replace(",", "."));
  return toNumber(value);
}

function mapItem(item: Record<string, unknown>): PrecoRaioRow | null {
  if (!item || typeof item !== "object") return null;
  const preco = numberValue(item.preco ?? item.PRECO ?? item.producao ?? item.PRODUCAO ?? item.valor ?? item.VALOR);
  return {
    raio: numberValue(item.raio ?? item.RAIO),
    preco,
    producao: preco,
    dataInicio: item.datainicio != null ? String(item.datainicio).trim() : item.DATAINICIO != null ? String(item.DATAINICIO).trim() : null,
    dataFinal: item.datafinal != null ? String(item.datafinal).trim() : item.DATAFINAL != null ? String(item.DATAFINAL).trim() : null,
    selfHref: selfHrefFromItem(item as { links?: { rel?: string; href?: string }[] }),
  };
}

function dataValida(value: string | null | undefined) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function ativoNaData(row: PrecoRaioRow, referencia: string | null) {
  if (!referencia) return true;
  if (dataValida(row.dataInicio) && row.dataInicio! > referencia) return false;
  if (dataValida(row.dataFinal) && row.dataFinal! < referencia) return false;
  return true;
}

export function listarPrecoRaio(filtros: {
  limit?: number | string | null;
  dataInicio?: string | null;
  dataFim?: string | null;
  todos?: boolean;
} = {}) {
  const userLimit = toNumber(filtros.limit);
  const maxRows = userLimit != null && userLimit > 0 ? Math.min(userLimit, ORDS_MAX_ROWS) : undefined;
  const todos = (db.prepare("SELECT chave, raio, preco, data_inicio, data_final FROM preco_raio_local ORDER BY raio, data_inicio DESC, chave").all() as PrecoRaioLocal[])
    .map(rowLocal)
    // Mantém preços nulos na lista para que registros criados sem valor possam
    // ser corrigidos pela tela de administração.
    .filter((row) => row.raio != null)
    .sort((a, b) => (a.raio ?? 0) - (b.raio ?? 0) || String(b.dataInicio ?? "").localeCompare(String(a.dataInicio ?? "")));
  const referencia = dataValida(filtros.dataFim) ? filtros.dataFim! : dataValida(filtros.dataInicio) ? filtros.dataInicio! : null;
  const ativos = todos.filter((row) => ativoNaData(row, referencia));
  const vigentePorRaio = new Map<number | null, PrecoRaioRow>();
  // A lista já está ordenada da vigência mais recente para a mais antiga.
  // Em caso de cadastros sobrepostos, preserva a faixa mais recente.
  for (const row of ativos) {
    if (!vigentePorRaio.has(row.raio)) vigentePorRaio.set(row.raio, row);
  }
  const dadosSemLimite = filtros.todos
    ? todos
    : [...vigentePorRaio.values()].sort((a, b) => (a.raio ?? 0) - (b.raio ?? 0));
  const dados = maxRows != null ? dadosSemLimite.slice(0, maxRows) : dadosSemLimite;

  return {
    fonte: "local" as const,
    filtros: { limit: maxRows ?? ORDS_MAX_ROWS, dataInicio: filtros.dataInicio ?? null, dataFim: filtros.dataFim ?? null, referencia },
    resumo: {
      totalLinhas: dados.length,
      paginasOrds: 0,
      truncado: dadosSemLimite.length > dados.length,
    },
    dados,
  };
}

/** Importação explícita da coleção completa; nenhuma gravação ocorre se a leitura for parcial. */
export async function sincronizarPrecoRaioLocal() {
  const collected = await scanOrdsCollection(baseUrl(), {
    match: (item) => Boolean(mapItem(item)),
    map: (item) => mapItem(item) as Record<string, unknown>,
  });
  if (collected.hasMore) throw new Error("A coleção ORDS retornou dados parciais; a cópia SQLite foi mantida.");
  const rows = (collected.dados as unknown as PrecoRaioRow[]).filter((row) => row.raio != null && dataValida(row.dataInicio));
  if (!rows.length) throw new Error("A coleção ORDS não retornou preços válidos; a cópia SQLite foi mantida.");
  const insert = db.prepare(`INSERT INTO preco_raio_local (chave, raio, preco, data_inicio, data_final, origem, atualizado_em)
    VALUES (?, ?, ?, ?, ?, 'ords', ?)
    ON CONFLICT(chave) DO NOTHING`);
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare("DELETE FROM preco_raio_local WHERE origem = 'ords'").run();
    for (const row of rows) {
      insert.run(row.selfHref || `ords:${row.raio}:${row.dataInicio}:${row.dataFinal ?? ""}`, row.raio, row.preco, row.dataInicio, row.dataFinal, now);
    }
  })();
  return { importados: rows.length, paginasOrds: collected.pages };
}

export function salvarPrecoRaio(params: {
  raio?: number | string | null;
  preco?: number | string | null;
  dataInicio?: string | null;
  dataFinal?: string | null;
  selfHref?: string | null;
}) {
  const raio = toNumber(params.raio == null ? null : String(params.raio).replace(",", "."));
  const preco = toNumber(params.preco == null ? null : String(params.preco).replace(",", "."));
  const dataInicio = String(params.dataInicio ?? "").trim();
  const dataFinal = String(params.dataFinal ?? "").trim() || null;
  if (raio == null || raio < 0) throw Object.assign(new Error("Informe um raio válido."), { status: 400 });
  if (preco == null || preco < 0) throw Object.assign(new Error("Informe um preço válido."), { status: 400 });
  if (!dataValida(dataInicio)) throw Object.assign(new Error("Informe a data inicial no formato AAAA-MM-DD."), { status: 400 });
  if (dataFinal && !dataValida(dataFinal)) throw Object.assign(new Error("Informe a data final no formato AAAA-MM-DD."), { status: 400 });
  if (dataFinal && dataFinal < dataInicio) throw Object.assign(new Error("A data final não pode ser anterior à inicial."), { status: 400 });

  const chaveExistente = params.selfHref?.trim() || null;
  if (chaveExistente && !db.prepare("SELECT 1 FROM preco_raio_local WHERE chave = ?").get(chaveExistente)) {
    throw Object.assign(new Error("Preço por raio não encontrado na cópia local. Atualize a lista."), { status: 404 });
  }
  const chave = chaveExistente ?? `local:${randomUUID()}`;
  db.prepare(`INSERT INTO preco_raio_local (chave, raio, preco, data_inicio, data_final, origem, atualizado_em)
    VALUES (?, ?, ?, ?, ?, 'local', ?)
    ON CONFLICT(chave) DO UPDATE SET raio = excluded.raio, preco = excluded.preco,
      data_inicio = excluded.data_inicio, data_final = excluded.data_final, origem = 'local', atualizado_em = excluded.atualizado_em`)
    .run(chave, raio, preco, dataInicio, dataFinal, new Date().toISOString());
  return { resumo: { acao: chaveExistente ? "atualizar" : "criar", raio, preco, dataInicio, dataFinal }, dados: { selfHref: chave } };
}
