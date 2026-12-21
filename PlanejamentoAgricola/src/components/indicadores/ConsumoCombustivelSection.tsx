import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type IndicadoresColheitaProducaoData, type IndicadoresProducaoLinha } from "../../api";
import { CopyVisualButton, CopyableKpis } from "../CopyVisualButton";
import { QualidadeEquipamentoFilter } from "./QualidadeEquipamentoFilter";
import { MapaConsumoCombustivel } from "./MapaConsumoCombustivel";
import { RelatorioAnaliticoCombustivel } from "./RelatorioAnaliticoCombustivel";
import { readMetaCtt } from "../../lib/metas-locais";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  LineController,
  BarElement,
  BarController,
  Tooltip,
  Legend,
  ChartDataLabels,
);

const META = {
  colhedoraLtTon: 1.1,
  tratorLtTon: 0.6,
  tratorLtHr: 8,
  caminhaoKmLt: 1.3,
  caminhaoLtTon: 1.1,
} as const;

const COR_AZUL = "#3b82f6";
const COR_VERDE = "#22c55e";
const COR_LARANJA = "#f59e0b";
const COR_VERMELHA = "#ef4444";

function fmt2(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function fmt0(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(n);
}

function formatarDataConsumo(iso: string) {
  const partes = iso.split("-");
  return partes.length === 3 ? partes.reverse().join("/") : iso;
}

function fmtMeta(n: number) {
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
}

function labelEquipamento(row: IndicadoresProducaoLinha) {
  if (row.codEquipamento != null && Number.isFinite(row.codEquipamento) && row.codEquipamento > 0) {
    return String(row.codEquipamento);
  }
  return row.equipTag?.trim() || "—";
}

type GrupoKind = "colhedora" | "trator" | "caminhao";
type ContextoConsumo={titulo:string;selecionados:number[];semana?:{inicio:string;fim:string}};
type EventoAtualizarConsumo=CustomEvent<{contexto:string;concluir:()=>void;falhar:(erro:string)=>void}>;
function lerContextoConsumo(evento:Event):ContextoConsumo|null {
  try {return JSON.parse((evento as EventoAtualizarConsumo).detail.contexto) as ContextoConsumo;}
  catch {return null;}
}

function resumoTonMaquinaDia(
  kind: GrupoKind,
  linhas: IndicadoresProducaoLinha[],
  totais: IndicadoresProducaoLinha | null,
  dias: number,
) {
  const maquinas =
    kind === "caminhao"
      ? linhas.filter((row) => (row.toneladaColhida ?? 0) > 0).length
      : linhas.filter((row) => (row.hrsMotor ?? 0) > 0).length;
  const toneladas = totais?.toneladaColhida ?? 0;
  const valor =
    maquinas > 0 && dias > 0 && toneladas > 0 ? Math.round((toneladas / dias / maquinas) * 100) / 100 : null;
  return {
    valor,
    toneladas,
    maquinas,
    dias,
    criterio: kind === "caminhao" ? "caminhões com tonelada de cana" : "máquinas com horas motor",
  };
}

function GraficoConsumoColhedoras({ linhas, unidade, meta, metaHora }: { linhas: IndicadoresProducaoLinha[]; unidade: "L/t" | "L/h" | "km/L"; meta: number; metaHora?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current || !linhas.length) return;
    const porTon = unidade === "L/t";
    const metaLinha = porTon ? meta : unidade === "L/h" ? metaHora : undefined;
    const valores = linhas.map(r => porTon ? r.ltTon : unidade === "km/L" ? r.kmLt : r.ltHr);
    const chart = new ChartJS(ref.current, {
      type: "bar",
      data: { labels: linhas.map(labelEquipamento), datasets: [
        { type: "bar", label: unidade, data: valores, borderRadius: 4, maxBarThickness: 42,
          backgroundColor: valores.map(v => porTon ? (v != null && v <= meta ? COR_VERDE : COR_LARANJA) : COR_AZUL) },
        ...(metaLinha != null ? [{ type: "line" as const, label: `Meta: ${fmt2(metaLinha)} ${unidade}`,
          data: linhas.map(() => metaLinha), borderColor: COR_VERMELHA, borderDash: [5, 4],
          borderWidth: 2, pointRadius: 0, datalabels: { display: false } }] : []),
      ] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        layout: { padding: { top: 20, right: 8 } },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmt2(c.parsed.y)}` } },
          datalabels: { display: c => c.dataset.type !== "line", anchor: "end", align: "end", offset: 2,
            color: "#243b53", font: { size: 11, weight: "bold" },
            formatter: (v: number | null) => v == null ? "" : fmt2(v) },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#475569", maxRotation: 0, autoSkip: true } },
          y: { beginAtZero: true, grace: "18%", ticks: { color: "#64748b", maxTicksLimit: 5 }, grid: { color: "rgba(100,116,139,.14)" } },
        },
      },
    });
    return () => chart.destroy();
  }, [linhas, unidade, meta, metaHora]);
  return <article className="consumo-colhedoras-chart">
    <h5>{unidade === "km/L" ? "Rendimento" : `Consumo por ${unidade === "L/t" ? "tonelada" : "hora"}`} ({unidade})</h5>
    {linhas.length ? <div className="consumo-colhedoras-scroll"><div className="consumo-colhedoras-plot" style={{ minWidth: Math.max(220, linhas.length * 48) }}><canvas ref={ref} /></div></div> : <p>Sem equipamentos no período.</p>}
    {unidade === "L/t" && <div className="consumo-colhedoras-legend"><span>● Dentro da meta</span><span>● Acima da meta</span><span>┄ Meta {fmt2(meta)} L/t</span></div>}
    {unidade === "L/h" && metaHora != null && <div className="consumo-colhedoras-legend"><span className="consumo-meta-hora">┄ Meta {fmt2(metaHora)} L/h</span></div>}
  </article>;
}

function money2(n: number) {
  return Math.round((n || 0) * 100) / 100;
}

function totaisDasLinhas(kind: GrupoKind, linhas: IndicadoresProducaoLinha[]): IndicadoresProducaoLinha | null {
  if (!linhas.length) return null;
  const toneladas = linhas.reduce((acc, row) => acc + row.toneladaColhida, 0);
  const litros = linhas.reduce((acc, row) => acc + row.litrosCombustivel, 0);
  const valor = linhas.reduce((acc, row) => acc + (row.custoCombustivel ?? 0), 0);
  const horas = linhas.reduce((acc, row) => acc + row.hrsMotor, 0);
  const km = linhas.reduce((acc, row) => acc + (row.kmRodados ?? 0), 0);
  return {
    equipTag: "Total",
    codEquipamento: 0,
    toneladaColhida: money2(toneladas),
    litrosCombustivel: money2(litros),
    hrsMotor: money2(horas),
    hrsElevador: null,
    kmRodados: kind === "caminhao" ? money2(km) : null,
    ltTon: toneladas > 0 ? money2(litros / toneladas) : null,
    ltHr: null,
    tonHrMotor: null,
    tonHrElevador: null,
    tonDia: null,
    kmLt: null,
    tonViagem: null,
    mediaDiaria: null,
    custoCombustivel: money2(valor),
    rsTon: toneladas > 0 ? money2(valor / toneladas) : null,
    parado: false,
    viagens: null,
  };
}

function ConsumoGrupo({
  title,
  kind,
  linhas,
  totais,
  dias,
  comparacao,
  periodoBase,
  acumulado,
}: {
  title: string;
  kind: GrupoKind;
  linhas: IndicadoresProducaoLinha[];
  totais: IndicadoresProducaoLinha | null;
  dias: number;
  periodoBase: { inicio: string; fim: string };
  acumulado?: { linhas: IndicadoresProducaoLinha[]; totais: IndicadoresProducaoLinha | null; inicio: string; fim: string; dias: number };
  comparacao?: { linhas: IndicadoresProducaoLinha[]; totais: IndicadoresProducaoLinha | null; inicio: string; fim: string; dias: number };
}) {
  const painelColhedorasRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  useEffect(()=>{
    const restaurar=(e:Event)=>{
      const contexto=lerContextoConsumo(e);
      if(contexto?.titulo===title && Array.isArray(contexto.selecionados))
        setSelected(new Set(contexto.selecionados.filter(Number.isFinite)));
    };
    window.addEventListener("agro:atualizar-consumo",restaurar);
    window.addEventListener("agro:restaurar-selecao-consumo",restaurar);
    return ()=>{
      window.removeEventListener("agro:atualizar-consumo",restaurar);
      window.removeEventListener("agro:restaurar-selecao-consumo",restaurar);
    };
  },[title]);
  const opcoes = useMemo(
    () =>
      linhas
        .map((row) => ({ codEquipamento: row.codEquipamento, label: labelEquipamento(row) }))
        .sort((a, b) => a.label.localeCompare(b.label, "pt-BR", { numeric: true })),
    [linhas],
  );
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev;
      const validos = new Set(linhas.map((row) => row.codEquipamento));
      const next = new Set([...prev].filter((cod) => validos.has(cod)));
      if (next.size === prev.size) return prev;
      return !next.size || next.size === validos.size ? new Set() : next;
    });
  }, [linhas]);
  const visiveis = useMemo(() => {
    if (!selected.size) return linhas;
    return linhas.filter((row) => selected.has(row.codEquipamento));
  }, [linhas, selected]);
  const totaisVisiveis = selected.size ? totaisDasLinhas(kind, visiveis) : totais;
  const tonDia = resumoTonMaquinaDia(kind, visiveis, totaisVisiveis, dias);
  const linhasComparadas = comparacao?.linhas.filter(r => !selected.size || selected.has(r.codEquipamento)) ?? [];
  const totaisComparados = comparacao ? (selected.size ? totaisDasLinhas(kind, linhasComparadas) : comparacao.totais) : null;
  const tonDiaComparada = comparacao ? resumoTonMaquinaDia(kind, linhasComparadas, totaisComparados, comparacao.dias) : null;
  const linhasSafra = acumulado?.linhas.filter(r => !selected.size || selected.has(r.codEquipamento)) ?? [];
  const totaisSafra = acumulado ? (selected.size ? totaisDasLinhas(kind, linhasSafra) : acumulado.totais) : null;
  const tonDiaSafra = acumulado ? resumoTonMaquinaDia(kind, linhasSafra, totaisSafra, acumulado.dias) : null;
  {
    const meta = kind === "colhedora" ? META.colhedoraLtTon : kind === "trator" ? META.tratorLtTon : META.caminhaoLtTon;
    const metaHora = kind === "caminhao" ? undefined : readMetaCtt(kind, "dieselHr", kind === "colhedora" ? 35 : META.tratorLtHr);
    const avaliadas = visiveis.filter(r => r.ltTon != null && Number.isFinite(r.ltTon) && r.ltTon >= 0);
    const dentro = avaliadas.filter(r => r.ltTon! <= meta).length;
    const percentual = avaliadas.length ? dentro / avaliadas.length * 100 : null;
    const geral = totaisVisiveis?.ltTon;
    const variacao = geral != null && Number.isFinite(geral) ? (geral / meta - 1) * 100 : null;
    const cards = [
      { nome: "Toneladas por máquina/dia", valor: fmt2(tonDia.valor), detalhe: "t/máquina/dia", icone: "M3 18h18M5 15l4-5 4 3 6-9" },
      { nome: kind === "caminhao" ? "Quilômetros rodados" : "Horas rodadas", valor: fmt0(kind === "caminhao" ? totaisVisiveis?.kmRodados : totaisVisiveis?.hrsMotor), detalhe: kind === "caminhao" ? "Distância (km)" : "Horas de motor", icone: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2" },
      { nome: "Litros por tonelada", valor: fmt2(geral), detalhe: "L/t", icone: "M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13Z" },
      { nome: "Custo por tonelada", valor: fmt2(totaisVisiveis?.rsTon), detalhe: "R$/t", icone: "M12 2v20M17 6H9a4 4 0 0 0 0 8h6a3 3 0 0 1 0 6H6" },
    ];
    const dadosExportacao = comparacao ? {
      titulo: title, meta, metaHora, unidadeSecundaria: kind === "caminhao" ? "km/L" : "L/h",
      periodos: [
        { ...periodoBase, indicadores: [tonDia.valor, kind === "caminhao" ? totaisVisiveis?.kmRodados : totaisVisiveis?.hrsMotor, geral, totaisVisiveis?.rsTon],
          equipamentos: visiveis.map(r => ({ codigo: labelEquipamento(r), tonelada: r.ltTon, secundario: kind === "caminhao" ? r.kmLt : r.ltHr })) },
        { inicio: comparacao.inicio, fim: comparacao.fim, indicadores: [tonDiaComparada?.valor, kind === "caminhao" ? totaisComparados?.kmRodados : totaisComparados?.hrsMotor, totaisComparados?.ltTon, totaisComparados?.rsTon],
          equipamentos: linhasComparadas.map(r => ({ codigo: labelEquipamento(r), tonelada: r.ltTon, secundario: kind === "caminhao" ? r.kmLt : r.ltHr })) },
        ...(acumulado ? [{ inicio: acumulado.inicio, fim: acumulado.fim, indicadores: [tonDiaSafra?.valor, kind === "caminhao" ? totaisSafra?.kmRodados : totaisSafra?.hrsMotor, totaisSafra?.ltTon, totaisSafra?.rsTon],
          equipamentos: linhasSafra.map(r => ({ codigo: labelEquipamento(r), tonelada: r.ltTon, secundario: kind === "caminhao" ? r.kmLt : r.ltHr })) }] : []),
      ],
    } : undefined;
    return <section className="consumo-grupo consumo-colhedoras" data-presentation-whole data-presentation-visual={title} data-copy-title={title}
      data-presentation-contexto={JSON.stringify({titulo:title,selecionados:[...selected],semana:comparacao?periodoBase:undefined})}
      data-consumo-exportacao={dadosExportacao ? JSON.stringify(dadosExportacao) : undefined}>
      <header className="consumo-grupo-head">
        <div className="consumo-equip-filter no-print"><QualidadeEquipamentoFilter opcoes={opcoes} selected={selected} onChange={setSelected} /></div>
        <h4>{title}</h4>
        <CopyVisualButton targetRef={painelColhedorasRef} />
      </header>
      <div className="consumo-colhedoras-body" ref={painelColhedorasRef} data-copy-title={title}>
        <CopyableKpis className="consumo-colhedoras-kpis" title={title}>
          {cards.map(c => <article className="consumo-colhedoras-kpi" key={c.nome}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={c.icone} /></svg>
            <div><strong>{c.valor}</strong><span>{c.nome}</span><small>{c.detalhe}</small></div>
          </article>)}
        </CopyableKpis>
        <div className="consumo-colhedoras-charts">
          <GraficoConsumoColhedoras linhas={visiveis} unidade="L/t" meta={meta} />
          <GraficoConsumoColhedoras linhas={visiveis} unidade={kind === "caminhao" ? "km/L" : "L/h"} meta={meta} metaHora={metaHora} />
        </div>
        {comparacao && <section className="consumo-colhedoras-comparacao">
          <h5>Mês até o fim da semana · {formatarDataConsumo(comparacao.inicio)} a {formatarDataConsumo(comparacao.fim)}</h5>
          <div className="consumo-colhedoras-kpis">
            {[
              ["Toneladas por máquina/dia", fmt2(tonDiaComparada?.valor)],
              [kind === "caminhao" ? "Quilômetros rodados" : "Horas rodadas", fmt0(kind === "caminhao" ? totaisComparados?.kmRodados : totaisComparados?.hrsMotor)],
              ["Litros por tonelada (L/t)", fmt2(totaisComparados?.ltTon)],
              ["Custo por tonelada (R$/t)", fmt2(totaisComparados?.rsTon)],
            ].map(([nome,valor]) => <article className="consumo-colhedoras-kpi" key={nome}><div><strong>{valor}</strong><span>{nome}</span></div></article>)}
          </div>
          <div className="consumo-colhedoras-charts">
            <GraficoConsumoColhedoras linhas={linhasComparadas} unidade="L/t" meta={meta} />
            <GraficoConsumoColhedoras linhas={linhasComparadas} unidade={kind === "caminhao" ? "km/L" : "L/h"} meta={meta} metaHora={metaHora} />
          </div>
        </section>}
        {acumulado && <section className="consumo-colhedoras-comparacao">
          <h5>Acumulado da safra · {formatarDataConsumo(acumulado.inicio)} a {formatarDataConsumo(acumulado.fim)}</h5>
          <div className="consumo-colhedoras-kpis">
            {[
              ["Toneladas por máquina/dia", fmt2(tonDiaSafra?.valor)],
              [kind === "caminhao" ? "Quilômetros rodados" : "Horas rodadas", fmt0(kind === "caminhao" ? totaisSafra?.kmRodados : totaisSafra?.hrsMotor)],
              ["Litros por tonelada (L/t)", fmt2(totaisSafra?.ltTon)],
              ["Custo por tonelada (R$/t)", fmt2(totaisSafra?.rsTon)],
            ].map(([nome,valor]) => <article className="consumo-colhedoras-kpi" key={nome}><div><strong>{valor}</strong><span>{nome}</span></div></article>)}
          </div>
          <div className="consumo-colhedoras-charts">
            <GraficoConsumoColhedoras linhas={linhasSafra} unidade="L/t" meta={meta} />
            <GraficoConsumoColhedoras linhas={linhasSafra} unidade={kind === "caminhao" ? "km/L" : "L/h"} meta={meta} metaHora={metaHora} />
          </div>
        </section>}
        <section className="consumo-colhedoras-resumo">
          <h5>Desempenho em relação à meta de consumo</h5>
          <div className="consumo-colhedoras-resumo-grid">
            <div><span>Variação do consumo geral</span><strong className={variacao == null ? "" : variacao <= 0 ? "is-good" : "is-bad"}>{variacao == null ? "—" : `${variacao > 0 ? "+" : ""}${fmt2(variacao)}%`}</strong><small>Meta: {fmt2(meta)} L/t</small></div>
            <div><span>Equipamentos dentro da meta</span><strong>{percentual == null ? "—" : `${dentro} de ${avaliadas.length}`}</strong>
              <div className="consumo-colhedoras-progress" role="progressbar" aria-label="Equipamentos dentro da meta" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentual ?? undefined}><i style={{width: `${percentual ?? 0}%`}} /></div>
              <small>{percentual == null ? "Sem dados de consumo" : `${fmt2(percentual)}% dos equipamentos avaliados`}</small>
            </div>
          </div>
        </section>
      </div>
    </section>;
  }

}

export function ConsumoCombustivelSection({ data, dataInicio, dataFim }: { data: IndicadoresColheitaProducaoData | null; dataInicio: string; dataFim: string }) {
  const dias = Math.max(1, data?.filtros.dias || 1);
  const [subAba, setSubAba] = useState<"painel" | "mapa" | "analitico">("painel");
  const [aberto, setAberto] = useState(false);
  const [semana, setSemana] = useState({ inicio: dataInicio, fim: dataFim });
  const [comparado, setComparado] = useState<{ semanaData: IndicadoresColheitaProducaoData; semana: {inicio: string; fim: string}; mesData: IndicadoresColheitaProducaoData; mesInicio: string; safraData: IndicadoresColheitaProducaoData; safraInicio: string } | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState("");
  const requisicao = useRef(0);
  useEffect(() => {
    requisicao.current++;
    setSemana({ inicio: dataInicio, fim: dataFim });
    setComparado(null); setCarregando(false); setErro("");
  }, [dataInicio, dataFim]);
  async function consultarComparacao(semanaAlvo=semana,atualizacao=false) {
    const semana=semanaAlvo;
    if (!semana.inicio || !semana.fim || semana.inicio > semana.fim) {
      setErro("Informe um período de comparação válido."); return;
    }
    const id = ++requisicao.current;
    setCarregando(true); setErro(""); setComparado(null);
    try {
      const mesInicio = semana.fim.slice(0, 7) + "-01";
      const ano = Number(semana.fim.slice(0, 4));
      const mes = Number(semana.fim.slice(5, 7));
      const safraInicio = `${mes >= 9 ? ano : ano - 1}-09-01`;
      const consultar = (inicio: string, fim: string) => api.indicadoresColheitaProducao({ dataInicio: inicio, dataFim: fim, refDate: fim });
      const consultaMes = consultar(mesInicio, semana.fim);
      const [semanaData, mesData, safraData] = await Promise.all([
        !atualizacao && data && semana.inicio === dataInicio && semana.fim === dataFim ? Promise.resolve(data) : consultar(semana.inicio, semana.fim),
        consultaMes,
        safraInicio === mesInicio ? consultaMes : consultar(safraInicio, semana.fim),
      ]);
      if (id === requisicao.current) setComparado({ semanaData, semana, mesData, mesInicio, safraData, safraInicio });
    } catch (e) {
      if (id === requisicao.current) setErro(e instanceof Error ? e.message : "Não foi possível consultar o período.");
      if(atualizacao) throw e;
    } finally { if (id === requisicao.current) setCarregando(false); }
  }
  useEffect(()=>{
    const atualizar=(e:Event)=>{
      const evento=e as EventoAtualizarConsumo, contexto=lerContextoConsumo(e);
      if(!contexto) {evento.detail.falhar("Filtros de consumo inválidos.");return;}
      const concluir=()=>{
        window.setTimeout(()=>{
          window.dispatchEvent(new CustomEvent("agro:restaurar-selecao-consumo",{detail:evento.detail}));
          evento.detail.concluir();
        },200);
      };
      if(!contexto.semana) {concluir();return;}
      const alvo=contexto.semana;
      setAberto(true);setSemana(alvo);
      void consultarComparacao(alvo,true).then(concluir)
        .catch(err=>evento.detail.falhar(err instanceof Error?err.message:"Falha na comparação."));
    };
    window.addEventListener("agro:atualizar-consumo",atualizar);
    return ()=>window.removeEventListener("agro:atualizar-consumo",atualizar);
  });
  const propsComparacao = (kind: GrupoKind) => comparado ? {
    ...comparado.mesData.tabelas[kind], inicio: comparado.mesInicio, fim: comparado.semana.fim,
    dias: Math.max(1, comparado.mesData.filtros.dias || 1),
  } : undefined;
  const propsAcumulado = (kind: GrupoKind) => comparado ? {
    ...comparado.safraData.tabelas[kind], inicio: comparado.safraInicio, fim: comparado.semana.fim,
    dias: Math.max(1, comparado.safraData.filtros.dias || 1),
  } : undefined;
  const base = comparado?.semanaData ?? data;
  const basePeriodo = comparado?.semana ?? { inicio: dataInicio, fim: dataFim };
  const diasBase = Math.max(1, base?.filtros.dias || dias);
  return (
    <div className="consumo-dash">
      <nav className="consumo-subtabs no-print" aria-label="Visualizações de consumo de combustível">
        <button type="button" className={subAba === "painel" ? "is-active" : ""} onClick={() => setSubAba("painel")}>Painel por equipamento</button>
        <button type="button" className={subAba === "mapa" ? "is-active" : ""} onClick={() => setSubAba("mapa")}>Mapa de consumo</button>
        <button type="button" className={subAba === "analitico" ? "is-active" : ""} onClick={() => setSubAba("analitico")}>Relatório analítico</button>
      </nav>
      {subAba === "painel" && <section className="consumo-comparar no-print">
        <button type="button" className="btn consumo-comparar-icone" aria-expanded={aberto}
          title={aberto ? "Fechar comparação" : "Comparar períodos"} aria-label={aberto ? "Fechar comparação" : "Comparar períodos"} onClick={() => {
          if (aberto) { requisicao.current++; setCarregando(false); setComparado(null); setErro(""); }
          setAberto(!aberto);
        }}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 20h18M6 16v-5h3v5M11 16V5h3v11M16 16V8h3v8" />
        </svg></button>
        {aberto && <div className="consumo-comparar-filtros">
          <strong>Semana de referência</strong>
          <label>Início da semana <input type="date" value={semana.inicio} onChange={e => setSemana(p => ({ ...p, inicio: e.target.value }))} /></label>
          <label>Fim da semana <input type="date" value={semana.fim} onChange={e => setSemana(p => ({ ...p, fim: e.target.value }))} /></label>
          <button type="button" className="btn primary" disabled={carregando} onClick={() => void consultarComparacao()}>{carregando ? "Consultando…" : "Consultar períodos"}</button>
          {erro && <span role="alert">{erro}</span>}
        </div>}
      </section>}
      {subAba === "analitico" ? <RelatorioAnaliticoCombustivel linhas={data?.consumoAnalitico ?? []} /> : subAba === "mapa" ? <MapaConsumoCombustivel dataInicio={dataInicio} dataFim={dataFim} /> : !base ? <p className="lead">Consulte o período para ver o painel de combustível. O mapa possui consulta própria.</p> : <>
      <ConsumoGrupo
        title="COLHEDEIRA DE CANA"
        kind="colhedora"
        linhas={base.tabelas.colhedora.linhas}
        totais={base.tabelas.colhedora.totais}
        dias={diasBase}
        periodoBase={basePeriodo}
        comparacao={propsComparacao("colhedora")}
        acumulado={propsAcumulado("colhedora")}
      />
      <ConsumoGrupo
        title="TRATORES DE TRANSBORDOS"
        kind="trator"
        linhas={base.tabelas.trator.linhas}
        totais={base.tabelas.trator.totais}
        dias={diasBase}
        periodoBase={basePeriodo}
        comparacao={propsComparacao("trator")}
        acumulado={propsAcumulado("trator")}
      />
      <ConsumoGrupo
        title="CAMINHÕES CANAVIEIROS"
        kind="caminhao"
        linhas={base.tabelas.caminhao.linhas}
        totais={base.tabelas.caminhao.totais}
        dias={diasBase}
        periodoBase={basePeriodo}
        comparacao={propsComparacao("caminhao")}
        acumulado={propsAcumulado("caminhao")}
      />
      </>}
    </div>
  );
}
