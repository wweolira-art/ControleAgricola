import assert from "node:assert/strict";
import { test } from "node:test";
import { groupContractAlerts, formatContractGroup, type ContractForAlert } from "./contract-alert-grouping.js";
import { splitContractAlertBatches } from "./contract-alert-batches.js";

const contrato = (id: number, changes: Partial<ContractForAlert> = {}): ContractForAlert => ({
  id, gef: "1234", contratoJatoba: `J${id}`, codigoUnico: `E${id}`, empresa: "Empresa & Cia",
  cpfCnpj: "123", nascimentoEmail: "email@exemplo.com", fazendaLocal: "Fazenda A", prioridade: "normal", ...changes,
});

test("agrupa dados comuns sem perder a associação entre os contratos", () => {
  const groups = groupContractAlerts([contrato(1), contrato(2), contrato(3, { fazendaLocal: "Fazenda B" })]);
  assert.deepEqual(groups.map((group) => group.contratos.map((item) => item.id)), [[1, 2, 3]]);
  const text = formatContractGroup(groups[0]);
  assert.match(text, /^<b>GEF:<\/b> 1234\n<b>CPF\/CNPJ:<\/b>/);
  assert.equal((text.match(/Empresa &amp; Cia/g) ?? []).length, 1);
  assert.match(text, /J1[\s\S]*E1[\s\S]*J2[\s\S]*E2/);
  assert.match(text, /J3[\s\S]*Fazenda B/);
});

test("exibe o GEF de cada contrato quando os valores são diferentes", () => {
  const text = formatContractGroup(groupContractAlerts([contrato(1, { gef: "111" }), contrato(2, { gef: "222" })])[0]);
  assert.match(text, /J1[^\n]*\n\s+GEF: 111/);
  assert.match(text, /J2[^\n]*\n\s+GEF: 222/);
});

test("mostra fazenda e prioridade junto de cada contrato mesmo quando iguais", () => {
  const text = formatContractGroup(groupContractAlerts([contrato(430), contrato(431)])[0]);
  assert.match(text, /<b>Contratos:<\/b>\n• Jatobá: J430 \| Equatorial: E430\n  Fazenda\/Local: Fazenda A\n  Prioridade: normal\n• Jatobá: J431 \| Equatorial: E431\n  Fazenda\/Local: Fazenda A\n  Prioridade: normal/);
  assert.equal((text.match(/<b>Empresa:<\/b>/g) ?? []).length, 1);
});

test("agrupa CPF formatado ou sem pontuação e preserva valores diferentes", () => {
  const groups = groupContractAlerts([
    contrato(1, { cpfCnpj: "002.873.504-87", nascimentoEmail: "14/12/1938", empresa: "A" }),
    contrato(2, { cpfCnpj: "00287350487", nascimentoEmail: "14/12/1938", empresa: "B" }),
    contrato(3, { cpfCnpj: "" }), contrato(4, { cpfCnpj: "" }),
  ]);
  assert.deepEqual(groups.map((group) => group.contratos.map((item) => item.id)), [[1, 2], [3], [4]]);
  const text = formatContractGroup(groups[0]);
  assert.equal((text.match(/14\/12\/1938/g) ?? []).length, 1);
  assert.match(text, /J1[^\n]*\n\s+Empresa: A/);
  assert.match(text, /J2[^\n]*\n\s+Empresa: B/);
});

test("divide grupos longos sem perder os contratos nem exceder o limite", () => {
  const input = Array.from({ length: 150 }, (_, index) => contrato(index));
  const groups = groupContractAlerts(input);
  const batches = splitContractAlertBatches(groups, "Cabeçalho", formatContractGroup);
  assert.deepEqual(batches.flatMap((batch) => batch.items.flatMap((group) => group.contratos.map((item) => item.id))), input.map((item) => item.id));
  assert.ok(batches.every((batch) => batch.text.length <= 3500));
});
