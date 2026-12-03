import { db } from "./db.js";
import { premissasKpis } from "./calc.js";
import { storedPremissaMonths } from "./premissas-dist.js";
import { currentSafraId, resolveSafraId } from "./safras.js";
import { moagemFromPremissa, storedSafraKpi } from "./safra-kpis.js";

export async function moagemComparativo(safraId?: number | null) {
  const id = resolveSafraId(safraId);
  const safra = db.prepare("SELECT code FROM safras WHERE id = ?").get(id) as { code: string } | undefined;
  if (!safra) throw new Error("Safra não encontrada.");
  const current = id === currentSafraId() ? premissasKpis() : null;
  const meses = (key: string) => current?.subprocesses.find((item) => item.key === key)?.months ?? storedPremissaMonths(id, key);
  const mecanizada = meses("tons"), manual = meses("tonsManual");
  const planejada = Array.from({ length: 12 }, (_, i) => (mecanizada[i] ?? 0) + (manual[i] ?? 0));
  const totalMensal = planejada.reduce((sum, value) => sum + value, 0);
  const planejadaTotal = totalMensal > 0 ? totalMensal : (storedSafraKpi(id)?.moagem || moagemFromPremissa(id) || 0);
  return { safraId: id, planejadaMeses: totalMensal > 0 ? planejada : null, planejadaTotal };
}
