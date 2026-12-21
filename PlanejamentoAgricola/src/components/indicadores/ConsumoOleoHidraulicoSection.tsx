import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  DoughnutController,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api";
import {
  META_OLEO_HIDRAULICO_LT_TON,
  oleoLtTon,
  type ConsumoOleoHidraulicoData,
  type ConsumoOleoMes,
} from "../../lib/consumo-oleo-hidraulico";
import { CopyGroupBar, CopyGroupCheckbox, CopyVisualButton } from "../CopyVisualButton";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  LineElement,
  LineController,
  PointElement,
  ArcElement,
  DoughnutController,
  Tooltip,
  Legend,
  ChartDataLabels,
);

const SAFRA_COLORS = ["#9ca3af", "#f5c542", "#3b82f6"];
const MES_COLORS = ["#3b82f6", "#f97316", "#9ca3af", "#eab308", "#2563eb", "#22c55e", "#1d4ed8"];
const DONUT_COLORS = ["#3b82f6", "#22c55e", "#f59e0b", "#ef4444", "#8b5cf6", "#14b8a6"];

type OleoView = "dashboard" | "comparativo" | "mensal" | "sintetico";

function fmt1(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
}

function fmt2(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function fmt3(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n);
}

function fmt0(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 }).format(n);
}

function periodoSafra(safra: { dataInicio: string; dataFim: string }) {
  const formatar = (iso: string) => iso.split("-").reverse().join("/");
  return `${formatar(safra.dataInicio)} a ${formatar(safra.dataFim)}`;
}

function OleoCopyable({
  className,
  title,
  children,
}: {
  className?: string;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  return (
    <section ref={ref} className={className} data-copy-root data-copy-title={title}>
      <div className="oleo-hid-copy-head no-print">
        <CopyGroupCheckbox />
        <CopyVisualButton targetRef={ref} />
      </div>
      {children}
    </section>
  );
}

function OleoKpi({ title, value }: { title: string; value: string }) {
  const ref = useRef<HTMLElement>(null);
  return (
    <article ref={ref} className="oleo-hid-kpi-copyable" data-copy-root data-copy-title={title}>
      <div className="oleo-hid-copy-head no-print">
        <CopyGroupCheckbox />
        <CopyVisualButton targetRef={ref} />
      </div>
      <span>{title}</span>
      <strong>{value}</strong>
    </article>
  );
}

function MotivoCharts({ data }: { data: ConsumoOleoHidraulicoData }) {
  const barRef = useRef<HTMLCanvasElement>(null);
  const donutRef = useRef<HTMLCanvasElement>(null);
  const motivos = data.motivos;

  useEffect(() => {
    const canvas = barRef.current;
    if (!canvas) return;
    ChartJS.getChart(canvas)?.destroy();
    if (!motivos.length) return;
    const chart = new ChartJS(canvas, {
      type: "bar",
      data: {
        labels: motivos.map((row) => row.label),
        datasets: [
          {
            type: "bar",
            label: "Soma de Litros",
            data: motivos.map((row) => row.litros),
            backgroundColor: "#3b82f6",
            yAxisID: "y",
            order: 2,
          },
          {
            type: "line",
            label: "Qtde. Remontas",
            data: motivos.map((row) => row.qtdRemontas),
            borderColor: "#94a3b8",
            backgroundColor: "#94a3b8",
            yAxisID: "y1",
            pointRadius: 4,
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } },
          datalabels: {
            color: "#1e293b",
            font: { weight: "bold", size: 11 },
            formatter: (v: number, ctx) => (ctx.datasetIndex === 0 ? fmt1(v) : fmt0(v)),
          },
        },
        scales: {
          y: { beginAtZero: true, title: { display: false }, grid: { color: "#e2e8f0" } },
          y1: { beginAtZero: true, position: "right", grid: { drawOnChartArea: false } },
        },
      },
    });
    return () => chart.destroy();
  }, [motivos]);

  useEffect(() => {
    const canvas = donutRef.current;
    if (!canvas) return;
    ChartJS.getChart(canvas)?.destroy();
    if (!motivos.length) return;
    const total = motivos.reduce((a, r) => a + r.litros, 0) || 1;
    const chart = new ChartJS(canvas, {
      type: "doughnut",
      data: {
        labels: motivos.map((row) => row.label),
        datasets: [
          {
            data: motivos.map((row) => row.litros),
            backgroundColor: motivos.map((_, i) => DONUT_COLORS[i % DONUT_COLORS.length]),
            borderWidth: 2,
            borderColor: "#fff",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "62%",
        plugins: {
          legend: { position: "right", labels: { boxWidth: 12, font: { size: 11 } } },
          datalabels: {
            color: "#fff",
            font: { weight: "bold", size: 11 },
            formatter: (v: number) => `${fmt0((v / total) * 100)}%`,
          },
        },
      },
    });
    return () => chart.destroy();
  }, [motivos]);

  if (!motivos.length) return <p className="lead">Sem consumo de óleo hidráulico no período.</p>;
  return (
    <div className="oleo-hid-charts">
      <OleoCopyable className="oleo-hid-chart" title="Litros e remontas por motivo">
        <h4>Litros e remontas por motivo</h4>
        <div className="oleo-hid-chart-body">
          <canvas ref={barRef} />
        </div>
      </OleoCopyable>
      <OleoCopyable className="oleo-hid-chart oleo-hid-chart-donut" title="Distribuição de litros por motivo">
        <h4>Distribuição de litros por motivo</h4>
        <div className="oleo-hid-chart-body">
          <canvas ref={donutRef} />
        </div>
      </OleoCopyable>
    </div>
  );
}

function ComparativoChart({ data }: { data: ConsumoOleoHidraulicoData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { equipamentos, safras } = data.comparativo;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !equipamentos.length) return;
    ChartJS.getChart(canvas)?.destroy();
    const chart = new ChartJS(canvas, {
      type: "bar",
      data: {
        labels: equipamentos.map(String),
        datasets: safras.map((safra, i) => ({
          label: `${safra.label} (${periodoSafra(safra)}) ${safra.dias} dias ${fmt1(safra.litros)} Lts.`,
          data: safra.porEquipamento.map((row) => row.litros),
          backgroundColor: SAFRA_COLORS[i % SAFRA_COLORS.length],
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 11 } } },
          datalabels: {
            anchor: "end",
            align: "end",
            color: "#1e293b",
            font: { weight: "bold", size: 10 },
            formatter: (v: number) => (v > 0 ? fmt0(v) : ""),
          },
        },
        scales: {
          y: { beginAtZero: true, title: { display: true, text: "Litros" }, grid: { color: "#e2e8f0" } },
        },
      },
    });
    return () => chart.destroy();
  }, [equipamentos, safras]);

  if (!equipamentos.length) return <p className="lead">Sem comparativo de safras no período.</p>;
  return (
    <section data-presentation-whole data-presentation-visual="Comparativo safra — Consumo de óleo hidráulico">
      <OleoCopyable className="oleo-hid-chart oleo-hid-chart-wide" title="CONSUMO ÓLEO HIDRAULICO LT - COLHEDORAS">
        <h4>CONSUMO ÓLEO HIDRAULICO LT - COLHEDORAS</h4>
        <p>Comparativo safra — setembro a agosto</p>
        <div className="oleo-hid-chart-body">
          <canvas ref={canvasRef} />
        </div>
      </OleoCopyable>
      <OleoCopyable className="oleo-hid-indices" title="Consumo Indices">
        <strong className="oleo-hid-indices-title">
          Consumo Indices: (Meta &lt;= {fmt3(data.filtros.metaLtTon)} l/t)
        </strong>
        {safras.map((safra, i) => (
          <p key={safra.codigo} style={{ color: SAFRA_COLORS[i % SAFRA_COLORS.length] }}>
            {safra.dias} dias {safra.label} ({periodoSafra(safra)}): {fmt1(safra.litros)} Lts. {fmt2(safra.toneladas)}t.{" "}
            {fmt3(safra.ltTon)}l/t
          </p>
        ))}
      </OleoCopyable>
    </section>
  );
}

function MensalChart({ data }: { data: ConsumoOleoHidraulicoData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mensal = useMemo(() => data.mensal.filter((mes) => mes.toneladas > 0), [data.mensal]);
  const safraAtual = data.comparativo.safras.at(-1);
  const media = useMemo(() => {
    const litros = data.mensal.reduce((a, r) => a + r.litros, 0);
    const tons = data.mensal.reduce((a, r) => a + r.toneladas, 0);
    return {
      chave: "media",
      label: "MÉDIA GERAL",
      litros,
      toneladas: tons,
      ltTon: oleoLtTon(litros, tons),
    } satisfies ConsumoOleoMes;
  }, [data.mensal]);
  const rows = useMemo(() => [...mensal, media], [media, mensal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !rows.length) return;
    ChartJS.getChart(canvas)?.destroy();
    const chart = new ChartJS(canvas, {
      type: "bar",
      data: {
        labels: rows.map((row) => row.label),
        datasets: [
          {
            label: "L/t",
            data: rows.map((row) => row.ltTon),
            backgroundColor: rows.map((_, i) => MES_COLORS[i % MES_COLORS.length]),
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          datalabels: {
            anchor: "end",
            align: "end",
            color: "#1e293b",
            font: { weight: "bold", size: 11 },
            formatter: (v: number | null) => (v != null ? fmt3(v) : ""),
          },
        },
        scales: {
          y: { beginAtZero: true, title: { display: true, text: "L/t" }, grid: { color: "#e2e8f0" } },
        },
      },
    });
    return () => chart.destroy();
  }, [rows]);

  if (!mensal.length) return <p className="lead">Sem toneladas de cana na safra.</p>;
  return (
    <div className="oleo-hid-mensal" data-presentation-whole data-presentation-visual="Mensal L/t — Consumo de óleo hidráulico">
      <OleoCopyable className="oleo-hid-chart oleo-hid-chart-wide" title="CONSUMO ÓLEO HIDRAULICO L/ ton. COLHEDORAS">
        <h4>CONSUMO ÓLEO HIDRAULICO L/ ton. COLHEDORAS</h4>
        <p>Mensal{ safraAtual ? ` - ${safraAtual.label} (${periodoSafra(safraAtual)})` : ""} — somente remontas</p>
        <div className="oleo-hid-chart-body">
          <canvas ref={canvasRef} />
        </div>
      </OleoCopyable>
      <OleoCopyable
        className="oleo-hid-meta-box"
        title={`META: ${fmt3(data.filtros.metaLtTon ?? META_OLEO_HIDRAULICO_LT_TON)} LTS/TON`}
      >
        <strong>META: {fmt3(data.filtros.metaLtTon ?? META_OLEO_HIDRAULICO_LT_TON)} LTS/TON</strong>
        <ul>
          {mensal.map((row) => (
            <li key={row.chave}>
              {row.label} — {fmt1(row.litros)} litros
            </li>
          ))}
        </ul>
      </OleoCopyable>
    </div>
  );
}

function RelatorioSintetico({ data }: { data: ConsumoOleoHidraulicoData }) {
  const totais = data.equipamentos.reduce(
    (acc, row) => ({
      troca: acc.troca + row.troca,
      remonta: acc.remonta + row.remonta,
      total: acc.total + row.total,
    }),
    { troca: 0, remonta: 0, total: 0 },
  );
  return (
    <OleoCopyable className="panel oleo-hid-sintetico" title="Colhedoras — Relatório sintético">
      <h3>Colhedoras — Relatório sintético</h3>
      <p className="lead">
        Consumo — Lubrificantes · Trocas/Remontas · {data.filtros.dataInicio} a {data.filtros.dataFim}
      </p>
      <div className="table-wrap">
        <table className="data indicadores-producao-table">
          <thead>
            <tr>
              <th>Equipamento</th>
              <th>Código Material</th>
              <th className="num">Troca</th>
              <th className="num">Remonta</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {data.equipamentos.map((row) => (
              <tr key={row.codEquipamento}>
                <td>
                  {row.codEquipamento} {row.descricao}
                </td>
                <td>
                  {row.codMaterial ?? "—"} {row.material}
                </td>
                <td className="num">{fmt2(row.troca)}</td>
                <td className="num">{fmt2(row.remonta)}</td>
                <td className="num">{fmt2(row.total)}</td>
              </tr>
            ))}
            {data.equipamentos.length ? (
              <tr className="indicadores-producao-total">
                <td colSpan={2}>
                  <strong>TOTAL GERAL</strong>
                </td>
                <td className="num">
                  <strong>{fmt2(totais.troca)}</strong>
                </td>
                <td className="num">
                  <strong>{fmt2(totais.remonta)}</strong>
                </td>
                <td className="num">
                  <strong>{fmt2(totais.total)}</strong>
                </td>
              </tr>
            ) : (
              <tr>
                <td colSpan={5}>Nenhum consumo de óleo hidráulico no período.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </OleoCopyable>
  );
}

type Props = {
  dataInicio: string;
  dataFim: string;
  safraCode?: string | null;
  consultarToken: number;
  onLoadingChange?: (loading: boolean) => void;
};

export function ConsumoOleoHidraulicoSection({
  dataInicio,
  dataFim,
  safraCode,
  consultarToken,
  onLoadingChange,
}: Props) {
  const [view, setView] = useState<OleoView>("dashboard");
  const [data, setData] = useState<ConsumoOleoHidraulicoData | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [consultado, setConsultado] = useState(false);
  const copyScopeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!consultarToken) return;
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        onLoadingChange?.(true);
        setErr(null);
        const payload = await api.indicadoresColheitaOleoHidraulico({
          dataInicio,
          dataFim,
          safraCode: safraCode ?? undefined,
        });
        if (cancelled) return;
        setData(payload);
        setConsultado(true);
      } catch (e) {
        if (cancelled) return;
        setData(null);
        setErr(e instanceof Error ? e.message : String(e));
        setConsultado(true);
      } finally {
        if (!cancelled) {
          setLoading(false);
          onLoadingChange?.(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // Consulta só ao clicar em Consultar.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dataInicio/dataFim deliberadamente fora
  }, [consultarToken, onLoadingChange]);

  if (!consultado && !loading) {
    return <p className="lead">Consulte o período para ver o consumo de óleo hidráulico das colhedoras.</p>;
  }

  return (
    <div className="oleo-hid" ref={copyScopeRef}>
      <header className="oleo-hid-head">
        <div>
          <h3>Consumo de Óleo Hidráulico — Comparativo Mês (Safra Atual)</h3>
          <p>Colhedoras</p>
        </div>
      </header>

      <div className="kind-toggle qualidade-view-toggle no-print">
        <button type="button" className={`btn${view === "dashboard" ? " primary" : ""}`} onClick={() => setView("dashboard")}>
          Dashboard
        </button>
        <button type="button" className={`btn${view === "comparativo" ? " primary" : ""}`} onClick={() => setView("comparativo")}>
          Comparativo safra
        </button>
        <button type="button" className={`btn${view === "mensal" ? " primary" : ""}`} onClick={() => setView("mensal")}>
          Mensal L/t
        </button>
        <button type="button" className={`btn${view === "sintetico" ? " primary" : ""}`} onClick={() => setView("sintetico")}>
          Relatório sintético
        </button>
      </div>

      {data ? <CopyGroupBar scopeRef={copyScopeRef} /> : null}

      {err ? (
        <p className="lead" style={{ color: "var(--danger)" }}>
          {err}
        </p>
      ) : null}

      {loading && !data ? <p className="lead">Consultando consumo de óleo hidráulico…</p> : null}

      {data && view === "dashboard" ? (
        <section data-presentation-whole data-presentation-visual="Dashboard — Consumo de óleo hidráulico">
          <div className="oleo-hid-kpis">
            <OleoKpi title="LITROS REMONTA HID." value={fmt1(data.resumo.litrosTotal)} />
            <OleoKpi title="QTDE. REMONTAS" value={fmt0(data.resumo.qtdRemontas)} />
            <OleoKpi title="ÍNDICE L/T" value={fmt3(data.resumo.ltTon)} />
            <OleoKpi title="TONELADAS" value={fmt2(data.resumo.toneladas)} />
          </div>
          <MotivoCharts data={data} />
        </section>
      ) : null}

      {data && view === "comparativo" ? <ComparativoChart data={data} /> : null}
      {data && view === "mensal" ? <MensalChart data={data} /> : null}
      {data && view === "sintetico" ? <RelatorioSintetico data={data} /> : null}
    </div>
  );
}
