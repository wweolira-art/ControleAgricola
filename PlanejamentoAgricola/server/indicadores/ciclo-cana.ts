import {withOracle} from "../oracle.js";
import {resolveOracleCodSafra} from "../colheita/oracle-safra.js";

export async function ciclosCana(safra:string) {
  return withOracle(async conn=>{
    const codigo=await resolveOracleCodSafra(conn,safra);
    if (codigo==null) throw new Error("Safra Oracle não identificada.");
    const r=await conn.execute(
      `WITH zonas AS (
        SELECT cod_fazenda,cod_talhao,zona,
          CASE WHEN COUNT(DISTINCT TRUNC(dataplantio))=1 THEN MIN(TRUNC(dataplantio)) END plantio,
          CASE WHEN COUNT(DISTINCT TRUNC(data_corte_safra_anterior))=1 THEN MIN(TRUNC(data_corte_safra_anterior)) END corte,
          MAX(CASE WHEN NVL(areaproducao,0)+NVL(areamuda,0)+NVL(area_reforma,0)>0
            THEN NVL(areaproducao,0)+NVL(areamuda,0)+NVL(area_reforma,0)
            ELSE NULLIF(areaplantada,0) END) area
        FROM agricola.talhao WHERE cod_safra=:safra
        GROUP BY cod_fazenda,cod_talhao,zona
      ) SELECT cod_fazenda fazenda,cod_talhao talhao,
        CASE WHEN COUNT(plantio)=COUNT(*) AND COUNT(DISTINCT plantio)=1
          THEN TO_CHAR(MIN(plantio),'YYYY-MM-DD') END plantio,
        CASE WHEN COUNT(corte)=COUNT(*) AND COUNT(DISTINCT corte)=1
          THEN TO_CHAR(MIN(corte),'YYYY-MM-DD') END ultimo_corte,
        CASE WHEN COUNT(area)=COUNT(*) AND MIN(area)>0 THEN SUM(area) END area
      FROM zonas GROUP BY cod_fazenda,cod_talhao`,{safra:codigo});
    return r.rows ?? [];
  });
}
