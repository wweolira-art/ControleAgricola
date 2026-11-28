import { useState } from "react";
import { multasApi, type FuncionarioMulta } from "../../api";

const vazio = () => ({ matricula:"", nome:"", cpf:"", empresa:"", cargo:"" });

export function MultasFuncionarios({ funcionarios, canEdit, onAtualizar }: { funcionarios: FuncionarioMulta[]; canEdit: boolean; onAtualizar: () => Promise<void> }) {
  const [form, setForm] = useState(vazio);
  const [id, setId] = useState<number>();
  const [erro, setErro] = useState(""), [aviso, setAviso] = useState(""), [salvando, setSalvando] = useState(false), [busca, setBusca] = useState("");
  const lista = funcionarios.filter(f => `${f.matricula} ${f.nome} ${f.empresa}`.toLocaleLowerCase("pt-BR").includes(busca.trim().toLocaleLowerCase("pt-BR")));
  const salvar = async (event: React.FormEvent) => {
    event.preventDefault(); setErro(""); setAviso(""); setSalvando(true);
    try { await multasApi.salvarFuncionario(form, id); await onAtualizar(); setForm(vazio()); setId(undefined); setAviso("Funcionário salvo."); }
    catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível salvar o funcionário."); }
    finally { setSalvando(false); }
  };
  return <>
    {canEdit && <form className="multas-form" onSubmit={salvar}><h2>{id ? "Editar funcionário" : "Cadastrar funcionário"}</h2><div className="multas-form-grid">
      <label>Matrícula *<input required maxLength={200} value={form.matricula} onChange={e => setForm({...form,matricula:e.target.value})}/></label>
      <label>Nome *<input required maxLength={200} value={form.nome} onChange={e => setForm({...form,nome:e.target.value})}/></label>
      <label>CPF<input maxLength={200} value={form.cpf} onChange={e => setForm({...form,cpf:e.target.value})}/></label>
      <label>Empresa<input maxLength={200} value={form.empresa} onChange={e => setForm({...form,empresa:e.target.value})}/></label>
      <label>Cargo<input maxLength={200} value={form.cargo} onChange={e => setForm({...form,cargo:e.target.value})}/></label>
    </div>{erro && <p className="multas-alerta" role="alert">{erro}</p>}{aviso && <p role="status">{aviso}</p>}<div className="multas-acoes"><button className="btn primary" disabled={salvando}>Salvar funcionário</button>{id && <button type="button" className="btn" onClick={() => {setId(undefined);setForm(vazio());setErro("");}}>Cancelar edição</button>}</div></form>}
    <section className="multas-lista"><h2>Funcionários cadastrados</h2><label>Buscar por matrícula, nome ou empresa <input value={busca} onChange={e => setBusca(e.target.value)} /></label><div className="multas-tabela"><table><thead><tr><th>Matrícula</th><th>Nome</th><th>CPF</th><th>Empresa</th><th>Cargo</th>{canEdit && <th>Ações</th>}</tr></thead><tbody>{lista.map(f => <tr key={f.id}><td>{f.matricula}</td><td>{f.nome}</td><td>{f.cpf || "—"}</td><td>{f.empresa || "—"}</td><td>{f.cargo || "—"}</td>{canEdit && <td><button className="btn btn-small" onClick={() => {const {id: codigo,...draft} = f; setId(codigo);setForm(draft);setAviso("");setErro("");}}>Editar</button></td>}</tr>)}</tbody></table>{!lista.length && <p>Nenhum funcionário encontrado.</p>}</div></section>
  </>;
}
