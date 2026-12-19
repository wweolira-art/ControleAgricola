import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  DoughnutController,
  LinearScale,
  PieController,
  Tooltip,
  Legend,
  type Plugin,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CustoMatrizSubprocessoData } from "../../api";
import { InsumosCusto } from "./InsumosCusto";
import {
  composicaoTotalOptions,
  coresComposicaoTotal,
  estagioProducaoOptions,
} from "../../lib/custoCharts";

ChartJS.register(
  CategoryScale,
  LinearScale,
  ArcElement,
  BarElement,
  BarController,
  DoughnutController,
  PieController,
  Tooltip,
  Legend,
  ChartDataLabels,
);

type Composicao = {
  operacaoVsInsumo: { chave: string; label: string; valor: number }[];
  operacaoDetalhe: { chave: string; label: string; valor: number }[];
  porEstagio?: { chave: string; label: string; valor: number }[];
};

type Props = {
  composicao: Composicao;
  matriz: CustoMatrizSubprocessoData | null;
  totalGeral: number;
  indicadores: { moagemTotal: number; atr: number } | null;
};

function destroyChartOnCanvas(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  const existing = ChartJS.getChart(canvas);
  if (existing) existing.destroy();
}

function canvasToPngBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Não foi possível gerar a imagem."));
    }, "image/png");
  });
}

function composeComposicaoImage(source: HTMLCanvasElement) {
  const dpr = source.width / Math.max(source.clientWidth, 1);
  const pad = Math.round(16 * dpr);
  const titleH = Math.round(40 * dpr);
  const out = document.createElement("canvas");
  out.width = source.width + pad * 2;
  out.height = source.height + titleH + pad * 2;
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("N�o foi poss�vel copiar o gr�fico.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.fillStyle = "#1a2744";
  ctx.font = `700 ${Math.round(16 * dpr)}px Calibri, Arial, sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Composi��o do custo total", pad, pad + titleH / 2);
  ctx.drawImage(source, pad, pad + titleH);
  return out;
}

function numeroCentro(value: number | null, decimals: number) {
  return value == null || !Number.isFinite(value)
    ? "�"
    : new Intl.NumberFormat("pt-BR", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(value);
}

function centroRosca(valorTon: number | null, valorAtr: number | null): Plugin<"doughnut"> {
  return {
    id: "custoCentroRosca",
    afterDatasetsDraw(chart) {
      const arc = chart.getDatasetMeta(0).data[0] as ArcElement | undefined;
      if (!arc) return;
      const { x, y, innerRadius } = arc;
      const ctx = chart.ctx;
      const size = Math.max(9, Math.min(24, innerRadius * 0.27));
      const label = Math.max(8, size * 0.62);
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#17213a";
      const draw = (text: string, dy: number, fontSize: number) => {
        ctx.font = `700 ${fontSize}px Calibri, Arial, sans-serif`;
        ctx.fillText(text, x, y + dy, innerRadius * 1.65);
      };
      draw(numeroCentro(valorTon, 1), -size * 1.45, size);
      draw("R$/t", -size * 0.55, label);
      ctx.strokeStyle = "#17213a";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - innerRadius * 0.63, y);
      ctx.lineTo(x + innerRadius * 0.63, y);
      ctx.stroke();
      draw(numeroCentro(valorAtr, 4), size * 1.05, size);
      draw("R$/kg ATR", size * 1.95, label);
      ctx.restore();
    },
  };
}

async function copyPngToClipboard(blob: Blob) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("A cópia de imagem não está disponível neste navegador.");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

export function CustoCharts({ composicao, matriz, totalGeral, indicadores }: Props) {
  const [detalheInsumos, setDetalheInsumos] = useState(false);
  const composicaoRef = useRef<HTMLCanvasElement>(null);
  const estagioRef = useRef<HTMLCanvasElement>(null);
  const [copyState, setCopyState] = useState<"idle" | "ok" | "err">("idle");

  const operacaoVsInsumo = useMemo(
    () => composicao.operacaoVsInsumo.filter((i) => (i.valor ?? 0) > 0),
    [composicao.operacaoVsInsumo],
  );
  const porEstagio = useMemo(
    () =>
      [...(composicao.porEstagio ?? [])]
        .filter((i) => Math.abs(i.valor ?? 0) > 0.005)
        .sort((a, b) => b.valor - a.valor),
    [composicao.porEstagio],
  );

  useEffect(() => {
    const charts: ChartJS[] = [];

    destroyChartOnCanvas(composicaoRef.current);
    if (composicaoRef.current && operacaoVsInsumo.length) {
      charts.push(
        new ChartJS(composicaoRef.current, {
          type: "doughnut",
          data: {
            labels: operacaoVsInsumo.map((i) => i.label),
            datasets: [
              {
                data: operacaoVsInsumo.map((i) => i.valor),
                backgroundColor: coresComposicaoTotal(operacaoVsInsumo),
                borderColor: "#ffffff",
                borderWidth: 3,
                hoverBorderColor: "#ffffff",
              },
            ],
          },
          options: {
            ...composicaoTotalOptions(operacaoVsInsumo),
            onClick: (_event, elements) => {
              if (elements.length && operacaoVsInsumo[elements[0].index]?.chave === "insumo") {
                setDetalheInsumos(true);
              }
            },
            onHover: (event, elements) => {
              const target = event.native?.target as HTMLElement | null;
              if (target) target.style.cursor = elements.length && operacaoVsInsumo[elements[0].index]?.chave === "insumo" ? "pointer" : "default";
            },
          },
          plugins: [centroRosca(
            indicadores && indicadores.moagemTotal > 0 ? totalGeral / indicadores.moagemTotal : null,
            indicadores && indicadores.moagemTotal > 0 && indicadores.atr > 0
              ? totalGeral / (indicadores.moagemTotal * indicadores.atr) : null,
          )],
        }),
      );
    }

    destroyChartOnCanvas(estagioRef.current);
    if (estagioRef.current && porEstagio.length) {
      charts.push(
        new ChartJS(estagioRef.current, {
          type: "bar",
          data: {
            labels: porEstagio.map((i) => i.label),
            datasets: [
              {
                data: porEstagio.map((i) => i.valor),
                backgroundColor: "#165a72",
                borderRadius: 4,
                borderSkipped: false,
                barPercentage: 0.72,
                categoryPercentage: 0.78,
              },
            ],
          },
          options: estagioProducaoOptions(porEstagio),
        }),
      );
    }

    return () => {
      for (const chart of charts) chart.destroy();
      destroyChartOnCanvas(composicaoRef.current);
      destroyChartOnCanvas(estagioRef.current);
    };
  }, [operacaoVsInsumo, porEstagio, totalGeral, indicadores, detalheInsumos]);

  const copyComposicao = async () => {
    try {
      const source = composicaoRef.current;
      if (!source) throw new Error("Gráfico ainda não carregou.");
      const image = composeComposicaoImage(source);
      await copyPngToClipboard(await canvasToPngBlob(image));
      setCopyState("ok");
    } catch {
      setCopyState("err");
    }
    window.setTimeout(() => setCopyState("idle"), 2500);
  };

  return (
    <div className="dashboard-grid custo-charts-responsivos">
      <article className="chart-card chart-card-composicao no-print">
        <header className="chart-card-head">
          <h2>{detalheInsumos ? "Composição dos insumos" : "Composição do custo total"}</h2>
          {detalheInsumos ? <button type="button" className="btn no-print" onClick={() => setDetalheInsumos(false)}>Voltar</button> : <button
            type="button"
            className="btn no-print"
            onClick={() => void copyComposicao()}
            title="Copia o gráfico para colar no PowerPoint"
          >
            {copyState === "ok" ? "Copiado" : copyState === "err" ? "Falhou" : "Copiar gráfico"}
          </button>}
        </header>
        {detalheInsumos ? (
          <InsumosCusto matriz={matriz} totalGeral={totalGeral} moagemTotal={indicadores?.moagemTotal ?? 0} />
        ) : <>
          <div className="chart-box chart-box-pie chart-box-composicao">
            <canvas ref={composicaoRef} />
          </div>
        </>}
      </article>

      <article className="chart-card chart-card-estagio">
        <header>
          <h2>Por estágio de produção</h2>
        </header>
        <div className="chart-box chart-box-estagio">
          <canvas ref={estagioRef} />
        </div>
      </article>
    </div>
  );
}
