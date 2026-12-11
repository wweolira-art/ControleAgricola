import { oracleNumber, oracleText, withOracle } from "../oracle.js";
import { listarEntradaCanaCaminhao } from "./entrada-cana-caminhao-list.js";
import { listarEntradaCanaMaquinaList } from "./entrada-cana-maquina-list.js";
import { ORDS_MAX_ROWS, postOrdsItem, putOrdsItem, scanOrdsCollection, selfHrefFromItem, toNumber, invalidateOrdsPageCache } from "./ords-common.js";
import { db } from "../db.js";
import { randomUUID } from "node:crypto";

const DEFAULT_ORDS_URL =
  "https://g58645a2c384a96-bd1.adb.sa-saopaulo-1.oraclecloudapps.com/ords/admin/fazendausina/";

function baseUrl() {
  const fromEnv = process.env.ORDS_FAZENDA_USINA_URL?.trim() || process.env.FAZENDA_USINA_ORDS_URL?.trim();
  return (fromEnv || DEFAULT_ORDS_URL).replace(/\/?$/, "/");
}

export interface FazendaUsinaRow {
  descricaoUsina: string | null;
  codSistema: number | null;
  raio: number | null;
  selfHref?: string | null;
}

type FazendaUsinaLocal = {
  chave: string;
  descricao_usina: string;
  cod_sistema: number | null;
  raio: number | null;
  self_href: string | null;
};

function mapLocal(row: FazendaUsinaLocal): FazendaUsinaRow {
  return {
    descricaoUsina: row.descricao_usina,
    codSistema: row.cod_sistema,
    raio: row.raio,
    selfHref: row.self_href,
  };
}

function salvarLocal(row: FazendaUsinaRow, chave: string, origem: "ords" | "local") {
  if (!row.descricaoUsina) return;
  db.prepare(`INSERT INTO fazenda_usina_local (chave, descricao_usina, cod_sistema, raio, self_href, origem, atualizado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(chave) DO UPDATE SET descricao_usina=excluded.descricao_usina,
      cod_sistema=excluded.cod_sistema, raio=excluded.raio, self_href=excluded.self_href,
      origem=excluded.origem, atualizado_em=excluded.atualizado_em`)
    .run(chave, row.descricaoUsina, row.codSistema, row.raio, row.selfHref ?? null, origem, new Date().toISOString());
}

function mapItem(item: Record<string, unknown>): FazendaUsinaRow | null {
  if (!item || typeof item !== "object") return null;
  return {
    descricaoUsina: item.descricaousina != null ? String(item.descricaousina).trim() : null,
    codSistema: toNumber(item.cod_sistema),
    raio: toNumber(item.raio),
    selfHref: selfHrefFromItem(item as { links?: { rel?: string; href?: string }[] }),
  };
}

function codigoPrefixo(descricao: string | null) {
  if (!descricao) return null;
  const m = String(descricao).trim().match(/^(\d{2}\.\d+)/);
  return m ? m[1] : null;
}

function matchBusca(row: FazendaUsinaRow, busca: string | null) {
  if (!busca) return true;
  const q = busca.toLowerCase();
  const blob = [row.descricaoUsina, row.codSistema, row.raio].filter((v) => v != null && v !== "").join(" ").toLowerCase();
  return blob.includes(q);
}

async function buscarHrefRemoto(descricaoUsina: string, codSistema: number | null, raio: number | null) {
  const collected = await scanOrdsCollection(baseUrl(), {
    match: (item) => String(item.descricaousina ?? "").trim().toLowerCase() === descricaoUsina.toLowerCase(),
    map: (item) => mapItem(item) as Record<string, unknown>,
  });
  const rows = collected.dados as unknown as FazendaUsinaRow[];
  return rows.find((row) => row.codSistema === codSistema && row.raio === raio)?.selfHref
    ?? rows.find((row) => row.codSistema === codSistema)?.selfHref
    ?? rows[0]?.selfHref ?? null;
}

function coletarMapeamentos(filtros: { busca?: string | null; limit?: number | null } = {}) {
  const busca = filtros.busca?.trim() || null;
  const userLimit = toNumber(filtros.limit);
  const maxRows = userLimit != null && userLimit > 0 ? Math.min(userLimit, ORDS_MAX_ROWS) : undefined;

  const todos = (db.prepare("SELECT chave, descricao_usina, cod_sistema, raio, self_href FROM fazenda_usina_local ORDER BY descricao_usina COLLATE NOCASE, chave").all() as FazendaUsinaLocal[])
    .map(mapLocal).filter((row) => matchBusca(row, busca));
  const dados = maxRows != null ? todos.slice(0, maxRows) : todos;
  return { dados, pages: 0, hasMore: todos.length > dados.length, maxRows: maxRows ?? ORDS_MAX_ROWS, busca };
}

export function listarFazendaUsina(filtros: { busca?: string | null; limit?: number | null } = {}) {
  const collected = coletarMapeamentos(filtros);
  return {
    fonte: "local" as const,
    filtros: { busca: collected.busca, limit: collected.maxRows },
    resumo: {
      totalLinhas: collected.dados.length,
      paginasOrds: collected.pages,
      comCodSistema: collected.dados.filter((r) => r.codSistema != null).length,
      truncado: collected.hasMore,
    },
    dados: collected.dados,
  };
}

/** Sincronização explícita da ORDS. Falhas ou leitura parcial preservam a cópia SQLite. */
export async function sincronizarFazendaUsinaLocal() {
  const collected = await scanOrdsCollection(baseUrl(), {
    match: (item) => Boolean(mapItem(item)),
    map: (item) => mapItem(item) as Record<string, unknown>,
  });
  if (collected.hasMore) throw new Error("A ORDS retornou fazendas parciais; a cópia local foi mantida.");
  const rows = (collected.dados as unknown as FazendaUsinaRow[]).filter((row) => Boolean(row.descricaoUsina));
  if (!rows.length) throw new Error("A ORDS não retornou fazendas válidas; a cópia local foi mantida.");
  db.transaction(() => {
    // Todos os cadastros são enviados à ORDS; a sincronização completa
    // substitui a cópia local para refletir também edições feitas fora da tela.
    db.prepare("DELETE FROM fazenda_usina_local").run();
    const now = new Date().toISOString();
    const insert = db.prepare(`INSERT OR IGNORE INTO fazenda_usina_local
      (chave, descricao_usina, cod_sistema, raio, self_href, origem, atualizado_em)
      VALUES (?, ?, ?, ?, ?, 'ords', ?)`);
    for (const row of rows) {
      const chave = row.selfHref ?? `ords:${row.descricaoUsina}`;
      insert.run(chave, row.descricaoUsina, row.codSistema, row.raio, row.selfHref ?? null, now);
    }
  })();
  return { importados: rows.length, paginasOrds: collected.pages };
}

export async function listarFazendasSistema(filtros: { busca?: string | null } = {}) {
  const busca = filtros.busca?.trim() || null;
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT f.cod_fazenda, f.descricao, f.distancia
         FROM agricola.fazenda f
        WHERE NVL(f.cod_fazenda, -1) <> 0
          AND (:busca IS NULL
               OR UPPER(f.descricao) LIKE '%' || UPPER(:busca) || '%'
               OR TO_CHAR(f.cod_fazenda) LIKE '%' || :busca || '%')
        ORDER BY f.descricao, f.cod_fazenda`,
      { busca },
    );
    const dados = ((result.rows ?? []) as Record<string, unknown>[]).map((row) => ({
      codFazenda: oracleNumber(row, "cod_fazenda") ?? toNumber(row.COD_FAZENDA),
      descricao: oracleText(row, "descricao") || (row.DESCRICAO != null ? String(row.DESCRICAO).trim() : null),
      distancia: oracleNumber(row, "distancia") ?? toNumber(row.DISTANCIA),
    }));
    return { filtros: { busca }, resumo: { totalLinhas: dados.length }, dados };
  });
}

export async function listarFazendasEntrada(filtros: {
  dataInicio?: string | null;
  dataFim?: string | null;
  busca?: string | null;
} = {}) {
  const [caminhao, maquina] = await Promise.all([
    listarEntradaCanaCaminhao({ dataInicio: filtros.dataInicio, dataFim: filtros.dataFim, busca: null }),
    listarEntradaCanaMaquinaList({ dataInicio: filtros.dataInicio, dataFim: filtros.dataFim, busca: null }),
  ]);

  const mapa = new Map<
    string,
    { fazenda: string; codigoPrefixo: string | null; qtdEntradas: number; origens: Set<string>; ultimaData: string | null }
  >();

  const add = (fazenda: string | null, origem: string, data: string | null) => {
    if (fazenda == null || String(fazenda).trim() === "") return;
    const key = String(fazenda).trim();
    const prev = mapa.get(key) || {
      fazenda: key,
      codigoPrefixo: codigoPrefixo(key),
      qtdEntradas: 0,
      origens: new Set<string>(),
      ultimaData: null,
    };
    prev.qtdEntradas += 1;
    prev.origens.add(origem);
    if (data && (!prev.ultimaData || String(data) > String(prev.ultimaData))) prev.ultimaData = data;
    mapa.set(key, prev);
  };

  for (const row of caminhao.dados) add(row.fazenda, "caminhao", row.data);
  for (const row of maquina.dados) add(row.fazenda, "maquina", row.dataColheita);

  const mapeamentos = await listarFazendaUsina({ limit: ORDS_MAX_ROWS });
  const porDescricao = new Map(
    mapeamentos.dados.filter((r) => r.descricaoUsina).map((r) => [r.descricaoUsina!, r]),
  );
  const porPrefixo = new Map<string, FazendaUsinaRow>();
  for (const r of mapeamentos.dados) {
    const p = codigoPrefixo(r.descricaoUsina);
    if (p && !porPrefixo.has(p)) porPrefixo.set(p, r);
  }

  const dados = [...mapa.values()]
    .map((f) => {
      const exato = porDescricao.get(f.fazenda) || null;
      const porCod = f.codigoPrefixo ? porPrefixo.get(f.codigoPrefixo) || null : null;
      const vinculo = exato || porCod;
      return {
        fazenda: f.fazenda,
        codigoPrefixo: f.codigoPrefixo,
        qtdEntradas: f.qtdEntradas,
        origens: [...f.origens],
        ultimaData: f.ultimaData,
        descricaoUsina: vinculo?.descricaoUsina ?? null,
        codSistema: vinculo?.codSistema ?? null,
        raio: vinculo?.raio ?? null,
        selfHref: vinculo?.selfHref ?? null,
        match: exato ? "exato" : porCod ? "prefixo" : null,
      };
    })
    .sort((a, b) => a.fazenda.localeCompare(b.fazenda, "pt-BR"));

  const busca = filtros.busca?.trim().toLowerCase() || null;
  const filtrados = busca
    ? dados.filter((r) => [r.fazenda, r.codSistema, r.descricaoUsina, r.codigoPrefixo].join(" ").toLowerCase().includes(busca))
    : dados;

  return {
    filtros: { dataInicio: filtros.dataInicio || null, dataFim: filtros.dataFim || null, busca: filtros.busca || null },
    resumo: {
      totalFazendas: filtrados.length,
      comVinculo: filtrados.filter((r) => r.codSistema != null).length,
      semVinculo: filtrados.filter((r) => r.codSistema == null).length,
    },
    dados: filtrados,
  };
}

export async function salvarFazendaUsina(params: {
  descricaoUsina?: string | null;
  fazenda?: string | null;
  codSistema?: number | string | null;
  raio?: number | string | null;
  limpar?: boolean;
}) {
  const descricaoUsina =
    params.descricaoUsina?.trim() ||
    params.fazenda?.trim() ||
    null;
  if (!descricaoUsina) {
    const err = new Error("Informe a descrição da fazenda (descricaousina).");
    (err as Error & { status?: number }).status = 400;
    throw err;
  }

  const limpar = params.limpar === true;
  const raio = params.raio === "" || params.raio == null ? null : toNumber(String(params.raio).trim().replace(",", "."));
  if (params.raio != null && params.raio !== "" && (raio == null || raio < 0)) {
    throw Object.assign(new Error("Informe um raio médio válido, maior ou igual a zero."), { status: 400 });
  }
  const lista = await listarFazendaUsina({ limit: ORDS_MAX_ROWS });
  const existente =
    lista.dados.find(
      (r) => r.descricaoUsina && r.descricaoUsina.toLowerCase() === descricaoUsina.toLowerCase(),
    ) || null;

  const codSistema = limpar ? null : params.codSistema == null || String(params.codSistema).trim() === ""
    ? existente?.codSistema ?? null : toNumber(params.codSistema);
  if (!limpar && (codSistema == null || !Number.isInteger(codSistema) || codSistema < 0)) {
    throw Object.assign(new Error("Informe um código do sistema válido para cadastrar a fazenda."), { status: 400 });
  }

  const body = {
    descricaousina: descricaoUsina,
    cod_sistema: limpar ? null : codSistema,
    raio: raio ?? existente?.raio ?? null,
  };

  const hrefExistente = existente?.selfHref
    ?? (existente ? await buscarHrefRemoto(descricaoUsina, existente.codSistema, existente.raio) : null);
  const acao = hrefExistente ? "atualizar" : "criar";
  const resultado = hrefExistente
    ? await putOrdsItem(hrefExistente, body)
    : await postOrdsItem(baseUrl(), body);
  const resultRow = resultado && typeof resultado === "object" ? mapItem(resultado as Record<string, unknown>) : null;
  invalidateOrdsPageCache(baseUrl());
  const href = resultRow?.selfHref ?? hrefExistente
    ?? await buscarHrefRemoto(descricaoUsina, limpar ? null : codSistema, body.raio);
  const chaveAnterior = existente?.selfHref ? existente.selfHref
    : (db.prepare("SELECT chave FROM fazenda_usina_local WHERE LOWER(descricao_usina) = LOWER(?) AND cod_sistema IS ? AND raio IS ? LIMIT 1")
      .get(descricaoUsina, existente?.codSistema ?? null, existente?.raio ?? null) as { chave: string } | undefined)?.chave;
  db.transaction(() => {
    if (chaveAnterior && href && chaveAnterior !== href) db.prepare("DELETE FROM fazenda_usina_local WHERE chave = ?").run(chaveAnterior);
    salvarLocal({ descricaoUsina, codSistema: limpar ? null : codSistema, raio: body.raio, selfHref: href }, href ?? chaveAnterior ?? `local:${randomUUID()}`, "local");
  })();

  return {
    filtros: { descricaoUsina, codSistema, raio, limpar },
    resumo: { acao, descricaoUsina, codSistema: limpar ? null : codSistema, raio: body.raio },
    dados: resultado,
  };
}
