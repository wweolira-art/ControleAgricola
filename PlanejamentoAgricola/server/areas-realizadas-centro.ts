import { db } from "./db.js";
import { oracleNumber, withOracle } from "./oracle.js";
import { resolveSafraId, safraStartYear } from "./safras.js";
import { CENTROS_AREAS_AUTOMATICAS as CENTROS, seriesAreasRealizadas, type CentroAreaAutomatica as Centro } from "./areas-realizadas-serie.js";

export async function consultarAreasRealizadasCentro(safraId?: number | null) {
  const id = resolveSafraId(safraId);
  const safra = db.prepare("SELECT code FROM safras WHERE id = ?").get(id) as { code: string } | undefined;
  if (!safra) throw new Error("Safra não encontrada.");
  const ano = safraStartYear(safra.code);
  const fromDate = `${ano}-09-01`, toDate = `${ano + 1}-09-01`;
  const rows = await withOracle(async (conn) => {
    const binds = { fromDate, toDate };
    const maquinas = await conn.execute(`SELECT TO_NUMBER(TO_CHAR(i.dt_apontamento, 'YYYYMM')) AS anomes, SUM(NVL(i.area, 0)) AS valor
      FROM automotivo.itens_apontamento i
      WHERE i.cod_operacaoagricola = 41 AND i.dt_apontamento >= TO_DATE(:fromDate, 'YYYY-MM-DD') AND i.dt_apontamento < TO_DATE(:toDate, 'YYYY-MM-DD')
      GROUP BY TO_NUMBER(TO_CHAR(i.dt_apontamento, 'YYYYMM'))`, binds);
    const terceiros = await conn.execute(`SELECT i.cod_operacaoagricola AS operacao, TO_NUMBER(TO_CHAR(a.dt_apontamento, 'YYYYMM')) AS anomes, SUM(NVL(i.quantidade, 0)) AS valor
      FROM automotivo.itens_apontamentoterceiro i JOIN automotivo.apontamentoterceiro a
        ON a.ano_apontamento = i.ano_apontamento AND a.numero_apontamento = i.numero_apontamento
        AND a.cod_grupoempresa = i.cod_grupoempresa AND a.cod_empresa = i.cod_empresa AND a.cod_filial = i.cod_filial
      WHERE i.cod_operacaoagricola IN (373, 329) AND a.dt_apontamento >= TO_DATE(:fromDate, 'YYYY-MM-DD') AND a.dt_apontamento < TO_DATE(:toDate, 'YYYY-MM-DD')
      GROUP BY i.cod_operacaoagricola, TO_NUMBER(TO_CHAR(a.dt_apontamento, 'YYYYMM'))`, binds);
    const soca = await conn.execute(`SELECT t.anomes, SUM(NVL(t.area, 0)) AS valor FROM (
      SELECT TO_NUMBER(a.ano_apontamento || TO_CHAR(MAX(b.data_apontamento), 'MM')) AS anomes,
             a.tipo_operacao || a.cod_operacao AS operacao, a.area
        FROM agricola.apontamentoitem a
        LEFT JOIN agricola.apontamento b ON a.ano_apontamento = b.ano_apontamento AND a.nr_apontamento = b.nr_apontamento
        LEFT JOIN agricola.apontamentomaterial c ON a.ano_apontamento = c.ano_apontamento AND a.nr_apontamento = c.nr_apontamento AND a.item_apontamento = c.item_apontamento
       WHERE a.ano_apontamento BETWEEN :anoInicial AND :anoFinal
       GROUP BY a.ano_apontamento, a.cod_funcionario, a.cod_objetocusto, a.cod_fazenda, a.cod_talhao, a.cod_operacao, a.tipo_operacao, a.area
    ) t WHERE t.operacao IN ('M13','M56','M80','M342') AND t.anomes BETWEEN :anomesInicio AND :anomesFim GROUP BY t.anomes`,
    { anoInicial: ano, anoFinal: ano + 1, anomesInicio: ano * 100 + 9, anomesFim: (ano + 1) * 100 + 8 });
    const convert = (result: unknown[] | undefined, centro: Centro) => (result ?? []).map((raw) => ({ centro, anomes: oracleNumber(raw as Record<string, unknown>, "anomes") ?? 0, valor: oracleNumber(raw as Record<string, unknown>, "valor") ?? 0 }));
    return [...convert(maquinas.rows, "P.SOLO"), ...convert(soca.rows, "T.C.S."),
      ...(terceiros.rows ?? []).map((raw) => { const row = raw as Record<string, unknown>; return { centro: (oracleNumber(row, "operacao") === 373 ? "PLANTIO" : "CORTE SEMENTE") as Centro, anomes: oracleNumber(row, "anomes") ?? 0, valor: oracleNumber(row, "valor") ?? 0 }; })];
  });
  const series = seriesAreasRealizadas(rows, ano);
  const centros = db.prepare("SELECT id, name FROM sheets WHERE kind = 'cost_center'").all() as { id: number; name: string }[];
  return { safraId: id, areas: centros.filter((item) => CENTROS.includes(item.name as Centro)).map((item) => ({ sheetId: item.id, meses: series[item.name as Centro] })) };
}
