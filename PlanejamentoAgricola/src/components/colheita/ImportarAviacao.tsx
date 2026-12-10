import { useState } from "react";
import { api, type VooAssociacao } from "../../api";
import { lerArquivoVoo } from "../../lib/aviacao-kml";

type Resultado = { arquivo: string; data: string; inserido: boolean; aplicacoes: number; semTalhao: number; associacoes: VooAssociacao[] };
export function ImportarAviacao() {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  async function importar() {
    setBusy(true); setResultados([]); setErrors([]);
    const ok: Resultado[] = [], falhas: string[] = [];
    for (const file of files) {
      try { const voo = await lerArquivoVoo(file); const resultado = await api.importarVooAereo(voo); ok.push({ arquivo: file.name, ...resultado }); }
      catch (e) { falhas.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`); }
    }
    setResultados(ok); setErrors(falhas); setBusy(false);
  }
  return <section className="panel aviacao-import">
    <h3>Importar mapa de aviação</h3>
    <p>Selecione arquivos KMZ ou KML. As faixas serão associadas automaticamente aos talhões que sobrepõem.</p>
    <div className="aviacao-import-actions"><label>Arquivos de voo <input type="file" accept=".kmz,.kml" multiple onChange={(e) => { setFiles(Array.from(e.target.files ?? [])); setResultados([]); setErrors([]); }} /></label>
      <button type="button" className="btn primary" disabled={busy || !files.length} onClick={() => void importar()}>{busy ? "Importando…" : "Importar arquivos"}</button></div>
    {errors.map((e) => <p role="alert" className="aviacao-error" key={e}>{e}</p>)}
    {resultados.map((r) => <article key={r.arquivo} className="aviacao-result"><strong>{r.arquivo}</strong><p>{r.inserido ? "Importado" : "Voo já importado"} · {r.data.split("-").reverse().join("/")} · {r.aplicacoes} faixas · {r.associacoes.length} talhões identificados{r.semTalhao ? ` · ${r.semTalhao} faixas sem talhão identificado` : ""}</p>
      {r.associacoes.length ? <p>{r.associacoes.map((a) => `${a.fazenda || "Fazenda"} (${a.codFazenda}) — talhão ${a.codTalhao}`).join("; ")}</p> : null}</article>)}
  </section>;
}
