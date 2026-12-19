import { withOracle } from "../oracle.js";
import { resolveOracleCodSafra } from "../colheita/oracle-safra.js";

export async function idadesPorTalhao(safra: string) {
  return withOracle(async (conn) => {
    const codSafra = await resolveOracleCodSafra(conn, safra);
    if (codSafra == null) throw new Error("Safra Oracle não identificada.");
    // A biometria não distingue zonas. Só atribuir um estágio quando o cadastro for inequívoco.
    const result = await conn.execute(
      `SELECT t.cod_fazenda "fazenda", t.cod_talhao "talhao", MIN(TRIM(i.descricao)) "folha"
         FROM agricola.talhao t
         LEFT JOIN agricola.idade_cana i ON TRIM(i.cod_idade_cana)=TRIM(t.numerocorte)
           AND i.cod_cultura=1 AND i.cod_idade_cana <> '999'
        WHERE t.cod_safra=:safra
        GROUP BY t.cod_fazenda, t.cod_talhao
       HAVING COUNT(TRIM(i.descricao))=COUNT(*) AND COUNT(DISTINCT i.cod_idade_cana)=1`,
      { safra: codSafra },
    );
    return result.rows ?? [];
  });
}

export async function consultarIdadeMediaCana(safra: string) {
  return withOracle(async (conn) => {
    const codSafra = await resolveOracleCodSafra(conn, safra);
    if (codSafra == null) throw new Error("Safra Oracle não identificada.");
    const result = await conn.execute(
      `SELECT SUM(t.areaproducao) area,
        SUM(t.areaproducao * CASE WHEN i.corte BETWEEN 0 AND 30 THEN i.corte ELSE 0 END)
          / NULLIF(SUM(t.areaproducao), 0) idade,
        SUM(CASE WHEN i.corte IS NULL OR i.corte NOT BETWEEN 0 AND 30
          THEN t.areaproducao ELSE 0 END) area_sem_idade
       FROM agricola.talhao t
       LEFT JOIN agricola.idade_cana i
         ON TRIM(i.cod_idade_cana) = TRIM(t.numerocorte) AND i.cod_cultura = 1
       WHERE t.cod_safra = :safra AND t.areaproducao > 0`,
      { safra: codSafra },
    );
    const row = result.rows?.[0] as { AREA: number | null; IDADE: number | null; AREA_SEM_IDADE: number | null } | undefined;
    return { idade: row?.IDADE ?? null, area: row?.AREA ?? 0, areaSemIdade: row?.AREA_SEM_IDADE ?? 0 };
  });
}
