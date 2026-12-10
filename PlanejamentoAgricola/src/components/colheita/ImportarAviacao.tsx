import { useEffect, useState } from "react";
import { api, type VooAssociacao, type VooResumo, type VooTalhao } from "../../api";
import { lerArquivoVoo, type VooImportacao } from "../../lib/aviacao-kml";

type Preparado = { voo: VooImportacao; talhoes: VooTalhao[]; semTalhao: number };
type Resultado = { arquivo: string; data: string; inserido: boolean; aplicacoes: number; semTalhao: number; associacoes: VooAssociacao[] };
type Edicao = { id: string; data: string; talhoes: VooTalhao[] };
const dataBr = (data: string) => data.split("-").reverse().join("/");
function Talhoes({ items, busy, mudar }: { items: VooTalhao[]; busy: boolean; mudar: (index: number, campo: "data" | "servico", valor: string) => void }) {
  if (!items.length) return <p>Nenhum talhão identificado para este voo.</p>;
  return <div className="aviacao-talhoes">{items.map((t, i) => <div className="aviacao-edit-fields aviacao-talhao" key={`${t.codFazenda}-${t.codTalhao}`}>
    <strong>{t.fazenda || "Fazenda"} ({t.codFazenda}) — talhão {t.codTalhao}</strong>
    <label>Data da aplicação<input type="date" value={t.data} disabled={busy} onChange={(e) => mudar(i, "data", e.target.value)} /></label>
    <label>Serviço<input type="text" maxLength={200} value={t.servico} placeholder="Informe o serviço" disabled={busy} onChange={(e) => mudar(i, "servico", e.target.value)} /></label>
  </div>)}</div>;
}
export function ImportarAviacao() {
  const [arquivos, setArquivos] = useState<Preparado[]>([]);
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
    const validos: Preparado[] = [], falhas: string[] = [];
    for (const file of files) {
      try {
        const voo = await lerArquivoVoo(file);
        const preview = await api.previsualizarVooAereo(voo);
        validos.push({ voo, semTalhao: preview.semTalhao, talhoes: preview.associacoes.map((t) => ({ ...t, data: voo.data, servico: "" })) });
      } catch (e) { falhas.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    setArquivos(validos); setErrors(falhas); setBusy(false);
  }
  async function importar() {
    setBusy(true); setResultados([]); setErrors([]); setMensagem("");
    const ok: Resultado[] = [], falhas: string[] = [];
    for (const item of arquivos) {
      try { const resultado = await api.importarVooAereo({ ...item.voo, talhoes: item.talhoes }); ok.push({ arquivo: item.voo.nomeArquivo, ...resultado }); }
      catch (e) { falhas.push(`${item.voo.nomeArquivo}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    setResultados(ok); setErrors(falhas); setBusy(false);
    await carregarVoos();
  }
  async function salvar() {
    if (!edicao) return;
    setBusy(true); setErrors([]); setMensagem("");
    try {
      await api.atualizarVooAereo(edicao.id, { data: edicao.data, talhoes: edicao.talhoes });
      setEdicao(null); setMensagem("Dados dos talhões atualizados."); await carregarVoos();
    } catch (e) { setErrors([e instanceof Error ? e.message : String(e)]); }
    finally { setBusy(false); }
  }
  return <section className="panel aviacao-import">
    <h3>Importar mapa de aviação</h3>
    <p>Selecione arquivos KMZ ou KML e confira a data e o serviço de cada talhão identificado.</p>
    <div className="aviacao-import-actions"><label>Arquivos de voo <input type="file" accept=".kmz,.kml" multiple disabled={busy} onChange={(e) => void selecionar(Array.from(e.target.files ?? []))} /></label></div>
    {arquivos.map((item, index) => <article className="aviacao-result" key={`${item.voo.nomeArquivo}-${index}`}>
      <strong>{item.voo.nomeArquivo}</strong><p>Data de referência do voo: {dataBr(item.voo.data)}</p>
      {item.semTalhao ? <p>{item.semTalhao} faixa(s) sem talhão identificado usarão a data de referência do voo.</p> : null}
      <Talhoes items={item.talhoes} busy={busy} mudar={(i, campo, valor) => setArquivos((rows) => rows.map((row, n) => n === index ? { ...row, talhoes: row.talhoes.map((t, j) => j === i ? { ...t, [campo]: valor } : t) } : row))} />
    </article>)}
    <button type="button" className="btn primary" disabled={busy || !arquivos.length || arquivos.some((a) => a.talhoes.some((t) => !t.data))} onClick={() => void importar()}>{busy ? "Processando…" : "Importar arquivos"}</button>
    {errors.map((e, index) => <p role="alert" className="aviacao-error" key={`${index}-${e}`}>{e}</p>)}
    {mensagem ? <p role="status">{mensagem}</p> : null}
    {resultados.map((r, index) => <article key={`${r.arquivo}-${index}`} className="aviacao-result"><strong>{r.arquivo}</strong><p>{r.inserido ? "Importado" : "Voo já importado; edite os dados na lista abaixo"} · {dataBr(r.data)} · {r.aplicacoes} faixas · {r.associacoes.length} talhões identificados{r.semTalhao ? ` · ${r.semTalhao} faixas sem talhão identificado` : ""}</p></article>)}
    <div className="aviacao-saved"><h3>Voos importados</h3>
      {!voos.length ? <p>Nenhum voo importado.</p> : voos.map((voo) => <article key={voo.id} className="aviacao-result">
        <strong>{voo.arquivo}</strong><p>Data de referência do voo: {dataBr(voo.data)}</p>
        {voo.servicoLegado ? <p>Serviço informado anteriormente para o voo: {voo.servicoLegado}. Confira os serviços por talhão.</p> : null}
        {edicao?.id === voo.id ? <><Talhoes items={edicao.talhoes} busy={busy} mudar={(i, campo, valor) => setEdicao({ ...edicao, talhoes: edicao.talhoes.map((t, j) => i === j ? { ...t, [campo]: valor } : t) })} />
          <button type="button" className="btn primary" disabled={busy || edicao.talhoes.some((t) => !t.data)} onClick={() => void salvar()}>Salvar</button> <button type="button" className="btn" disabled={busy} onClick={() => setEdicao(null)}>Cancelar</button></>
          : <><ul>{voo.talhoes.map((t) => <li key={`${t.codFazenda}-${t.codTalhao}`}>{t.fazenda || "Fazenda"} ({t.codFazenda}) — talhão {t.codTalhao} · {dataBr(t.data)} · {t.servico || "Serviço não informado"}</li>)}</ul><button type="button" className="btn" disabled={busy || !voo.talhoes.length} onClick={() => { setEdicao({ id: voo.id, data: voo.data, talhoes: voo.talhoes.map((t) => ({ ...t })) }); setMensagem(""); }}>Editar talhões</button></>}
      </article>)}
    </div>
  </section>;
}
