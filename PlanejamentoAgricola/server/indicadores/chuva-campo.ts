import {withOracle} from "../oracle.js";
import {agruparChuvaCampos, type HistoricoCampo, type LeituraPonto} from "../../src/lib/chuvaCampo.js";

export async function chuvaPorCampo(inicio:string,fim:string) {
  return withOracle(async conn=>{
    // Mesmo vínculo histórico utilizado pelo filtro de Campo da Análise Biométrica.
    const campos=await conn.execute<HistoricoCampo>(
      `SELECT hf.cod_fazenda FAZENDA, TRIM(ra.descricao) CAMPO,
        TO_CHAR(TRUNC(hf.data_inicio),'YYYY-MM-DD') INICIO,
        TO_CHAR(TRUNC(hf.data_fim),'YYYY-MM-DD') FIM
       FROM agricola.historico_fazenda hf
       JOIN agricola.regiao_agricola ra ON ra.cod_regiaoagricola=hf.cod_regiaoagricola
       WHERE hf.data_inicio<TO_DATE(:fim,'YYYY-MM-DD')+1
         AND (hf.data_fim IS NULL OR hf.data_fim>=TO_DATE(:inicio,'YYYY-MM-DD'))
       ORDER BY hf.data_inicio`, {inicio,fim});
    const result=await conn.execute<LeituraPonto>(
      `SELECT cod_fazenda FAZENDA, cod_grupoempresa||':'||cod_empresa||':'||cod_filial||':'||cod_pontocoleta PONTO,
        TO_CHAR(dia,'YYYY-MM-DD') DIA, SUM(precipitacao) MM FROM (
        SELECT DISTINCT l.cod_fazenda,m.cod_grupoempresa,m.cod_empresa,m.cod_filial,m.cod_pontocoleta,
          m.data_coleta,TRUNC(m.data_coleta) dia,m.precipitacao
        FROM agricola.lancamento_meteorologico m JOIN agricola.localizacao_ponto_coleta l
          ON l.cod_grupoempresa=m.cod_grupoempresa AND l.cod_empresa=m.cod_empresa
          AND l.cod_filial=m.cod_filial AND l.cod_pontocoleta=m.cod_pontocoleta
          AND (l.data_inicio IS NULL OR m.data_coleta>=TRUNC(l.data_inicio))
          AND (l.data_termino IS NULL OR m.data_coleta<TRUNC(l.data_termino)+1)
        WHERE m.data_coleta>=TO_DATE(:inicio,'YYYY-MM-DD') AND m.data_coleta<TO_DATE(:fim,'YYYY-MM-DD')+1
          AND m.precipitacao>=0
        ) GROUP BY cod_fazenda,cod_grupoempresa,cod_empresa,cod_filial,cod_pontocoleta,dia`,
      {inicio,fim});
    const historico=campos.rows ?? [];
    return {historico, dias:agruparChuvaCampos(result.rows ?? [],historico)};
  });
}
