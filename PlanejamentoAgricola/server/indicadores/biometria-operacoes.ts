import { withOracle } from "../oracle.js";
import { resolveOracleCodSafra } from "../colheita/oracle-safra.js";
import { carregarCompactacaoSolo } from "./compactacao-solo.js";
import { ultimaCompactacao } from "../../src/lib/compactacaoSolo.js";

const periodo = (col: string) => `${col} >= TO_DATE(:inicio,'YYYY-MM-DD') AND ${col} < TO_DATE(:fim,'YYYY-MM-DD')+1`;
const meteorologia = `FROM agricola.lancamento_meteorologico m JOIN agricola.localizacao_ponto_coleta l
      ON l.cod_grupoempresa=m.cod_grupoempresa AND l.cod_empresa=m.cod_empresa
      AND l.cod_filial=m.cod_filial AND l.cod_pontocoleta=m.cod_pontocoleta
      AND (l.data_inicio IS NULL OR m.data_coleta>=TRUNC(l.data_inicio))
      AND (l.data_termino IS NULL OR m.data_coleta<TRUNC(l.data_termino)+1)
    WHERE ${periodo("m.data_coleta")}`;
export const consultasBiometria = {
  "irrigacao-balanco": `SELECT cod_fazenda fazenda,cod_talhao talhao,
    TO_CHAR(TRUNC(data),'YYYY-MM-DD') dia,
    cod_grupoempresa||'|'||cod_empresa||'|'||cod_filial||'|'||chavearea id,
    MAX(area) area, CASE WHEN COUNT(DISTINCT mt_cubicos)=1 THEN MAX(mt_cubicos) END volume,
    COUNT(DISTINCT area) areas_distintas
    FROM agricola.vw_apontamentoirrigacao
    WHERE ${periodo("data")} AND cod_safra=:safra AND cod_fazenda IS NOT NULL
      AND cod_talhao IS NOT NULL AND chavearea IS NOT NULL
      AND NVL(apenas_parada,'N') <> 'S'
    GROUP BY cod_fazenda,cod_talhao,TRUNC(data),cod_grupoempresa,cod_empresa,cod_filial,chavearea`,
  "irrigacao-status": `SELECT DISTINCT cod_fazenda fazenda,cod_talhao talhao
    FROM agricola.vw_apontamentoirrigacao
    WHERE ${periodo("data")} AND cod_equipamento IS NOT NULL
      AND cod_fazenda IS NOT NULL AND cod_talhao IS NOT NULL
      AND NVL(apenas_parada,'N') <> 'S' AND area > 0 AND mt_cubicos > 0`,
  irrigacao: `WITH sequencias AS (
    SELECT cod_grupoempresa,cod_empresa,cod_filial,ano,numero,item,cod_fazenda,cod_talhao,
      chavearea,TRUNC(data) dia,MIN(cod_equipamento) cod_equipamento,MAX(area) area,MAX(mt_cubicos) volume
    FROM agricola.vw_apontamentoirrigacao
    WHERE ${periodo("data")} AND cod_safra=:safra AND cod_equipamento IS NOT NULL
      AND NVL(apenas_parada,'N') <> 'S' AND area > 0 AND mt_cubicos > 0
    GROUP BY cod_grupoempresa,cod_empresa,cod_filial,ano,numero,item,cod_fazenda,cod_talhao,
      chavearea,TRUNC(data)
  ), operacoes AS (
    SELECT cod_fazenda,cod_talhao,ano,numero,item,MIN(dia) dia,MIN(cod_equipamento) equipamento,
      SUM(area) area,SUM(volume) volume
    FROM sequencias GROUP BY cod_grupoempresa,cod_empresa,cod_filial,ano,numero,item,cod_fazenda,cod_talhao
  ), lotes AS (
    SELECT cod_fazenda,cod_talhao,
      SUM(CASE WHEN areaproducao > 0 THEN areaproducao WHEN areaplantada > 0 THEN areaplantada END) hectares
    FROM agricola.talhao
    WHERE cod_safra=:safra GROUP BY cod_fazenda,cod_talhao
  )
  SELECT cod_fazenda fazenda,cod_talhao talhao,hectares,TO_CHAR(dia,'YYYY-MM-DD') dia,
    numero,item,equipamento,area,volume
  FROM lotes FULL OUTER JOIN operacoes USING (cod_fazenda,cod_talhao) ORDER BY dia,numero,item`,
  eto: `SELECT fazenda,TO_CHAR(dia,'YYYY-MM-DD') dia,AVG(eto) eto FROM (
    SELECT l.cod_fazenda fazenda,TRUNC(m.data_coleta) dia,MAX(m.evapotranspiracao_et0) eto
    ${meteorologia} AND m.evapotranspiracao_et0 >= 0
    GROUP BY l.cod_fazenda,TRUNC(m.data_coleta),m.cod_grupoempresa,m.cod_empresa,m.cod_filial,m.cod_pontocoleta
    HAVING COUNT(DISTINCT m.evapotranspiracao_et0)=1
    ) GROUP BY fazenda,dia ORDER BY dia`,
  chuva: `SELECT fazenda,TO_CHAR(dia,'YYYY-MM-DD') dia,AVG(mm) mm FROM (
    SELECT l.cod_fazenda fazenda,TRUNC(m.data_coleta) dia,m.cod_grupoempresa,m.cod_empresa,
      m.cod_filial,m.cod_pontocoleta,SUM(m.precipitacao) mm
    ${meteorologia} AND m.precipitacao>=0
    GROUP BY l.cod_fazenda,TRUNC(m.data_coleta),m.cod_grupoempresa,m.cod_empresa,m.cod_filial,m.cod_pontocoleta
    ) GROUP BY fazenda,dia ORDER BY dia`,
  produtos: `SELECT cod_fazenda fazenda,cod_talhao talhao,TO_CHAR(data,'YYYY-MM-DD') dia,
    chavearea aplicacao,cod_insumo codigo,desc_operacao operacao,desc_insumo produto,cod_unidade unidade,
    COALESCE(NULLIF(areamaterial,0),area) hectares,utilizacao quantidade
    FROM agricola.vw_apontamento WHERE ${periodo("data")} AND tipoinsumo='M'
    AND REGEXP_LIKE(UPPER(desc_operacao),'ADUB|FERTILIZA|CALC.R|GESS|SOQUEIR|FOSFATAGEM')
    AND NOT REGEXP_LIKE(UPPER(desc_operacao),'TRANSPORTE|CARREG|APOIO|AJUDANTE')
    ORDER BY data DESC,cod_fazenda,cod_talhao`,
};

export async function operacoesBiometria(fonte: string, inicio: string, fim: string, safra?: string) {
  if (![inicio,fim].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d))) || inicio>fim)
    throw Object.assign(new Error("Período inválido."), {status:400});
  if (fonte === "solo") {
    const { pontos, geojson } = await carregarCompactacaoSolo({dataFim:fim});
    return ultimaCompactacao(pontos,geojson,fim);
  }
  if (!Object.hasOwn(consultasBiometria,fonte)) throw Object.assign(new Error("Fonte inválida."),{status:400});
  if (fonte === "irrigacao-status") {
    return withOracle(async conn => (await conn.execute(consultasBiometria[fonte], {inicio, fim})).rows ?? []);
  }
  if (fonte === "irrigacao" || fonte === "irrigacao-balanco") {
    return withOracle(async conn => {
      const ano = Number(inicio.slice(0,4)) - (inicio.slice(5) < "09-01" ? 1 : 0);
      const codigo = await resolveOracleCodSafra(conn, safra || ano + "/" + (ano + 1));
      if (codigo == null) throw new Error("Safra de irrigação não encontrada.");
      return (await conn.execute(consultasBiometria[fonte], {inicio, fim, safra:codigo})).rows ?? [];
    });
  }
  return withOracle(async conn => (await conn.execute(consultasBiometria[fonte as keyof typeof consultasBiometria],{inicio,fim})).rows ?? []);
}
