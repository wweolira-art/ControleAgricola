import {withOracle} from "../oracle.js";
import {resolveOracleCodSafra} from "../colheita/oracle-safra.js";

export async function ciclosCana(safra:string) {
  return withOracle(async conn=>{
    const codigo=await resolveOracleCodSafra(conn,safra);
    if (codigo==null) throw new Error("Safra Oracle não identificada.");
    const r=await conn.execute(
      `SELECT cod_fazenda fazenda,cod_talhao talhao,
        TO_CHAR(TRUNC(MIN(dataplantio)),'YYYY-MM-DD') plantio,
        TO_CHAR(TRUNC(MIN(data_corte_safra_anterior)),'YYYY-MM-DD') ultimo_corte
       FROM agricola.talhao WHERE cod_safra=:safra
       GROUP BY cod_fazenda,cod_talhao HAVING COUNT(*)=1`,{safra:codigo});
    return r.rows ?? [];
  });
}
