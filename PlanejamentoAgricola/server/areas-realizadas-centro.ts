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
      WHERE i.cod_operacaoagricola IN (373, 708, 329) AND a.dt_apontamento >= TO_DATE(:fromDate, 'YYYY-MM-DD') AND a.dt_apontamento < TO_DATE(:toDate, 'YYYY-MM-DD')
      GROUP BY i.cod_operacaoagricola, TO_NUMBER(TO_CHAR(a.dt_apontamento, 'YYYYMM'))`, binds);
    // EXISTS evita somar novamente a área quando o mesmo item tem vários materiais.
    const soca = await conn.execute(`SELECT TO_NUMBER(TO_CHAR(b.data_apontamento, 'YYYYMM')) AS anomes, SUM(NVL(a.area, 0)) AS valor
      FROM agricola.apontamentoitem a
      JOIN agricola.apontamento b ON b.cod_grupoempresa = a.cod_grupoempresa AND b.cod_empresa = a.cod_empresa
        AND b.cod_filial = a.cod_filial AND b.ano_apontamento = a.ano_apontamento AND b.nr_apontamento = a.nr_apontamento
      WHERE a.cod_grupoempresa = :codGrupo AND a.cod_empresa = :codEmpresa AND a.cod_filial = :codFilial
        AND b.data_apontamento >= TO_DATE(:fromDate, 'YYYY-MM-DD') AND b.data_apontamento < TO_DATE(:toDate, 'YYYY-MM-DD')
        AND a.tipo_operacao || a.cod_operacao IN ('M13','M56','M80','M342')
        AND EXISTS (SELECT 1 FROM agricola.apontamentomaterial c
          WHERE c.cod_grupoempresa = a.cod_grupoempresa AND c.cod_empresa = a.cod_empresa AND c.cod_filial = a.cod_filial
            AND c.ano_apontamento = a.ano_apontamento AND c.nr_apontamento = a.nr_apontamento AND c.item_apontamento = a.item_apontamento)
      GROUP BY TO_NUMBER(TO_CHAR(b.data_apontamento, 'YYYYMM'))`,
    { ...binds, codGrupo: Number(process.env.COD_GRUPOEMPRESA || 1), codEmpresa: Number(process.env.COD_EMPRESA || 1), codFilial: Number(process.env.COD_FILIAL || 1) });
    const convert = (result: unknown[] | undefined, centro: Centro) => (result ?? []).map((raw) => ({ centro, anomes: oracleNumber(raw as Record<string, unknown>, "anomes") ?? 0, valor: oracleNumber(raw as Record<string, unknown>, "valor") ?? 0 }));
    return [...convert(maquinas.rows, "P.SOLO"), ...convert(soca.rows, "T.C.S."),
      ...(terceiros.rows ?? []).map((raw) => { const row = raw as Record<string, unknown>; return { centro: (oracleNumber(row, "operacao") === 329 ? "CORTE SEMENTE" : "PLANTIO") as Centro, anomes: oracleNumber(row, "anomes") ?? 0, valor: oracleNumber(row, "valor") ?? 0 }; })];
  });
  const series = seriesAreasRealizadas(rows, ano);
  const centros = db.prepare("SELECT id, name FROM sheets WHERE kind = 'cost_center'").all() as { id: number; name: string }[];
  return { safraId: id, areas: centros.filter((item) => CENTROS.includes(item.name as Centro)).map((item) => ({ sheetId: item.id, meses: series[item.name as Centro] })) };
}
