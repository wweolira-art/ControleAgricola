export type ContractForAlert = {
  id: number;
  gef: string;
  contratoJatoba: string;
  empresa: string;
  codigoUnico: string;
  nascimentoEmail: string;
  cpfCnpj: string;
  fazendaLocal: string;
  prioridade: "alta" | "media" | "normal";
};

export type ContractAlertGroup = { contratos: ContractForAlert[] };

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function formatContractGroup(group: ContractAlertGroup) {
  const first = group.contratos[0];
  const campos = [
    ["GEF", "gef"], ["Nascimento/E-mail", "nascimentoEmail"], ["Empresa", "empresa"],
    ["Fazenda/Local", "fazendaLocal"], ["Prioridade", "prioridade"],
  ] as const;
  const shared = new Set(campos.filter(([, key]) => key !== "fazendaLocal" && key !== "prioridade" && group.contratos.every((contract) => contract[key].trim() === first[key].trim())).map(([, key]) => key));
  const gefComum = shared.has("gef") ? first.gef.trim() : "";
  const table = [`<b>GEF:</b>${gefComum ? ` ${escapeHtml(gefComum)}` : ""}`, `<b>CPF/CNPJ:</b> ${escapeHtml(first.cpfCnpj.trim() || "Não informado")}`];
  for (const [label, key] of campos) {
    if (key !== "gef" && shared.has(key) && first[key].trim()) table.push(`<b>${label}:</b> ${escapeHtml(first[key])}`);
  }
  table.push("\n<b>Contratos:</b>");
  for (const contract of group.contratos) {
    table.push(`• Jatobá: ${escapeHtml(contract.contratoJatoba || "Não informado")} | Equatorial: ${escapeHtml(contract.codigoUnico || "Não informado")}`);
    for (const [label, key] of campos) {
      if (!shared.has(key)) table.push(`  ${label}: ${escapeHtml(contract[key].trim() || "Não informado")}`);
    }
  }
  return table.join("\n");
}

/** Agrupa por CPF/CNPJ, mantendo separados os contratos sem identificação. */
export function groupContractAlerts(contracts: ContractForAlert[], maxGroupLength = 3000): ContractAlertGroup[] {
  const grouped = new Map<string, ContractForAlert[]>();
  for (const contract of contracts) {
    const cpfCnpj = contract.cpfCnpj.replace(/\D/g, "");
    const key = cpfCnpj ? `documento:${cpfCnpj}` : `contrato:${contract.id}`;
    const list = grouped.get(key) ?? [];
    list.push(contract);
    grouped.set(key, list);
  }
  const result: ContractAlertGroup[] = [];
  for (const contracts of grouped.values()) {
    let current: ContractForAlert[] = [];
    for (const contract of contracts) {
      if (current.length && formatContractGroup({ contratos: [...current, contract] }).length > maxGroupLength) {
        result.push({ contratos: current });
        current = [];
      }
      current.push(contract);
    }
    if (current.length) result.push({ contratos: current });
  }
  return result;
}
