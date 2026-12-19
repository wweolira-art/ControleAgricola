import { withOracle } from "../oracle.js";
import { carregarCompactacaoSolo } from "./compactacao-solo.js";
import { ultimaCompactacao } from "../../src/lib/compactacaoSolo.js";

const periodo = (col: string) => `${col} >= TO_DATE(:inicio,'YYYY-MM-DD') AND ${col} < TO_DATE(:fim,'YYYY-MM-DD')+1`;
export const consultasBiometria = {
  irrigacao: `SELECT cod_fazenda fazenda,cod_talhao talhao,
    SUM(NVL(area,0)) area, SUM(NVL(area,0)*NVL(mt_cubicos,0)) volume
    FROM agricola.vw_apontamentoirrigacao WHERE ${periodo("data")} AND cod_equipamento IS NOT NULL
    GROUP BY cod_fazenda,cod_talhao`,
  chuva: `SELECT fazenda,TO_CHAR(dia,'YYYY-MM-DD') dia,AVG(mm) mm FROM (
    SELECT l.cod_fazenda fazenda,TRUNC(m.data_coleta) dia,m.cod_grupoempresa,m.cod_empresa,
      m.cod_filial,m.cod_pontocoleta,SUM(m.precipitacao) mm
    FROM agricola.lancamento_meteorologico m JOIN agricola.localizacao_ponto_coleta l
      ON l.cod_grupoempresa=m.cod_grupoempresa AND l.cod_empresa=m.cod_empresa
      AND l.cod_filial=m.cod_filial AND l.cod_pontocoleta=m.cod_pontocoleta
      AND (l.data_inicio IS NULL OR m.data_coleta>=TRUNC(l.data_inicio))
      AND (l.data_termino IS NULL OR m.data_coleta<TRUNC(l.data_termino)+1)
    WHERE ${periodo("m.data_coleta")} AND m.precipitacao>=0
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

export async function operacoesBiometria(fonte: string, inicio: string, fim: string) {
  if (![inicio,fim].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d))) || inicio>fim)
    throw Object.assign(new Error("Período inválido."), {status:400});
  if (fonte === "solo") {
    const { pontos, geojson } = await carregarCompactacaoSolo({dataFim:fim});
    return ultimaCompactacao(pontos,geojson,fim);
  }
  if (!Object.hasOwn(consultasBiometria,fonte)) throw Object.assign(new Error("Fonte inválida."),{status:400});
  return withOracle(async conn => (await conn.execute(consultasBiometria[fonte as keyof typeof consultasBiometria],{inicio,fim})).rows ?? []);
}
