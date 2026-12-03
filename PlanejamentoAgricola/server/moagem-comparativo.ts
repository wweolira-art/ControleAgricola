import { db } from "./db.js";
import { premissasKpis } from "./calc.js";
import { oracleNumber, withOracle } from "./oracle.js";
import { storedPremissaMonths } from "./premissas-dist.js";
import { currentSafraId, resolveSafraId, safraStartYear } from "./safras.js";
import { moagemFromPremissa, storedSafraKpi } from "./safra-kpis.js";

export async function moagemComparativo(safraId?: number | null) {
  const id = resolveSafraId(safraId);
  const safra = db.prepare("SELECT code FROM safras WHERE id = ?").get(id) as { code: string } | undefined;
  if (!safra) throw new Error("Safra não encontrada.");
  const ano = safraStartYear(safra.code);
  const current = id === currentSafraId() ? premissasKpis() : null;
  const meses = (key: string) => current?.subprocesses.find((item) => item.key === key)?.months ?? storedPremissaMonths(id, key);
  const mecanizada = meses("tons"), manual = meses("tonsManual");
  const planejada = Array.from({ length: 12 }, (_, i) => (mecanizada[i] ?? 0) + (manual[i] ?? 0));
  const totalMensal = planejada.reduce((sum, value) => sum + value, 0);
  const planejadaTotal = totalMensal > 0 ? totalMensal : (storedSafraKpi(id)?.moagem || moagemFromPremissa(id) || 0);
  let realizada: number[] | null = null;
  try {
    const rows = await withOracle(async (conn) => {
      const result = await conn.execute(`SELECT TO_NUMBER(TO_CHAR(datamovimentoitens, 'YYYYMM')) AS anomes, SUM(pesoliquido) AS toneladas
        FROM agricola.itensentradacana
        WHERE pesoliquido > 0 AND datamovimentoitens >= :inicio AND datamovimentoitens < :fim
        GROUP BY TO_NUMBER(TO_CHAR(datamovimentoitens, 'YYYYMM'))`,
      { inicio: new Date(ano, 8, 1), fim: new Date(ano + 1, 8, 1) });
      return (result.rows ?? []) as Record<string, unknown>[];
    });
    realizada = Array<number>(12).fill(0);
    for (const row of rows) {
      const anomes = oracleNumber(row, "anomes") ?? 0, mes = anomes % 100;
      const index = (Math.floor(anomes / 100) - ano) * 12 + mes - 9;
      if (mes >= 1 && mes <= 12 && index >= 0 && index < 12) realizada[index] += oracleNumber(row, "toneladas") ?? 0;
    }
  } catch {
    // O valor indisponível não deve ser confundido com moagem igual a zero.
  }
  return { safraId: id, planejadaMeses: totalMensal > 0 ? planejada : null, planejadaTotal, realizadaMeses: realizada };
}
