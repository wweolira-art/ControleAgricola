import { ConsultaButton } from "../ConsultaButton";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import type { GeoJsonObject } from "geojson";
import { api, type AviacaoMapaData } from "../../api";
import { agruparAplicacoesPorFazenda, agruparAplicacoesPorServico, montarRelatorioAviacao, totalAreaAplicacoes, type AplicacaoAnalitica } from "../../lib/aviacao-relatorio";
import "./aviacao.css";

export function MapaAviacao() {
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [fazendasSelecionadas, setFazendasSelecionadas] = useState<Set<number>>(() => new Set());
  const [agruparFazenda, setAgruparFazenda] = useState(false);
  const [data, setData] = useState<AviacaoMapaData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [aba, setAba] = useState<"mapa" | "relatorio">("mapa");
  const canvas = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  async function carregar() {
    setLoading(true); setError("");
    try { if (inicio && fim && inicio > fim) throw new Error("A data inicial deve ser anterior à data final."); setData(await api.mapaAviacao(inicio, fim)); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void carregar(); }, []);
  const fazendas = useMemo(() => {
    const values = new Map<number, string>();
    for (const voo of data?.voos ?? []) for (const feature of voo.features) for (const t of feature.properties.talhoes ?? []) values.set(t.codFazenda, t.fazenda || `Fazenda ${t.codFazenda}`);
    return [...values].sort((a,b) => a[1].localeCompare(b[1], "pt-BR"));
  }, [data]);
  const relatorio = useMemo(() => data && aba === "relatorio" ? montarRelatorioAviacao(data, fazendasSelecionadas) : [], [data, fazendasSelecionadas, aba]);
  const gruposRelatorio = useMemo(() => agruparAplicacoesPorFazenda(relatorio), [relatorio]);
  const totalRelatorio = useMemo(() => totalAreaAplicacoes(relatorio), [relatorio]);
  useEffect(() => { if (aba === "mapa") setTimeout(() => map.current?.invalidateSize(), 0); }, [aba]);
  useEffect(() => {
    if (!canvas.current) return;
    const instance = L.map(canvas.current).setView([-9.8, -36.05], 11);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Esri · OpenStreetMap" }).addTo(instance);
    map.current = instance;
    return () => { instance.remove(); map.current = null; };
  }, []);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !data) return;
    layers.current?.remove();
    const group = L.layerGroup().addTo(instance); layers.current = group;
    const selected = fazendasSelecionadas;
    const farms = { ...data.geojson, features: data.geojson.features.filter((f) => {
      const p = f.properties; const code = Number(p.Cod_fazend ?? p.cod_fazend ?? p.cod_fazenda);
      return Number.isFinite(code) && code > 0 && (!selected.size || selected.has(code));
    }) };
    const base = L.geoJSON(farms as GeoJsonObject, { style: { color: "#30080a", weight: 1, fillColor: "#e43638", fillOpacity: 0.58 } }).addTo(group);
    const bounds = L.latLngBounds([]);
    for (const voo of data.voos) {
      const applies = voo.features.filter((f) => f.properties.tipo === "aplicacao" && (!selected.size || f.properties.talhoes.some((t) => selected.has(t.codFazenda))));
      const flight = selected.size && !applies.length ? [] : voo.features.filter((f) => f.properties.tipo === "trajeto");
      for (const f of [...applies, ...flight]) {
        const layer = L.geoJSON(f as GeoJsonObject, { style: f.properties.tipo === "trajeto" ? { color: "#fff", weight: 1.5, opacity: 0.9 } : { color: "#f4df27", weight: 1, fillColor: "#e6d31c", fillOpacity: 0.8 } }).addTo(group);
        if (f.properties.tipo === "aplicacao") {
          const div = document.createElement("div");
          div.textContent = `${f.properties.nome} · ${f.properties.talhoes.length ? f.properties.talhoes.filter((t) => !selected.size || selected.has(t.codFazenda)).map((t) => `${t.fazenda || "Fazenda"} (${t.codFazenda}) — talhão ${t.codTalhao}: ${t.data.split("-").reverse().join("/")} · ${t.servico || "Serviço não informado"}`).join("; ") : `Talhão não identificado · data do voo: ${voo.data.split("-").reverse().join("/")}`}`;
          layer.bindPopup(div);
        }
        const b = layer.getBounds(); if (b.isValid()) bounds.extend(b);
      }
    }
    if (!bounds.isValid() && base.getBounds().isValid()) bounds.extend(base.getBounds());
    if (bounds.isValid()) instance.fitBounds(bounds, { padding: [24, 24], maxZoom: 16 });
    setTimeout(() => instance.invalidateSize(), 100);
    return () => { group.remove(); layers.current = null; };
  }, [data, fazendasSelecionadas]);
  const voosVisiveis = data?.voos.filter((voo) => !fazendasSelecionadas.size || voo.talhoes.some((t) => fazendasSelecionadas.has(t.codFazenda))) ?? [];
  const count = voosVisiveis.reduce((sum, voo) => sum + voo.features.filter((f) => f.properties.tipo === "aplicacao" && (!fazendasSelecionadas.size || f.properties.talhoes.some((t) => fazendasSelecionadas.has(t.codFazenda)))).length, 0);
  const linhaRelatorio = (row: AplicacaoAnalitica) => <tr key={`${row.vooId}-${row.codFazenda}-${row.codTalhao}`}><td>{row.data.split("-").reverse().join("/")}</td><td>{row.servico || "Não informado"}</td><td>{row.codFazenda == null ? "Não identificada" : `${row.fazenda || "Fazenda"} (${row.codFazenda})`}</td><td>{row.codTalhao ?? "Não identificado"}</td><td>{row.areaHa == null ? "Não disponível" : row.areaHa.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td></tr>;
  const textoTotal = (total: { areaTotalHa: number | null; areasIndisponiveis: number }) => total.areaTotalHa == null
    ? "Não disponível"
    : `${total.areaTotalHa.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha${total.areasIndisponiveis ? " (parcial)" : ""}`;
  return <section className="aviacao-map-panel">
    <div className="aviacao-toolbar"><div><h3>Aplicação aérea</h3><p>Voos e faixas aplicadas sobre os talhões cadastrados.</p></div>
      <label>De<input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label><label>Até<input type="date" value={fim} onChange={(e) => setFim(e.target.value)} /></label>
      <details className="aviacao-fazendas-filter"><summary>Fazendas: {fazendasSelecionadas.size ? `${fazendasSelecionadas.size} selecionada(s)` : "Todas"}</summary><div className="aviacao-fazendas-options">
        <button type="button" className="btn" onClick={() => setFazendasSelecionadas(new Set())}>Todas as fazendas</button>
        {fazendas.map(([codigo, nome]) => <label key={codigo}><input type="checkbox" checked={fazendasSelecionadas.has(codigo)} onChange={() => setFazendasSelecionadas((atual) => { const proxima = new Set(atual); if (proxima.has(codigo)) proxima.delete(codigo); else proxima.add(codigo); return proxima; })} />{nome} ({codigo})</label>)}
        {!fazendas.length ? <p>Nenhuma fazenda disponível no período.</p> : null}
      </div></details>
      <ConsultaButton className="btn primary" loading={loading} onClick={() => void carregar()}>{loading ? "Consultando…" : "Consultar"}</ConsultaButton></div>
    {error ? <p className="aviacao-error" role="alert">{error}</p> : null}
    <div className="aviacao-tabs" role="tablist" aria-label="Visualizações de aplicação aérea">
      <button type="button" role="tab" aria-selected={aba === "mapa"} className={`btn${aba === "mapa" ? " primary" : ""}`} onClick={() => setAba("mapa")}>Mapa</button>
      <button type="button" role="tab" aria-selected={aba === "relatorio"} className={`btn${aba === "relatorio" ? " primary" : ""}`} onClick={() => setAba("relatorio")}>Relatório analítico</button>
    </div>
    <div hidden={aba !== "mapa"}>
    <div className="aviacao-legend"><span><i className="aviacao-key-farm" />Talhões</span><span><i className="aviacao-key-spray" />Aplicação</span><span><i className="aviacao-key-flight" />Trajeto</span><strong>{voosVisiveis.length} voo(s) · {count} faixa(s)</strong></div>
    <div ref={canvas} className="aviacao-map" aria-label="Mapa de aplicação aérea" />
    {data && !data.voos.length ? <p className="aviacao-empty">Nenhum voo importado no período. Importe arquivos em Gestão de colheita.</p> : null}
    {voosVisiveis.length ? <details className="aviacao-voos"><summary>Voos importados no período</summary><ul>{voosVisiveis.map((voo) => {
      const aplicacoes = voo.features.filter((f) => f.properties.tipo === "aplicacao" && (!fazendasSelecionadas.size || f.properties.talhoes.some((t) => fazendasSelecionadas.has(t.codFazenda))));
      const semTalhao = aplicacoes.filter((f) => !f.properties.talhoes.length).length;
      return <li key={voo.id}><strong>{voo.arquivo}</strong> · {aplicacoes.length} faixas{semTalhao ? ` · ${semTalhao} sem talhão identificado` : ""}<ul>{voo.talhoes.filter((t) => !fazendasSelecionadas.size || fazendasSelecionadas.has(t.codFazenda)).map((t) => <li key={`${t.codFazenda}-${t.codTalhao}`}>{t.fazenda || "Fazenda"} ({t.codFazenda}) — talhão {t.codTalhao} · {t.data.split("-").reverse().join("/")} · {t.servico || "Serviço não informado"}</li>)}</ul></li>;
    })}</ul></details> : null}
    </div>
    {aba === "relatorio" ? <section className="aviacao-report">
      <h4>Relatório analítico de aplicações</h4>
      <label className="aviacao-report-group"><input type="checkbox" checked={agruparFazenda} onChange={(e) => setAgruparFazenda(e.target.checked)} /> Agrupar por fazenda</label>
      <p>Área aplicada estimada em hectares, calculada pela sobreposição das faixas com cada talhão. Faixas sobrepostas do mesmo voo são contadas uma vez. Os totais somam as aplicações, inclusive voos em datas diferentes. Áreas indisponíveis não entram na soma.</p>
      {relatorio.length ? <div className="aviacao-report-wrap"><table>
        <thead>{agruparFazenda ? <tr><th>Serviço</th><th>Fazenda</th><th>Área aplicada (ha)</th></tr> : <tr><th>Data</th><th>Serviço</th><th>Fazenda</th><th>Talhão</th><th>Área aplicada (ha)</th></tr>}</thead>
        <tbody>{agruparFazenda ? gruposRelatorio.map((grupo) => <Fragment key={grupo.codigo ?? "sem-fazenda"}>
          {agruparAplicacoesPorServico(grupo.linhas).map((servico) => <tr key={servico.servico}><td>{servico.servico}</td><td>{grupo.nome}</td><td>{textoTotal(servico)}{servico.areasIndisponiveis ? ` · ${servico.areasIndisponiveis} indisponível(is)` : ""}</td></tr>)}
          <tr className="aviacao-report-group-row"><th colSpan={2}>Total — {grupo.nome}{grupo.areasIndisponiveis ? ` · ${grupo.areasIndisponiveis} área(s) indisponível(is)` : ""}</th><th>{textoTotal(grupo)}</th></tr>
        </Fragment>) : relatorio.map(linhaRelatorio)}</tbody>
        {agruparFazenda ? <tfoot><tr className="aviacao-report-total"><th colSpan={2}>Total geral{totalRelatorio.areasIndisponiveis ? ` · ${totalRelatorio.areasIndisponiveis} área(s) indisponível(is)` : ""}</th><th>{textoTotal(totalRelatorio)}</th></tr></tfoot> : null}
      </table></div> : <p>Nenhuma aplicação com talhão identificado para os filtros selecionados.</p>}
    </section> : null}
  </section>;
}
