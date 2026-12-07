import { useEffect, useMemo, useState } from "react";
import { multasApi, type Multa, type InfracaoMulta, type FuncionarioMulta } from "../../api";
import { useCanEditItems } from "../../lib/editAccess";
import "./controle-multas.css";
import { TermoDesconto } from "./TermoDesconto";
import { MultasFuncionarios } from "./MultasFuncionarios";
import { MultasOracle } from "./MultasOracle";

type Draft = Omit<Multa, "id">;
const vazio = (): Draft => ({ data: "", hora: "", infracao: "", infracao_codigo: "", gravidade: "", pontos: 0, valor: 0, matricula: "", motorista: "", veiculo: "", vencimento: "", status: "Pendente", oracle_numero: "" });
const infracaoVazia = (): Omit<InfracaoMulta, "id"> => ({ artigo:"", nome:"", valor:0, gravidade:"", pontos:0, suspende:"" });
const moeda = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (s: string) => s ? s.split("-").reverse().join("/") : "—";
const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function ControleMultas() {
  const canEdit = useCanEditItems();
  const [view, setView] = useState<"dashboard" | "lancamentos" | "infracoes" | "termo" | "funcionarios">("dashboard");
  const [rows, setRows] = useState<Multa[]>([]);
  const [infracoes, setInfracoes] = useState<InfracaoMulta[]>([]);
  const [funcionarios, setFuncionarios] = useState<FuncionarioMulta[]>([]);
  const [multaParaTermo, setMultaParaTermo] = useState<number>();
  const [infracaoForm, setInfracaoForm] = useState(infracaoVazia);
  const [infracaoId, setInfracaoId] = useState<number>();
  const [form, setForm] = useState<Draft>(vazio);
  const [editId, setEditId] = useState<number>();
  const [formAberto, setFormAberto] = useState(false);
  const [ano, setAno] = useState("todos"), [mes, setMes] = useState("todos");
  const [buscaLancamento, setBuscaLancamento] = useState(""), [inicioLancamento, setInicioLancamento] = useState(""), [fimLancamento, setFimLancamento] = useState(""), [statusLancamento, setStatusLancamento] = useState("todos");
  const [equipamentoLancamento, setEquipamentoLancamento] = useState("");
  const [erro, setErro] = useState(""), [aviso, setAviso] = useState(""), [saving, setSaving] = useState(false);
  const carregar = async () => { try { const [multas, catalogo, pessoas] = await Promise.all([multasApi.listar(), multasApi.infracoes(), multasApi.funcionarios()]); setRows(multas); setInfracoes(catalogo); setFuncionarios(pessoas); setErro(""); } catch (e) { setErro(e instanceof Error ? e.message : "Erro ao consultar multas."); } };
  useEffect(() => { void carregar(); }, []);
  const filtradas = useMemo(() => rows.filter(r => (ano === "todos" || r.data.slice(0, 4) === ano) && (mes === "todos" || r.data.slice(5, 7) === mes)), [rows, ano, mes]);
  const lancamentosFiltrados = useMemo(() => {
    const busca = buscaLancamento.trim().toLocaleLowerCase("pt-BR");
    const equipamento = equipamentoLancamento.trim().toLocaleLowerCase("pt-BR");
    return rows.filter(r => (!equipamento || r.veiculo.toLocaleLowerCase("pt-BR").includes(equipamento)) && (!inicioLancamento || r.data >= inicioLancamento) && (!fimLancamento || r.data <= fimLancamento) && (statusLancamento === "todos" || (r.status_financeiro || "Sem vínculo") === statusLancamento) && (!busca || [r.infracao, r.infracao_codigo, r.matricula, r.motorista, r.veiculo, r.oracle_numero].some(valor => (valor || "").toLocaleLowerCase("pt-BR").includes(busca))));
  }, [rows, buscaLancamento, equipamentoLancamento, inicioLancamento, fimLancamento, statusLancamento]);
  const anos = [...new Set(rows.map(r => r.data.slice(0, 4)))].sort().reverse();
  const agrupado = (chave: (r: Multa) => string, valor: (r: Multa) => number) => {
    const mapa = new Map<string, number>();
    filtradas.forEach(r => { const k = chave(r); mapa.set(k, (mapa.get(k) ?? 0) + valor(r)); });
    return [...mapa.entries()].sort((a,b) => b[1] - a[1]);
  };
  const mensal = meses.map((nome, i) => ({ nome, linhas: filtradas.filter(r => Number(r.data.slice(5,7)) === i + 1) })).filter(m => m.linhas.length);
  const total = filtradas.reduce((s,r) => s + r.valor, 0);
  const motoristas = new Set(filtradas.map(r => r.matricula.trim() ? `mat:${r.matricula.trim().toLowerCase()}` : r.motorista.trim() ? `nome:${r.motorista.trim().toLowerCase()}` : "").filter(Boolean)).size;
  const porInfracao = agrupado(r => r.infracao.trim() || "Não informada", () => 1);
  const porMotorista = agrupado(r => r.motorista || (r.matricula ? `Matrícula ${r.matricula}` : "Não informado"), r => r.valor).slice(0,5);
  const codigoDigitado = form.infracao_codigo.trim().toLocaleLowerCase("pt-BR");
  const infracoesPorCodigo = codigoDigitado ? infracoes.filter(i => i.artigo.trim().toLocaleLowerCase("pt-BR") === codigoDigitado) : [];
  const salvar = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setErro(""); setAviso("");
    try { await multasApi.salvar(form, editId); await carregar(); setForm(vazio()); setEditId(undefined); setFormAberto(false); setAviso("Lançamento salvo."); } catch (e) { setErro(e instanceof Error ? e.message : "Erro ao salvar."); } finally { setSaving(false); }
  };
  const salvarInfracao = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setErro(""); setAviso("");
    try { await multasApi.salvarInfracao(infracaoForm, infracaoId); await carregar(); setInfracaoForm(infracaoVazia()); setInfracaoId(undefined); setAviso("Infração salva."); } catch (e) { setErro(e instanceof Error ? e.message : "Erro ao salvar infração."); } finally { setSaving(false); }
  };
  const excluirLancamento = async (row: Multa) => {
    if (!window.confirm(`Excluir o lançamento de ${dataBR(row.data)} para o veículo ${row.veiculo || "não informado"}, no valor de ${moeda(row.valor)}? Esta ação não pode ser desfeita. O registro no Oracle não será alterado.`)) return;
    setSaving(true); setErro(""); setAviso("");
    try {
      await multasApi.excluir(row.id);
      if (editId === row.id) { setEditId(undefined); setForm(vazio()); setFormAberto(false); }
      await carregar(); setAviso("Lançamento excluído.");
    } catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível excluir o lançamento."); }
    finally { setSaving(false); }
  };
  const barras = (items: [string, number][], format: (n: number) => string) => {
    const max = Math.max(0, ...items.map(i => i[1]));
    return items.length ? <div className="multas-barras">{items.map(([label, valor]) => <div key={label} className="multas-barra-linha"><span>{label}</span><div className="multas-trilho"><i style={{width:`${max ? valor / max * 100 : 0}%`}} /></div><strong>{format(valor)}</strong></div>)}</div> : <p>Nenhum lançamento para os filtros selecionados.</p>;
  };
  const colunas = (items: [string, number][], format: (n: number) => string, cor: "valor" | "quantidade") => {
    const max = Math.max(0, ...items.map(item => item[1]));
    return items.length ? <div className={`multas-colunas multas-colunas--${cor}`} role="img" aria-label={items.map(([nome, valor]) => `${nome}: ${format(valor)}`).join("; ")}><div className="multas-colunas-area">{items.map(([nome, valor]) => <div className="multas-coluna-item" key={nome}><div className="multas-coluna-grafico"><div className="multas-coluna" style={{height:`${max > 0 ? valor / max * 100 : 0}%`}}><span>{format(valor)}</span></div></div><span className="multas-coluna-mes">{nome}</span></div>)}</div></div> : <p>Nenhum lançamento para os filtros selecionados.</p>;
  };
  return <div className="multas-page">
    <header><h1>Controle de Multas</h1><p>Acompanhe infrações e lançamentos da operação.</p></header>
    <nav className="multas-nav" aria-label="Controle de Multas"><button className={view === "dashboard" ? "active" : ""} onClick={() => setView("dashboard")}>Dashboard</button><button className={view === "lancamentos" ? "active" : ""} onClick={() => setView("lancamentos")}>Lançamentos</button><button className={view === "infracoes" ? "active" : ""} onClick={() => setView("infracoes")}>Cadastro de infrações</button><button className={view === "funcionarios" ? "active" : ""} onClick={() => setView("funcionarios")}>Cadastro de funcionários</button></nav>
    {erro && <p role="alert" className="multas-alerta">{erro}</p>}{aviso && <p role="status">{aviso}</p>}
    {view === "dashboard" ? <>
      <div className="multas-filtros"><label>Ano <select value={ano} onChange={e => setAno(e.target.value)}><option value="todos">Todos</option>{anos.map(a => <option key={a}>{a}</option>)}</select></label><label>Mês <select value={mes} onChange={e => setMes(e.target.value)}><option value="todos">Todos</option>{meses.map((m,i) => <option key={m} value={String(i+1).padStart(2,"0")}>{m}</option>)}</select></label></div>
      <div className="multas-kpis"><article><span>Motoristas identificados</span><strong>{motoristas}</strong></article><article><span>% que recebeu multa</span><strong>—</strong><small>Depende do total de motoristas cadastrados</small></article><article><span>Quantidade de multas</span><strong>{filtradas.length}</strong></article><article><span>Pontuação perdida total</span><strong>{filtradas.reduce((s,r) => s + r.pontos, 0)}</strong></article><article><span>Valor em multa</span><strong>{moeda(total)}</strong></article></div>
      <div className="multas-graficos"><section><h3>Valor de multas mensalmente</h3>{colunas(mensal.map(m => [m.nome,m.linhas.reduce((s,r) => s+r.valor,0)]), moeda, "valor")}</section><section><h3>Quantidade de multas mensalmente</h3>{colunas(mensal.map(m => [m.nome,m.linhas.length]), n => String(n), "quantidade")}</section><section><h3>Quantidade de multas por infração</h3>{barras(porInfracao, n => String(n))}</section><section><h3>Top 5 motoristas por valor</h3>{barras(porMotorista, moeda)}</section></div>
    </> : view === "termo" ? <TermoDesconto multas={rows} funcionarios={funcionarios} multaInicialId={multaParaTermo} /> : view === "funcionarios" ? <MultasFuncionarios funcionarios={funcionarios} canEdit={canEdit} onAtualizar={carregar} /> : view === "infracoes" ? <>
      {canEdit && <form className="multas-form" onSubmit={salvarInfracao}><h2>{infracaoId ? "Editar infração" : "Cadastrar infração"}</h2><div className="multas-form-grid">
        <label>Código da infração *<input required maxLength={100} value={infracaoForm.artigo} onChange={e => setInfracaoForm({...infracaoForm,artigo:e.target.value})}/></label><label className="multas-largo">Nome da infração *<input required maxLength={500} value={infracaoForm.nome} onChange={e => setInfracaoForm({...infracaoForm,nome:e.target.value})}/></label><label>Valor da multa (R$)<input type="number" min="0" step="0.01" required value={infracaoForm.valor} onChange={e => setInfracaoForm({...infracaoForm,valor:Number(e.target.value)})}/></label><label>Gravidade<select value={infracaoForm.gravidade} onChange={e => setInfracaoForm({...infracaoForm,gravidade:e.target.value})}><option value="">Não informada</option>{["Leve","Média","Grave","Gravíssima"].map(x => <option key={x}>{x}</option>)}</select></label><label>Pontos<input type="number" min="0" step="1" required value={infracaoForm.pontos} onChange={e => setInfracaoForm({...infracaoForm,pontos:Number(e.target.value)})}/></label><label>Suspende a CNH?<select value={infracaoForm.suspende} onChange={e => setInfracaoForm({...infracaoForm,suspende:e.target.value})}><option value="">Não informado</option><option>Sim</option><option>Não</option></select></label>
      </div><div className="multas-acoes"><button className="btn primary" disabled={saving}>Salvar infração</button>{infracaoId && <button type="button" className="btn" onClick={() => {setInfracaoId(undefined);setInfracaoForm(infracaoVazia());}}>Cancelar edição</button>}</div></form>}
      <section className="multas-lista"><h2>Infrações cadastradas</h2><div className="multas-tabela"><table><thead><tr>{["Código da infração","Nome da infração","Valor da multa","Gravidade","Pontos","Suspende a CNH?",...(canEdit ? ["Ações"] : [])].map(x => <th key={x}>{x}</th>)}</tr></thead><tbody>{infracoes.map(r => <tr key={r.id}><td>{r.artigo}</td><td>{r.nome}</td><td>{moeda(r.valor)}</td><td>{r.gravidade || "—"}</td><td>{r.pontos}</td><td>{r.suspende || "—"}</td>{canEdit && <td><button className="btn btn-small" onClick={() => {const {id,...draft}=r;setInfracaoId(id);setInfracaoForm(draft);}}>Editar</button></td>}</tr>)}</tbody></table>{!infracoes.length && <p>Nenhuma infração cadastrada.</p>}</div></section>
    </> : <>
      {canEdit && <>
        <button type="button" className="btn primary" onClick={() => { setEditId(undefined); setForm(vazio()); setFormAberto(true); }}>
          Novo lançamento
        </button>
        {formAberto && <div className="multas-modal-overlay" role="presentation"><div className="multas-modal" role="dialog" aria-modal="true" aria-labelledby="multas-modal-titulo"><form className="multas-form" onSubmit={salvar}><h2 id="multas-modal-titulo">{editId ? "Editar lançamento" : "Novo lançamento"}</h2><div className="multas-form-grid">
        <label>Data *<input required type="date" value={form.data} onChange={e => setForm({...form,data:e.target.value})}/></label><label>Hora<input type="time" value={form.hora} onChange={e => setForm({...form,hora:e.target.value})}/></label>
        <label>Código da infração<input maxLength={100} list="multas-infracoes-cadastradas" value={form.infracao_codigo} aria-invalid={!!codigoDigitado && infracoesPorCodigo.length !== 1} onChange={e => { const codigo = e.target.value; const encontrados = infracoes.filter(i => i.artigo.trim().toLocaleLowerCase("pt-BR") === codigo.trim().toLocaleLowerCase("pt-BR")); const item = encontrados.length === 1 ? encontrados[0] : undefined; setForm(atual => ({...atual,infracao_codigo:codigo,infracao:item?.nome ?? "",gravidade:item?.gravidade ?? "",pontos:item?.pontos ?? 0, ...(item && !atual.oracle_numero ? {valor:item.valor} : {})})); }}/><datalist id="multas-infracoes-cadastradas">{infracoes.map(i => <option key={i.id} value={i.artigo}>{i.nome}</option>)}</datalist><small>{codigoDigitado && infracoesPorCodigo.length !== 1 ? (infracoesPorCodigo.length ? "Código duplicado no cadastro. Corrija as infrações cadastradas." : "Código não encontrado no cadastro.") : "Opcional: informe um código cadastrado."}</small></label>
        <label className="multas-largo">Descrição da infração<input readOnly value={form.infracao} /><small>{form.infracao_codigo ? "Descrição obtida do cadastro de infrações." : form.infracao ? "Descrição preservada do lançamento anterior; informe um código para vinculá-lo ao cadastro." : "Preenchida automaticamente pelo código."}</small></label>
        <label>Gravidade<input readOnly value={form.gravidade || "Não informada"} /></label>
        <label>Pontos<input type="number" min="0" step="1" required value={form.pontos} onChange={e => setForm({...form,pontos:Number(e.target.value)})}/></label><label>Valor (R$)<input type="number" min="0" step="0.01" required value={form.valor} onChange={e => setForm({...form,valor:Number(e.target.value)})}/></label>
        <label className="multas-largo">Selecionar funcionário cadastrado<select value="" onChange={e => {const f = funcionarios.find(x => x.id === Number(e.target.value)); if (f) setForm({...form,matricula:f.matricula,motorista:f.nome});}}><option value="">Selecione ou preencha manualmente</option>{funcionarios.map(f => <option key={f.id} value={f.id}>{f.matricula} — {f.nome}</option>)}</select></label><label>Cód. matrícula<input value={form.matricula} onChange={e => setForm({...form,matricula:e.target.value})}/></label><label>Motorista<input value={form.motorista} onChange={e => setForm({...form,motorista:e.target.value})}/></label><label>Veículo (código do equipamento)<input value={form.veiculo} onChange={e => setForm({...form,veiculo:e.target.value,oracle_numero:""})}/></label><label>Data de vencimento<input type="date" value={form.vencimento} onChange={e => setForm({...form,vencimento:e.target.value})}/></label>
      </div><MultasOracle equipamento={form.veiculo} selecionada={form.oracle_numero} onSelecionar={multa => setForm(atual => multa ? {...atual, oracle_numero:`D:${multa.ID_DEBITO}`, valor:multa.VALOR ?? atual.valor, vencimento:multa.VENCIMENTO ?? atual.vencimento} : {...atual, oracle_numero:""})}/><div className="multas-acoes"><button className="btn primary" disabled={saving || (!!codigoDigitado && infracoesPorCodigo.length !== 1)}>Salvar</button><button type="button" className="btn" onClick={() => {setEditId(undefined);setForm(vazio());setFormAberto(false);}}>Cancelar</button></div></form></div></div>}
      </>}
      <section className="multas-lista"><h2>Lançamentos registrados</h2>
        <div className="multas-filtros-lista"><label>Buscar<input value={buscaLancamento} onChange={e => setBuscaLancamento(e.target.value)} placeholder="Motorista, matrícula, veículo ou infração" /></label><label>Equipamento<input value={equipamentoLancamento} onChange={e => setEquipamentoLancamento(e.target.value)} placeholder="Código do equipamento" /></label><label>Data inicial<input type="date" value={inicioLancamento} onChange={e => setInicioLancamento(e.target.value)} /></label><label>Data final<input type="date" value={fimLancamento} onChange={e => setFimLancamento(e.target.value)} /></label><label>Status financeiro<select value={statusLancamento} onChange={e => setStatusLancamento(e.target.value)}><option value="todos">Todos</option>{["Pendente","Paga","Sem vínculo","Oracle indisponível","Título financeiro não encontrado","Título financeiro ambíguo","Débito não encontrado"].map(s => <option key={s}>{s}</option>)}</select></label><button type="button" className="btn" onClick={() => {setBuscaLancamento("");setEquipamentoLancamento("");setInicioLancamento("");setFimLancamento("");setStatusLancamento("todos");}}>Limpar filtros</button></div>
        <p>{lancamentosFiltrados.length} de {rows.length} lançamento(s)</p>
        <div className="multas-tabela"><table><thead><tr>{["Data","Hora","Infração","Gravidade","Pontos","Valor","Matrícula","Motorista","Veículo","Vencimento","Status","Multa Oracle","Ações"].map(x => <th key={x}>{x}</th>)}</tr></thead><tbody>{lancamentosFiltrados.map(r => <tr key={r.id}><td>{dataBR(r.data)}</td><td>{r.hora || "—"}</td><td>{r.infracao}</td><td>{r.gravidade || "—"}</td><td>{r.pontos}</td><td>{moeda(r.valor)}</td><td>{r.matricula || "—"}</td><td>{r.motorista || "—"}</td><td>{r.veiculo || "—"}</td><td>{dataBR(r.vencimento)}</td><td>{r.status_financeiro || "Sem vínculo"}{r.data_pagamento_financeiro && <><br />{dataBR(r.data_pagamento_financeiro)}</>}</td><td>{r.oracle_numero || "Sem vínculo"}</td><td><button type="button" className="btn btn-small" onClick={() => setMultaParaTermo(r.id)}>Gerar autorização</button>{canEdit && <><button type="button" className="btn btn-small" onClick={() => { const {id, ...draft} = r; setEditId(id); setForm(draft); setFormAberto(true); window.scrollTo({top:0,behavior:"smooth"}); }}>Editar</button><button type="button" className="btn btn-small" disabled={saving} onClick={() => void excluirLancamento(r)}>Excluir</button></>}</td></tr>)}</tbody></table>{!lancamentosFiltrados.length && <p>{rows.length ? "Nenhum lançamento encontrado para os filtros." : "Nenhum lançamento registrado."}</p>}</div></section>
        {multaParaTermo != null && <div className="multas-modal-overlay" role="presentation"><div className="multas-modal multas-modal-termo" role="dialog" aria-modal="true" aria-labelledby="multas-termo-titulo"><div className="multas-modal-cabecalho"><h2 id="multas-termo-titulo">Autorização de desconto</h2><button type="button" className="btn" aria-label="Fechar autorização" onClick={() => setMultaParaTermo(undefined)}>Fechar</button></div><TermoDesconto multas={rows} funcionarios={funcionarios} multaInicialId={multaParaTermo} /></div></div>}
    </>}
  </div>;
}
