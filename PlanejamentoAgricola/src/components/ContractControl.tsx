import { Fragment, type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, type ContractInput, type ContractRecord, type ContractPendingPayment, type ContractPendingPaymentReportRow } from "../api";
import { ReadOnlyFieldset, useCanEditItems } from "../lib/editAccess";
import { contractNeedsAlert, contractToday } from "../lib/contract-alert-status";
import { contractPaymentsPrintHtml, pendingPaymentsThroughMonth } from "../lib/contract-payments-print";

const empty = (): ContractInput => ({
  contratoJatoba: "", empresa: "", grupo: "", classificacao: "", gef: "", codigoContratada: "", prioridade: "normal", codigoUnico: "", uc: "", ultimaCompetencia: "",
  emissao: null, fazendaLocal: "", cpfCnpj: "", nascimentoEmail: "",
});

type ContractField = { key: keyof ContractInput | "ultimaEmissao" | "pagamento"; label: string; type?: "month" | "date" | "select" };
const fields: ContractField[] = [
  { key: "contratoJatoba", label: "Contrato Jatobá" },
  { key: "empresa", label: "Empresa" },
  { key: "prioridade", label: "Prioridade", type: "select" },
  { key: "gef", label: "G.E.F." },
  { key: "cpfCnpj", label: "CPF/CNPJ" },
  { key: "nascimentoEmail", label: "Nascimento/E-mail" },
  { key: "codigoUnico", label: "Contrato Equatorial" },
  { key: "uc", label: "UC" },
  { key: "pagamento", label: "Pagamento" },
  { key: "emissao", label: "Próxima emissão (+31 dias)", type: "date" },
  { key: "fazendaLocal", label: "Fazenda/Local" },
  { key: "classificacao", label: "Classificação" },
  { key: "grupo", label: "Grupo" },
  { key: "codigoContratada", label: "Cód. contratada" },
];
const editableFields = fields.filter((field): field is ContractField & { key: keyof ContractInput } => field.key !== "ultimaCompetencia" && field.key !== "ultimaEmissao" && field.key !== "pagamento");

function asInput(row: ContractRecord): ContractInput {
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ultimaEmissao: _ultimaEmissao, pagamento: _pagamento, ...input } = row;
  return input;
}

export function ContractControl() {
  const [rows, setRows] = useState<ContractRecord[]>([]);
  const [paymentScope, setPaymentScope] = useState<"all" | "latest">("all");
  const loadRequest = useRef(0);
  const [pendingContract, setPendingContract] = useState<ContractRecord | null>(null);
  const [pendingPayments, setPendingPayments] = useState<ContractPendingPayment[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const pendingDialog = useRef<HTMLDialogElement>(null);
  const pendingRequest = useRef(0);
  const reportDialog = useRef<HTMLDialogElement>(null);
  const reportRequest = useRef(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportRows, setReportRows] = useState<ContractPendingPaymentReportRow[]>([]);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportIds, setReportIds] = useState<number[]>([]);
  const [reportMonth, setReportMonth] = useState("");
  useEffect(() => { if (reportOpen && !reportDialog.current?.open) reportDialog.current?.showModal(); }, [reportOpen]);
  useEffect(() => {
    if (pendingContract && !pendingDialog.current?.open) pendingDialog.current?.showModal();
  }, [pendingContract]);
  const [today, setToday] = useState(contractToday);
  useEffect(() => {
    const timer = window.setInterval(() => setToday(contractToday()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [search, setSearch] = useState("");
  const [columnFilters, setColumnFilters] = useState<Partial<Record<keyof ContractRecord, string>>>({});
  const [activeFilter, setActiveFilter] = useState<keyof ContractRecord | null>(null);
  const [draft, setDraft] = useState<ContractInput>(empty);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const canEdit = useCanEditItems();
  const importInputRef = useRef<HTMLInputElement>(null);

  const load = async (term = search) => {
    const request = ++loadRequest.current;
    setLoading(true); setError(null);
    try {
      const result = await api.contracts(term, paymentScope);
      if (request === loadRequest.current) setRows(result);
    }
    catch (e) { if (request === loadRequest.current) setError(e instanceof Error ? e.message : "Não foi possível carregar os contratos."); }
    finally { if (request === loadRequest.current) setLoading(false); }
  };
  useEffect(() => { void load(); }, [paymentScope]);

  const visible = useMemo(() => rows.filter((row) => fields.every((field) => {
    const filter = columnFilters[field.key]?.trim().toLocaleLowerCase("pt-BR");
    return !filter || String(row[field.key] ?? "").toLocaleLowerCase("pt-BR").includes(filter);
  })), [columnFilters, rows]);
  const patch = (key: keyof ContractInput, value: string) => setDraft((current) => ({ ...current, [key]: key === "emissao" ? value || null : value }));
  const clear = () => { setCreating(false); setEditingId(null); setDraft(empty()); setMessage(""); };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true); setError(null); setMessage("");
    try {
      const wasEditing = editingId !== null;
      if (editingId) await api.updateContract(editingId, draft);
      else await api.createContract(draft);
      setCreating(false); setEditingId(null); setDraft(empty());
      setMessage(wasEditing ? "Contrato atualizado." : "Contrato cadastrado.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível salvar o contrato."); }
    finally { setSaving(false); }
  }

  async function remove(row: ContractRecord) {
    if (!window.confirm(`Excluir o contrato ${row.contratoJatoba}?`)) return;
    setError(null);
    try { await api.deleteContract(row.id); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível excluir o contrato."); }
  }

  async function verify(row: ContractRecord) {
    if (!window.confirm(`Confirmar a verificação da conta do contrato ${row.contratoJatoba}?\n\nO sistema consultará a última emissão no ERP e somará 31 dias.`)) return;
    setError(null); setMessage("");
    try {
      await api.verifyContract(row.id);
      setMessage("Consulta concluída. A próxima emissão considera a última nota do ERP mais 31 dias.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível confirmar a verificação."); }
  }

  async function showPendingPayments(row: ContractRecord) {
    const request = ++pendingRequest.current;
    setPendingContract(row); setPendingPayments([]); setPendingLoading(true); setPendingError(null);
    try {
      const payments = await api.contractPendingPayments(row.id, paymentScope);
      if (request === pendingRequest.current) setPendingPayments(payments);
    } catch (e) {
      if (request === pendingRequest.current) setPendingError(e instanceof Error ? e.message : "Não foi possível consultar as parcelas pendentes.");
    } finally {
      if (request === pendingRequest.current) setPendingLoading(false);
    }
  }

  async function printPendingPayments(contracts: ContractRecord[]) {
    const preview = window.open("", "_blank");
    if (!preview) {
      setError("Permita a abertura de janelas para imprimir os pagamentos pendentes.");
      return;
    }
    preview.opener = null;
    preview.document.title = "Pagamentos pendentes";
    preview.document.body.textContent = "Consultando pagamentos pendentes no ERP…";
    setPrinting(true); setError(null);
    try {
      const payments = await api.contractPendingPaymentsReport(contracts.map((contract) => contract.id), paymentScope);
      if (preview.closed) return;
      preview.document.open();
      preview.document.write(contractPaymentsPrintHtml(payments, new Date(), paymentScope === "latest" ? "Último vencimento de cada contrato" : "Todas as parcelas"));
      preview.document.close();
      preview.focus();
      preview.print();
    } catch (e) {
      preview.close();
      const text = e instanceof Error ? e.message : "Não foi possível imprimir os pagamentos pendentes.";
      setError(text);
      if (pendingContract) setPendingError(text);
    } finally { setPrinting(false); }
  }

  async function showPaymentsReport(ids: number[]) {
    const request = ++reportRequest.current;
    const month = contractToday().slice(0, 7);
    setReportIds(ids); setReportMonth(month); setReportOpen(true);
    setReportRows([]); setReportError(null); setReportLoading(true);
    try {
      const payments = await api.contractPendingPaymentsReport(ids, "all");
      if (request === reportRequest.current) setReportRows(pendingPaymentsThroughMonth(payments, month));
    } catch (e) {
      if (request === reportRequest.current) setReportError(e instanceof Error ? e.message : "Não foi possível consultar os pagamentos pendentes.");
    } finally { if (request === reportRequest.current) setReportLoading(false); }
  }

  function printReport() {
    const preview = window.open("", "_blank");
    if (!preview) { setReportError("Permita a abertura de janelas para imprimir os pagamentos."); return; }
    preview.opener = null;
    preview.document.open();
    preview.document.write(contractPaymentsPrintHtml(reportRows, new Date(), `Vencimentos até o fim de ${reportMonth.replace(/^(\d{4})-(\d{2})$/, "$2/$1")}`));
    preview.document.close(); preview.focus(); preview.print();
  }

  async function exportData() {
    setError(null); setMessage("");
    try {
      const backup = await api.exportContracts();
      const href = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = href;
      link.download = `contratos-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(href);
      setMessage(`${backup.contracts.length} contratos exportados.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível exportar os contratos."); }
  }

  async function importData(file: File) {
    try {
      const backup = JSON.parse(await file.text()) as { contracts?: ContractInput[] };
      if (!Array.isArray(backup.contracts) || !backup.contracts.length) throw new Error("Selecione um arquivo de contratos válido.");
      if (!window.confirm(`Substituir todos os ${rows.length} contratos deste computador pelos ${backup.contracts.length} contratos do arquivo?`)) return;
      setSaving(true); setError(null); setMessage("");
      const result = await api.importContracts(backup.contracts);
      setMessage(`${result.imported} contratos importados. Os contratos locais anteriores foram substituídos.`);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível importar os contratos."); }
    finally { setSaving(false); if (importInputRef.current) importInputRef.current.value = ""; }
  }

  const form = (editing: boolean) => <ReadOnlyFieldset>
    <form className="form-grid contract-form" onSubmit={(event) => void submit(event)}>
      <div className="contract-form-head">
        <h3>{editing ? "Editar contrato" : "Novo contrato"}</h3>
      </div>
      {editableFields.map((field) => <label key={field.key}>
        {field.label}
        {field.key === "emissao" ? <small>Informe a próxima emissão manualmente. Deixe vazio para usar a última emissão do ERP +31 dias.</small> : null}
        {field.type === "select" ? <select value={draft.prioridade} onChange={(event) => setDraft((current) => ({ ...current, prioridade: event.target.value as ContractInput["prioridade"] }))}>
          <option value="alta">Alta</option>
          <option value="media">Média</option>
          <option value="normal">Normal</option>
        </select> : <input type={field.type ?? "text"} required={field.key === "contratoJatoba"}
          placeholder={field.key === "emissao" ? "Data da próxima verificação" : undefined}
          value={String(draft[field.key] ?? "")}
          onChange={(event) => patch(field.key, event.target.value)} />}
      </label>)}
      <div className="contract-form-actions">
        {editing ? <button type="button" className="btn" onClick={clear}>Cancelar</button> : null}
        <button type="submit" className="btn primary" disabled={saving}>{saving ? "Salvando…" : editing ? "Salvar alterações" : "Cadastrar contrato"}</button>
        {!editing && message ? <span className="lead">{message}</span> : null}
      </div>
    </form>
  </ReadOnlyFieldset>;

  return <div className="page contract-control">
    <section className="panel contract-list-panel">
      <div className="modal-actions contract-actions" style={{ justifyContent: "space-between", marginBottom: 14, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>Contratos cadastrados</h3>
        <div className="contract-list-actions">
          <label className="contract-payment-filter">Pagamento
            <select value={paymentScope} disabled={printing} onChange={(event) => { setRows([]); setPaymentScope(event.target.value as "all" | "latest"); }}>
              <option value="all">Todas as parcelas</option>
              <option value="latest">Último vencimento</option>
            </select>
          </label>
          <button type="button" className="btn" disabled={loading || printing || !visible.length} title="Consultar pagamentos pendentes dos contratos exibidos" onClick={() => void showPaymentsReport(visible.map((contract) => contract.id))}>Imprimir pagamentos pendentes</button>
          <button type="button" className="btn" onClick={() => void exportData()}>Exportar contratos</button>
          <button type="button" className="btn" disabled={!canEdit || saving} onClick={() => importInputRef.current?.click()}>Importar contratos</button>
          <input ref={importInputRef} className="contract-import-input" type="file" accept="application/json,.json" onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importData(file);
          }} />
          <button type="button" className="btn primary" disabled={!canEdit} onClick={() => { setDraft(empty()); setEditingId(null); setCreating(true); setMessage(""); }}>Cadastrar nova UC</button>
          <form className="contract-search" onSubmit={(event) => { event.preventDefault(); void load(); }}>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar contrato, local ou CPF/CNPJ" />
            <button type="submit" className="btn" disabled={loading}>Buscar</button>
          </form>
        </div>
      </div>
      {error ? <p className="lead" style={{ color: "var(--danger)" }}>{error}</p> : null}
      {activeFilter ? <div className="contract-filter-panel">
        <strong>Filtrar: {fields.find((field) => field.key === activeFilter)?.label}</strong>
        <input autoFocus value={columnFilters[activeFilter] ?? ""} placeholder="Digite para filtrar"
          onChange={(event) => setColumnFilters((current) => ({ ...current, [activeFilter]: event.target.value }))} />
        <button type="button" className="btn" onClick={() => setColumnFilters((current) => ({ ...current, [activeFilter]: "" }))}>Limpar</button>
        <button type="button" className="btn" onClick={() => setActiveFilter(null)}>Fechar</button>
      </div> : null}
      {loading ? <p>Carregando…</p> : null}
      {!loading && !visible.length ? <p>Nenhum contrato cadastrado.</p> : null}
      {visible.length ? <div className="table-wrap"><table>
        <thead><tr>{fields.map((field) => <Fragment key={field.key}><th><span>{field.label}</span><button type="button"
          className={`contract-filter-btn${columnFilters[field.key] ? " is-active" : ""}`}
          title={`Filtrar ${field.label}`} aria-label={`Filtrar ${field.label}`}
          onClick={() => setActiveFilter((current) => current === field.key ? null : field.key)}>⌄</button></th>
          {field.key === "emissao" ? <th>Verificação</th> : null}</Fragment>)}<th /></tr></thead>
        <tbody>{visible.map((row) => <tr key={row.id}>
          {fields.map((field) => <Fragment key={field.key}><td>{field.key === "pagamento"
            ? row.pagamento === "Pendente"
              ? <button type="button" className="contract-payment-status is-pending" onClick={() => void showPendingPayments(row)} aria-label={`Ver parcelas pendentes do contrato ${row.contratoJatoba}`} title="Ver parcelas pendentes e vencimentos">Pendente</button>
              : <span className={`contract-payment-status ${row.pagamento === "Pago" ? "is-paid" : "is-unknown"}`} title={row.pagamento === "Pago" ? paymentScope === "latest" ? "As parcelas do último vencimento estão pagas no ERP." : "Todas as parcelas efetivas vinculadas estão pagas no ERP." : "Sem informação de pagamento disponível no ERP."}>{row.pagamento ?? "—"}</span>
            : field.key === "prioridade"
            ? <span className={`contract-priority-badge ${row.prioridade}`}>{row.prioridade === "alta" ? "● Alta" : row.prioridade === "media" ? "● Média" : "● Normal"}</span>
            : field.key === "ultimaCompetencia" && row[field.key]
            ? String(row[field.key]).replace(/^(\d{4})-(\d{2})$/, "$2/$1")
            : row[field.key] || "—"}</td>
            {field.key === "emissao" ? <td><button type="button" className={`btn ${contractNeedsAlert(row.emissao, today) ? "contract-alert" : "primary"}`} disabled={!canEdit} onClick={() => void verify(row)}>{contractNeedsAlert(row.emissao, today) ? "Alerta" : "Verificado"}</button></td> : null}</Fragment>)}
          <td><div className="contract-row-actions"><button type="button" className="btn" onClick={() => { setEditingId(row.id); setDraft(asInput(row)); setMessage(""); }}>Editar</button><button type="button" className="btn danger" onClick={() => void remove(row)}>Excluir</button></div></td>
        </tr>)}</tbody>
      </table></div> : null}
    </section>
    <dialog ref={reportDialog} className="contract-pending-dialog contract-report-dialog" aria-labelledby="contract-report-title"
      onClose={() => { reportRequest.current++; setReportOpen(false); }}
      onClick={(event) => { if (event.target === event.currentTarget) reportDialog.current?.close(); }}>
      <div className="contract-pending-content">
        <div className="contract-pending-head"><h3 id="contract-report-title">Pagamentos pendentes</h3>
          <button type="button" className="btn" disabled={reportLoading || !reportRows.length} onClick={printReport}>Imprimir</button>
          <button type="button" className="btn" onClick={() => reportDialog.current?.close()} autoFocus>Fechar</button>
        </div>
        <p>Vencimentos até o fim de {reportMonth.replace(/^(\d{4})-(\d{2})$/, "$2/$1")}, incluindo datas futuras dentro deste mês. Contratos conforme os filtros da tela; todas as parcelas pendentes.</p>
        {reportLoading ? <p role="status">Consultando pagamentos no ERP…</p> : reportError ? <div role="alert"><p>{reportError}</p><button type="button" className="btn" onClick={() => void showPaymentsReport(reportIds)}>Tentar novamente</button></div> : reportRows.length ? <><p>{reportRows.length} parcela(s) encontrada(s).</p><div className="contract-pending-table-wrap">
          <table><thead><tr><th>Contrato Jatobá</th><th>Empresa</th><th>Vencimento</th><th>Parcela</th><th>Valor</th><th>G.E.F.</th><th>Local</th></tr></thead>
          <tbody>{reportRows.map((row, index) => <tr key={index}><td>{row.contratoJatoba}</td><td>{row.empresa || "—"}</td><td>{row.vencimento?.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1")}</td><td>{row.parcela}</td><td>{row.valorTotal == null ? "—" : row.valorTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</td><td>{row.gef || "—"}</td><td>{row.local || "—"}</td></tr>)}</tbody></table>
        </div></> : <p>Nenhuma parcela pendente com vencimento no período encontrado. Parcelas sem data de vencimento não são incluídas.</p>}
      </div>
    </dialog>
    <dialog ref={pendingDialog} className="contract-pending-dialog" aria-labelledby="contract-pending-title"
      onCancel={(event) => event.stopPropagation()}
      onClose={() => { pendingRequest.current++; setPendingContract(null); }}
      onClick={(event) => { if (event.target === event.currentTarget) pendingDialog.current?.close(); }}>
      <div className="contract-pending-content">
        <div className="contract-pending-head">
          <h3 id="contract-pending-title">Parcelas pendentes — Contrato {pendingContract?.contratoJatoba}</h3>
          <button type="button" className="btn" disabled={printing || pendingLoading || !pendingPayments.length} onClick={() => { if (pendingContract) void printPendingPayments([pendingContract]); }}>{printing ? "Preparando…" : "Imprimir"}</button>
          <button type="button" className="btn" onClick={() => pendingDialog.current?.close()} aria-label="Fechar parcelas pendentes" autoFocus>Fechar</button>
        </div>
        <p>{paymentScope === "latest" ? "Último vencimento de cada contrato" : "Todas as parcelas"}</p>
        {pendingLoading ? <p role="status">Consultando pagamentos no ERP…</p> : pendingError ? <div role="alert"><p>{pendingError}</p><button type="button" className="btn" onClick={() => { if (pendingContract) void showPendingPayments(pendingContract); }}>Tentar novamente</button></div> : pendingPayments.length ? <div className="contract-pending-table-wrap">
          <table><thead><tr><th>Parcela</th><th>Data de vencimento</th></tr></thead>
            <tbody>{pendingPayments.map((payment) => <tr key={payment.id}><td>{payment.parcela}</td><td>{payment.vencimento?.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1") ?? "—"}</td></tr>)}</tbody>
          </table>
        </div> : <p>Nenhuma parcela pendente encontrada na consulta atual.</p>}
      </div>
    </dialog>
    {creating || editingId ? <div className="modal-back" onClick={clear}>
      <div className="modal contract-modal" onClick={(event) => event.stopPropagation()}>{form(Boolean(editingId))}</div>
    </div> : null}
  </div>;
}
