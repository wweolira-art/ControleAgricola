import { db } from "./db.js";
import { refreshContractEmissions } from "./contracts.js";
import { contractToday, contractScheduledDate as scheduledDate, contractNeedsAlert } from "../src/lib/contract-alert-status.js";
import { splitContractAlertBatches } from "./contract-alert-batches.js";
import { groupContractAlerts, formatContractGroup, type ContractForAlert } from "./contract-alert-grouping.js";

const ALERT_INTERVAL_MS = 20 * 60 * 1000;

function telegramSettings() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const rawChatIds = process.env.TELEGRAM_CHAT_IDS ?? process.env.TELEGRAM_CHAT_ID ?? "";
  const chatIds = [...new Set(rawChatIds.split(/[,;\s]+/).map((value) => value.trim()).filter(Boolean))];
  return token && chatIds.length ? { token, chatIds } : null;
}

export async function sendDueContractVerificationAlerts() {
  await refreshContractEmissions();
  const telegram = telegramSettings();
  if (!telegram) return { sent: 0, configured: false };

  const today = contractToday();
  const [year, month, day] = today.split("-");
  const all = db.prepare(`SELECT id, gef, contrato_jatoba, empresa, codigo_unico, cpf_cnpj, nascimento_email, fazenda_local, prioridade, emissao
                            FROM contract_controls`).all() as Array<Record<string, unknown>>;
  const lastSentForContract = db.prepare("SELECT sent_at FROM contract_verification_alerts WHERE contract_id = ? AND competencia = ?");
  const due: ContractForAlert[] = all
    .filter((row) => {
      const date = scheduledDate(row.emissao);
      // O aviso começa no próprio dia da data de emissão configurada.
      if (date == null || !contractNeedsAlert(row.emissao, today)) return false;
      const lastAlert = lastSentForContract.get(Number(row.id), date) as { sent_at?: string } | undefined;
      const elapsed = Date.now() - Date.parse(lastAlert?.sent_at ?? "");
      return !Number.isFinite(elapsed) || elapsed >= ALERT_INTERVAL_MS;
    })
    .map((row) => ({
      id: Number(row.id),
      gef: String(row.gef ?? ""),
      contratoJatoba: String(row.contrato_jatoba ?? ""),
      empresa: String(row.empresa ?? ""),
      codigoUnico: String(row.codigo_unico ?? ""),
      cpfCnpj: String(row.cpf_cnpj ?? ""),
      nascimentoEmail: String(row.nascimento_email ?? ""),
      fazendaLocal: String(row.fazenda_local ?? ""),
      prioridade: row.prioridade === "alta" || row.prioridade === "media" ? row.prioridade : "normal",
    }));

  if (!due.length) return { sent: 0, configured: true };

  const header = [
    `⚠️ <b>Contas Equatorial para verificar — ${day}/${month}/${year}</b>`,
    "Contas com emissão prevista para hoje ou já vencida:",
  ].join("\n");
  const save = db.prepare(`INSERT INTO contract_verification_alerts (contract_id, competencia, sent_at) VALUES (?, ?, ?)
                           ON CONFLICT(contract_id, competencia) DO UPDATE SET sent_at = excluded.sent_at`);
  for (const batch of splitContractAlertBatches(groupContractAlerts(due), header, formatContractGroup)) {
    for (const chatId of telegram.chatIds) {
      const response = await fetch(`https://api.telegram.org/bot${telegram.token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: batch.text, parse_mode: "HTML", disable_web_page_preview: true }),
      });
      if (!response.ok) throw new Error(`Telegram retornou ${response.status}: ${await response.text()}`);
    }
    const sentAt = new Date().toISOString();
    db.transaction(() => batch.items.flatMap((group) => group.contratos).forEach((contract) => {
      const date = scheduledDate(all.find((row) => Number(row.id) === contract.id)?.emissao);
      if (date) save.run(contract.id, date, sentAt);
    }))();
  }
  return { sent: due.length, configured: true };
}

export function startContractVerificationAlertSchedule() {
  const check = () => void sendDueContractVerificationAlerts().catch((error) => {
    console.error("Não foi possível enviar os avisos de contas Equatorial:", error instanceof Error ? error.message : error);
  });
  check();
  setInterval(check, ALERT_INTERVAL_MS).unref();
}
