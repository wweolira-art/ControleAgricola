import { useCallback, useEffect, useState } from "react";
import { api, type TransporteCaminhaoFrentista, type TransporteFrentista } from "../../api";

export function TransporteFrentistas({ aba }: { aba: "frentistas" | "vinculos" }) {
  const [frentistas, setFrentistas] = useState<TransporteFrentista[]>([]);
  const [vinculos, setVinculos] = useState<TransporteCaminhaoFrentista[]>([]);
  const [caminhoes, setCaminhoes] = useState<string[]>([]);
  const [nome, setNome] = useState("");
  const [editando, setEditando] = useState<number | null>(null);
  const [caminhao, setCaminhao] = useState("");
  const [frentistaId, setFrentistaId] = useState("");
  const [erro, setErro] = useState("");
  const [status, setStatus] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(async () => {
    const [pessoas, dados] = await Promise.all([api.transporteFrentistas(), api.transporteCaminhoesFrentistas()]);
    setFrentistas(pessoas); setVinculos(dados.vinculos); setCaminhoes(dados.caminhoes);
  }, []);
  useEffect(() => { void carregar().catch((e) => setErro(e instanceof Error ? e.message : String(e))); }, [carregar]);
  const executar = async (acao: () => Promise<void>, mensagem: string) => {
    setOcupado(true); setErro(""); setStatus("");
    try { await acao(); setStatus(mensagem); } catch (e) { setErro(e instanceof Error ? e.message : String(e)); }
    finally { setOcupado(false); }
  };
  return <section className="panel no-print">
    <h3>{aba === "frentistas" ? "Cadastro de fornecedores" : "Caminhão x fornecedor"}</h3>
    {erro ? <p className="lead" role="alert" style={{ color: "var(--danger)" }}>{erro}</p> : null}
    {status ? <p className="lead" role="status">{status}</p> : null}
    {aba === "frentistas" ? <>
      <form onSubmit={(e) => { e.preventDefault(); void executar(async () => {
        setFrentistas(await api.salvarTransporteFrentista(nome, editando ?? undefined)); setNome(""); setEditando(null);
      }, "Fornecedor salvo."); }}>
        <div className="form-grid"><label>Nome do fornecedor<input value={nome} onChange={(e) => setNome(e.target.value)} required /></label></div>
        <div className="modal-actions" style={{ padding: "0 16px 16px" }}>
          <button className="btn primary" disabled={ocupado}>{editando ? "Salvar alteração" : "Cadastrar"}</button>
          {editando ? <button type="button" className="btn" onClick={() => { setEditando(null); setNome(""); }}>Cancelar</button> : null}
        </div>
      </form>
      <div className="table-wrap"><table className="data"><thead><tr><th>Nome</th><th>Ações</th></tr></thead><tbody>
        {frentistas.map((pessoa) => <tr key={pessoa.id}><td>{pessoa.nome}</td><td>
          <button className="btn" type="button" disabled={ocupado} onClick={() => { setEditando(pessoa.id); setNome(pessoa.nome); }}>Editar</button>{" "}
          <button className="btn" type="button" disabled={ocupado} onClick={() => { if (window.confirm(`Excluir o fornecedor ${pessoa.nome}?`)) void executar(async () => { setFrentistas(await api.excluirTransporteFrentista(pessoa.id)); if (editando === pessoa.id) { setEditando(null); setNome(""); } }, "Fornecedor excluído."); }}>Excluir</button>
        </td></tr>)}
      </tbody></table></div>
      {!frentistas.length ? <p className="lead">Nenhum fornecedor cadastrado.</p> : null}
    </> : <>
      <p className="lead">Informe o número do caminhão e selecione o fornecedor. Salvar novamente altera o vínculo existente.</p>
      <form onSubmit={(e) => { e.preventDefault(); void executar(async () => {
        setVinculos(await api.salvarTransporteCaminhaoFrentista(caminhao, Number(frentistaId))); setCaminhao(""); setFrentistaId("");
      }, "Vínculo salvo."); }}>
        <div className="form-grid">
          <label>Caminhão<input list="transporte-caminhoes" value={caminhao} onChange={(e) => setCaminhao(e.target.value)} required /><datalist id="transporte-caminhoes">{caminhoes.map((item) => <option key={item} value={item} />)}</datalist></label>
          <label>Fornecedor<select value={frentistaId} onChange={(e) => setFrentistaId(e.target.value)} required><option value="">Selecione</option>{frentistas.map((item) => <option key={item.id} value={item.id}>{item.nome}</option>)}</select></label>
        </div>
        <div className="modal-actions" style={{ padding: "0 16px 16px" }}><button className="btn primary" disabled={ocupado || !frentistas.length}>Salvar vínculo</button></div>
      </form>
      {!frentistas.length ? <p className="lead">Cadastre um fornecedor antes de criar vínculos.</p> : null}
      <div className="table-wrap"><table className="data"><thead><tr><th>Caminhão</th><th>Fornecedor</th><th>Ações</th></tr></thead><tbody>
        {vinculos.map((item) => <tr key={item.caminhao}><td>{item.caminhao}</td><td>{item.frentista}</td><td>
          <button className="btn" type="button" disabled={ocupado} onClick={() => { setCaminhao(item.caminhao); setFrentistaId(String(item.frentistaId)); }}>Editar</button>{" "}
          <button className="btn" type="button" disabled={ocupado} onClick={() => { if (window.confirm(`Remover o vínculo do caminhão ${item.caminhao}?`)) void executar(async () => { setVinculos(await api.excluirTransporteCaminhaoFrentista(item.caminhao)); }, "Vínculo removido."); }}>Remover</button>
        </td></tr>)}
      </tbody></table></div>
      {!vinculos.length ? <p className="lead">Nenhum caminhão vinculado.</p> : null}
    </>}
  </section>;
}
