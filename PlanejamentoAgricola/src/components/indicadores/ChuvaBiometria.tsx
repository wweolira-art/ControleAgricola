import { useEffect, useRef } from "react";
import { Chart } from "chart.js";
import type {} from "chartjs-plugin-datalabels";
import { indiceMesSafra, variacao, type resumirChuva } from "../../lib/chuvaBiometria";

const meses = ["Set", "Out", "Nov", "Dez", "Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago"];
const numero = new Intl.NumberFormat("pt-BR", {maximumFractionDigits: 1});
const mm = (valor: number | null) => valor == null ? "Sem leitura" : numero.format(valor) + " mm";
const sinal = (n: number) => (n > 0 ? "+" : "") + numero.format(n);
const percentual = (n: number | null) => n == null ? "—" : sinal(n) + "%";
const data = (s: string) => s.split("-").reverse().join("/");

export function ChuvaBiometria({resumo, aviso}: {resumo: ReturnType<typeof resumirChuva>; aviso: string}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const {safraAnterior, safraAtual, anterior, atual, somaAnterior, somaAtual, corte, corteAnterior} = resumo;
  const temDados = [...anterior, ...atual].some(n => n != null);
  const delta = variacao(somaAnterior, somaAtual);
  useEffect(() => {
    if (!ref.current) return;
    const chart = new Chart(ref.current, {
      type: "bar",
      data: {
        labels: meses,
        datasets: [
          { label: safraAnterior, data: anterior, backgroundColor: "#87b864" },
          { label: safraAtual, data: atual, backgroundColor: "#166646" },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false, axis: "x" },
        layout: { padding: { top: 6, right: 12 } },
        elements: { bar: { borderRadius: 4 } },
        scales: {
          x: { grid: { display: false }, ticks: { autoSkip: false, color: "#294e3c" } },
          y: { beginAtZero: true, grace: "27%", title: { display: true, text: "Precipitação (mm)" },
            ticks: { maxTicksLimit: 6 }, grid: { color: "#e2ebe4" } },
        },
        plugins: {
          legend: { position: "top", align: "start", onClick: () => {},
            labels: { usePointStyle: true, pointStyle: "circle", boxWidth: 9, boxHeight: 9, padding: 15 } },
          datalabels: { anchor: "end", align: "end", offset: 2, color: "#193829",
            rotation: ctx => ctx.chart.width < 1060 ? -90 : 0,
            font: { size: 11, weight: "bold" }, display: ctx => ctx.dataset.data[ctx.dataIndex] != null,
            formatter: (v: number) => numero.format(v) },
          tooltip: {
            displayColors: false, backgroundColor: "#123a29", padding: 12,
            callbacks: {
              label: () => "",
              beforeBody: items => {
                const i = items[0].dataIndex;
                const a = anterior[i], b = atual[i];
                const dif = a == null || b == null ? "—" : sinal(b - a) + " mm";
                const parcial = i === indiceMesSafra(corte) ? " até " + data(corte) : "";
                return [safraAnterior + " · " + mm(a), safraAtual + parcial + " · " + mm(b),
                  "Diferença · " + dif, "Variação · " + percentual(variacao(a,b))];
              },
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [safraAnterior, safraAtual, anterior, atual, corte, aviso]);

  return <article className="bio-table-section bio-chuva-anual">
    <h3>Precipitação mensal — Comparativo por safra</h3>
    {aviso || !temDados ? <p role="status">{aviso || "Sem leituras de chuva para a seleção nas duas safras."}</p> : <>
      <small>Safra anterior completa, de setembro a agosto, e safra atual até {data(corte)}.</small>
      <div className="bio-chuva-scroll"><div>
        <canvas ref={ref} role="img" aria-label={meses.map((m,i) => m + " " + safraAnterior + " " + mm(anterior[i]) + ", " + safraAtual + " " + mm(atual[i])).join(". ")}/>
      </div></div>
      <div className="bio-chuva-cards">
        <div>Safra {safraAnterior}<strong>{mm(somaAnterior)}</strong><small>{data(resumo.inicioAnterior)} a {data(corteAnterior)}</small></div>
        <div>Safra {safraAtual}<strong>{mm(somaAtual)}</strong><small>{data(resumo.inicioAtual)} a {data(corte)}</small></div>
        <div>Variação entre safras<strong>{percentual(delta)}</strong>
          <small>{somaAnterior === 0 ? "Base anterior igual a zero" : delta == null ? "Dados insuficientes" : "Em relação ao mesmo período de " + safraAnterior}</small>
        </div>
      </div>
    </>}
  </article>;
}
