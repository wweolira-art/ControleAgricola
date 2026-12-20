import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  DoughnutController,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { useEffect, useMemo, useRef, useState } from "react";
import { imprimirQualidadeColheita } from "../../lib/imprimir-qualidade-colheita";
import type {
  IndicadoresColheitaQualidadeData,
  IndicadoresColheitaQualidadeOperadorLinha,
} from "../../api";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  ArcElement,
  DoughnutController,
  Tooltip,
  Legend,
  ChartDataLabels,
);

const PERDA_BAR = "rgba(43, 125, 216, 0.88)";
const IMPUREZA_BAR = "rgba(43, 125, 216, 0.88)";
const DONUT_COLORS = ["#1a5f2a", "#c9a227", "#3b82f6", "#1e3a5f", "#22c55e", "#ef4444", "#a855f7", "#f59e0b"];

const legendGap = {
  id: "qualidadeLegendGap",
  beforeInit(chart: ChartJS) {
    const legend = chart.legend;
    if (!legend) return;
    const fit = legend.fit;
    legend.fit = function fitWithGap() {
      fit.bind(this)();
      if (this.options?.position === "right" || this.options?.position === "left") {
        this.width += 28;
      } else {
        this.height += 36;
      }
    };
  },
};

function fmtPct(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}%`;
}

function fmtNum(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function fmtNum4(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(n);
}

function PerdasPorOperadorChart({ rows, total }: { rows: IndicadoresColheitaQualidadeOperadorLinha[]; total: number | null }) {
  const operadores = useMemo(() => [...rows].sort((a, b) =>
    (b.pctPerda ?? 0) - (a.pctPerda ?? 0) || a.label.localeCompare(b.label, "pt-BR")), [rows]);
  return (
    <div className="qualidade-dash-card qualidade-dash-card--operador" data-presentation-part data-copy-title="Perdas por operador">
      <h4>Perdas por operador</h4>
      {operadores.length ? (
        <div className="qualidade-op-table-wrap" tabIndex={0} role="region" aria-label="Perdas por operador, lista com rolagem">
          <table className="qualidade-op-table">
            <thead>
              <tr><th>Operador</th><th className="num">Perda</th></tr>
            </thead>
            <tbody>
              {operadores.map((op, index) => (
                <tr key={`${op.codOperador ?? op.label}-${index}`}>
                  <td>{op.label?.trim() || "Não informado"}</td>
                  <td className="num">{fmtPct(op.pctPerda)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row">Total do período</th><td className="num">{fmtPct(total)}</td></tr></tfoot>
          </table>
        </div>
      ) : (
        <p className="qualidade-dash-empty">Sem dados no período.</p>
      )}
    </div>
  );
}

function HorizontalBarChart({
  title,
  labels,
  values,
  suffix = "%",
  barColor = PERDA_BAR,
  embedded = false,
}: {
  title: string;
  labels: string[];
  values: number[];
  suffix?: string;
  barColor?: string;
  embedded?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hasAnyValue = values.some((v) => Number.isFinite(v) && v > 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !labels.length || !hasAnyValue) return;
    ChartJS.getChart(canvas)?.destroy();
    const chart = new ChartJS(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [{ data: values, backgroundColor: barColor, borderRadius: 3 }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { right: 48 } },
        plugins: {
          legend: { display: false },
          datalabels: {
            clip: false,
            anchor: "end",
            align: "end",
            color: "#1a241c",
            font: { weight: "bold", size: 11 },
            formatter: (v: number) => `${fmtNum(v)}${suffix}`,
          },
        },
        scales: {
          x: {
            grace: "18%",
            ticks: { color: "#5a6b7d" },
            grid: { color: "rgba(0,0,0,0.06)" },
          },
          y: {
            ticks: { color: "#1a241c", font: { size: 11 }, autoSkip: false, crossAlign: "far" },
            afterFit(axis) {
              axis.width = Math.max(axis.width, 160);
            },
            grid: { display: false },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [labels, values, suffix, barColor, hasAnyValue]);

  const canvas = (
    <div className="qualidade-dash-canvas" style={{ height: Math.max(220, labels.length * 36) }}>
      {labels.length && hasAnyValue ? (
        <canvas ref={canvasRef} />
      ) : (
        <p className="qualidade-dash-empty">Sem dados no período.</p>
      )}
    </div>
  );
  if (embedded) return canvas;
  return (
    <div className="qualidade-dash-card" data-presentation-part data-copy-title={title}>
      <h4>{title}</h4>
      {canvas}
    </div>
  );
}

function VerticalBarChart({ title, labels, values }: { title: string; labels: string[]; values: number[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hasAnyValue = values.some((v) => Number.isFinite(v) && v > 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !labels.length || !hasAnyValue) return;
    ChartJS.getChart(canvas)?.destroy();
    const chart = new ChartJS(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [{ data: values, backgroundColor: PERDA_BAR, borderRadius: 3 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          datalabels: {
            anchor: "end",
            align: "end",
            color: "#1a241c",
            font: { weight: "bold", size: 10 },
            formatter: (v: number) => fmtPct(v),
          },
        },
        scales: {
          x: { ticks: { color: "#1a241c", maxRotation: 45, minRotation: 45 }, grid: { display: false } },
          y: { ticks: { color: "#5a6b7d" }, grid: { color: "rgba(0,0,0,0.06)" } },
        },
      },
    });
    return () => chart.destroy();
  }, [labels, values, hasAnyValue]);

  return (
    <div className="qualidade-dash-card" data-presentation-part data-copy-title={title}>
      <h4>{title}</h4>
      <div className="qualidade-dash-canvas qualidade-dash-canvas--tall">
        {labels.length && hasAnyValue ? (
          <canvas ref={canvasRef} />
        ) : (
          <p className="qualidade-dash-empty">Sem dados no período.</p>
        )}
      </div>
    </div>
  );
}

function TipoPerdaDonut({ items }: { items: IndicadoresColheitaQualidadeData["porTipoPerda"] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labels = items.map((row) => row.label);
  const values = items.map((row) => row.pctPerda ?? 0);
  const hasAnyValue = values.some((v) => Number.isFinite(v) && v > 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !labels.length || !hasAnyValue) return;
    ChartJS.getChart(canvas)?.destroy();
    const chart = new ChartJS(canvas, {
      type: "doughnut",
      plugins: [legendGap],
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: labels.map((_, i) => DONUT_COLORS[i % DONUT_COLORS.length]),
            borderWidth: 1,
            borderColor: "#fff",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "52%",
        plugins: {
          legend: {
            position: "right",
            labels: { color: "#1a241c", boxWidth: 12, font: { size: 11 }, padding: 14 },
          },
          datalabels: {
            color: "#fff",
            font: { weight: "bold", size: 10 },
            formatter: (v: number) => (v >= 4 ? `${fmtNum(v)}%` : ""),
          },
        },
      },
    });
    return () => chart.destroy();
  }, [labels, values, hasAnyValue]);

  return (
    <div className="qualidade-dash-card" data-presentation-part data-copy-title="Tipo de perda">
      <h4>Tipo de perda</h4>
      <div className="qualidade-dash-canvas qualidade-dash-canvas--donut">
        {labels.length && hasAnyValue ? (
          <canvas ref={canvasRef} />
        ) : (
          <p className="qualidade-dash-empty">Sem dados no período.</p>
        )}
      </div>
    </div>
  );
}

function FazendaPerdaVisual({
  rows,
  totais,
}: {
  rows: IndicadoresColheitaQualidadeData["porFazenda"];
  totais: IndicadoresColheitaQualidadeData["resumo"];
}) {
  const fazendas = useMemo(
    () => [...rows].sort((a, b) => (b.pctPerda ?? 0) - (a.pctPerda ?? 0)),
    [rows],
  );

  return (
    <div className="qualidade-dash-card qualidade-dash-card--fazenda" data-presentation-part data-copy-title="Perda na colheita — fazenda">
      <h4>Perda na colheita — fazenda</h4>
      <div className="table-wrap qualidade-fazenda-table-wrap">
        <table className="data qualidade-fazenda-table">
          <thead>
            <tr>
              <th>DESCRIÇÃO</th>
              <th className="num">Perdas/Amostra<br />(Ton/ha)</th>
              <th className="num" title="TCH médio efetivamente usado no cálculo do percentual da fazenda">TCH usado<br />(t/ha)</th>
              <th className="num">%Perdas</th>
            </tr>
          </thead>
          <tbody>
            {fazendas.map((row) => (
              <tr key={row.label}>
                <td className="qualidade-fazenda-desc">{row.label}</td>
                <td className="num">{fmtNum4(row.tonHaPerda)}</td>
                <td className="num">{fmtNum4(row.tchUsado ?? null)}</td>
                <td className="num">{fmtPct(row.pctPerda)}</td>
              </tr>
            ))}
            {fazendas.length ? (
              <tr className="qualidade-fazenda-total">
                <td>
                  <strong>Total</strong>
                </td>
                <td className="num">
                  <strong>{fmtNum4(totais.tonHaPerda)}</strong>
                </td>
                <td className="num">
                  <strong>{fmtNum4(totais.tchUsado ?? null)}</strong>
                </td>
                <td className="num">
                  <strong>{fmtPct(totais.pctPerda)}</strong>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function QualidadeColheitaSection({
  data,
  filtroDisabled = false,
}: {
  data: IndicadoresColheitaQualidadeData;
  filtroDisabled?: boolean;
}) {
  const dashboardRef = useRef<HTMLElement>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [erroPdf, setErroPdf] = useState("");

  async function gerarPdf() {
    if (!dashboardRef.current || gerandoPdf) return;
    setGerandoPdf(true);
    setErroPdf("");
    try {
      await imprimirQualidadeColheita(dashboardRef.current);
    } catch {
      setErroPdf("Não foi possível gerar o PDF. Tente novamente.");
    } finally {
      setGerandoPdf(false);
    }
  }

  const timeline = useMemo(
    () => ({
      labels: data.linhaTempo.map((row) => row.label),
      values: data.linhaTempo.map((row) => row.pctPerda ?? 0),
    }),
    [data.linhaTempo],
  );

  const equipamento = useMemo(
    () => ({
      labels: data.porEquipamento.map((row) => row.label),
      values: data.porEquipamento.map((row) => row.pctPerda ?? 0),
    }),
    [data.porEquipamento],
  );

  const impureza = useMemo(
    () => ({
      labels: (data.impurezaPorEquipamento ?? []).map((row) => row.label),
      values: (data.impurezaPorEquipamento ?? []).map((row) => row.impurezaMineral ?? 0),
    }),
    [data.impurezaPorEquipamento],
  );

  return (
    <section className="qualidade-dashboard" ref={dashboardRef} data-presentation-visual="Dashboard — Perdas na colheita"
      data-presentation-group data-copy-title="Dashboard — Perdas na colheita">
      <div className="no-print" style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginBottom: 8 }}>
        {erroPdf && <span role="alert">{erroPdf}</span>}
        <button type="button" className="btn" onClick={gerarPdf} disabled={gerandoPdf || filtroDisabled}>
          {gerandoPdf ? "Preparando PDF…" : "Gerar PDF"}
        </button>
      </div>
      <header className="qualidade-dashboard-header">
        <img src="/elejota-agro-logo.png" alt="Elejota Agro" className="qualidade-dashboard-logo" />
      </header>

      <div className="qualidade-dashboard-grid">
        <VerticalBarChart title="Perda na colheita — linha do tempo" labels={timeline.labels} values={timeline.values} />
        <HorizontalBarChart
          title="Perda na colheita — equipamento"
          labels={equipamento.labels}
          values={equipamento.values}
        />
        <TipoPerdaDonut items={data.porTipoPerda} />
        <PerdasPorOperadorChart rows={data.porOperador} total={data.resumo.pctPerda} />
        <HorizontalBarChart
          title="Impureza mineral — equipamento"
          labels={impureza.labels}
          values={impureza.values}
          barColor={IMPUREZA_BAR}
        />
        <div className="qualidade-dashboard-side">
          <div className="qualidade-kpi-card" data-presentation-part data-copy-title="Impureza mineral">
            <span>Impureza mineral</span>
            <strong>{fmtPct(data.resumo.impurezaMineral)}</strong>
          </div>
          <div className="qualidade-kpi-card" data-presentation-part data-copy-title="% Perda">
            <span>% Perda</span>
            <strong>{fmtPct(data.resumo.pctPerda)}</strong>
          </div>
        </div>
        <FazendaPerdaVisual rows={data.porFazenda} totais={data.resumo} />
      </div>
    </section>
  );
}
