import { useEffect, useState } from "react";
import { api, type VooAssociacao, type VooResumo } from "../../api";
import { lerArquivoVoo, type VooImportacao } from "../../lib/aviacao-kml";

type Resultado = { arquivo: string; data: string; inserido: boolean; aplicacoes: number; semTalhao: number; associacoes: VooAssociacao[] };
type Edicao = { id: string; data: string; servico: string };
export function ImportarAviacao() {
  const [arquivos, setArquivos] = useState<VooImportacao[]>([]);
  const [busy, setBusy] = useState(false);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [voos, setVoos] = useState<VooResumo[]>([]);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [mensagem, setMensagem] = useState("");
  async function carregarVoos() {
    try { setVoos(await api.listarVoosAereos()); }
    catch (e) { setErrors([e instanceof Error ? e.message : String(e)]); }
  }
  useEffect(() => { void carregarVoos(); }, []);
  async function selecionar(files: File[]) {
    setBusy(true); setArquivos([]); setResultados([]); setErrors([]); setMensagem("");
    const validos: VooImportacao[] = [], falhas: string[] = [];
    for (const file of files) {
      try { validos.push(await lerArquivoVoo(file)); }
      catch (e) { falhas.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    setArquivos(validos); setErrors(falhas); setBusy(false);
  }
  async function importar() {
    setBusy(true); setResultados([]); setErrors([]); setMensagem("");
    const ok: Resultado[] = [], falhas: string[] = [];
    for (const voo of arquivos) {
      try { const resultado = await api.importarVooAereo(voo); ok.push({ arquivo: voo.nomeArquivo, ...resultado }); }
      catch (e) { falhas.push(`${voo.nomeArquivo}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    setResultados(ok); setErrors(falhas); setBusy(false);
    await carregarVoos();
  }
  async function salvar() {
    if (!edicao) return;
    setBusy(true); setErrors([]); setMensagem("");
    try {
      await api.atualizarVooAereo(edicao.id, { data: edicao.data, servico: edicao.servico });
      setEdicao(null); setMensagem("Dados do voo atualizados."); await carregarVoos();
    } catch (e) { setErrors([e instanceof Error ? e.message : String(e)]); }
    finally { setBusy(false); }
  }
  return <section className="panel aviacao-import">
    <h3>Importar mapa de aviação</h3>
    <p>Selecione arquivos KMZ ou KML. Confira a data e informe o serviço antes de importar.</p>
    <div className="aviacao-import-actions"><label>Arquivos de voo <input type="file" accept=".kmz,.kml" multiple disabled={busy} onChange={(e) => void selecionar(Array.from(e.target.files ?? []))} /></label></div>
    {arquivos.map((voo, index) => <div className="aviacao-edit-fields" key={`${voo.nomeArquivo}-${index}`}>
      <strong>{voo.nomeArquivo}</strong><label>Data do voo<input type="date" value={voo.data} disabled={busy} onChange={(e) => setArquivos((rows) => rows.map((row, i) => i === index ? { ...row, data: e.target.value } : row))} /></label>
      <label>Serviço<input type="text" maxLength={200} value={voo.servico ?? ""} placeholder="Informe o serviço" disabled={busy} onChange={(e) => setArquivos((rows) => rows.map((row, i) => i === index ? { ...row, servico: e.target.value } : row))} /></label>
    </div>)}
    <button type="button" className="btn primary" disabled={busy || !arquivos.length || arquivos.some((voo) => !voo.data)} onClick={() => void importar()}>{busy ? "Processando…" : "Importar arquivos"}</button>
    {errors.map((e, index) => <p role="alert" className="aviacao-error" key={`${index}-${e}`}>{e}</p>)}
    {mensagem ? <p role="status">{mensagem}</p> : null}
    {resultados.map((r, index) => <article key={`${r.arquivo}-${index}`} className="aviacao-result"><strong>{r.arquivo}</strong><p>{r.inserido ? "Importado" : "Voo já importado; edite os dados na lista abaixo"} · {r.data.split("-").reverse().join("/")} · {r.aplicacoes} faixas · {r.associacoes.length} talhões identificados{r.semTalhao ? ` · ${r.semTalhao} faixas sem talhão identificado` : ""}</p>
      {r.associacoes.length ? <p>{r.associacoes.map((a) => `${a.fazenda || "Fazenda"} (${a.codFazenda}) — talhão ${a.codTalhao}`).join("; ")}</p> : null}</article>)}
    <div className="aviacao-saved"><h3>Voos importados</h3>
      {!voos.length ? <p>Nenhum voo importado.</p> : voos.map((voo) => <article key={voo.id} className="aviacao-result">
        <strong>{voo.arquivo}</strong>
        {edicao?.id === voo.id ? <div className="aviacao-edit-fields"><label>Data do voo<input type="date" value={edicao.data} disabled={busy} onChange={(e) => setEdicao({ ...edicao, data: e.target.value })} /></label>
          <label>Serviço<input value={edicao.servico} maxLength={200} disabled={busy} onChange={(e) => setEdicao({ ...edicao, servico: e.target.value })} /></label>
          <button type="button" className="btn primary" disabled={busy || !edicao.data} onClick={() => void salvar()}>Salvar</button><button type="button" className="btn" disabled={busy} onClick={() => setEdicao(null)}>Cancelar</button></div>
          : <><p>{voo.data.split("-").reverse().join("/")} · Serviço: {voo.servico || "Não informado"}</p><button type="button" className="btn" disabled={busy} onClick={() => { setEdicao({ id: voo.id, data: voo.data, servico: voo.servico }); setMensagem(""); }}>Editar data e serviço</button></>}
      </article>)}
    </div>
  </section>;
}
