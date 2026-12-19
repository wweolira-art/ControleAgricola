import { useEffect, useRef } from "react";
import { Chart } from "chart.js";
import type {} from "chartjs-plugin-datalabels";
import { indiceMes, variacao, type resumirChuva, type ModoChuva } from "../../lib/chuvaBiometria";

const calendario = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const mesesSafra = [...calendario.slice(8), ...calendario.slice(0, 8)];
const numero = new Intl.NumberFormat("pt-BR", {maximumFractionDigits: 1});
const mm = (valor: number | null) => valor == null ? "Sem leitura" : numero.format(valor) + " mm";
const sinal = (n: number) => (n > 0 ? "+" : "") + numero.format(n);
const percentual = (n: number | null) => n == null ? "—" : sinal(n) + "%";
const data = (s: string) => s.split("-").reverse().join("/");

export function ChuvaBiometria({resumo, aviso, onModo}: {
  resumo: ReturnType<typeof resumirChuva>; aviso: string; onModo: (modo: ModoChuva) => void;
}) {
  const {modo} = resumo;
  const anual = modo === "ano";
  const meses = anual ? calendario : mesesSafra;
  const nome = anual ? "Ano" : "Safra";
  const ref = useRef<HTMLCanvasElement>(null);
  const {rotuloAnterior, rotuloAtual, anterior, atual, somaAnterior, somaAtual, corte, corteAnterior} = resumo;
  const temDados = [...anterior, ...atual].some(n => n != null);
  const delta = variacao(somaAnterior, somaAtual);
  useEffect(() => {
    if (!ref.current) return;
    const chart = new Chart(ref.current, {
      type: "bar",
      data: {
        labels: meses,
        datasets: [
          { label: rotuloAnterior, data: anterior, backgroundColor: "#87b864" },
          { label: rotuloAtual, data: atual, backgroundColor: "#166646" },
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
                const parcial = i === indiceMes(corte, modo) ? " até " + data(corte) : "";
                return [rotuloAnterior + " · " + mm(a), rotuloAtual + parcial + " · " + mm(b),
                  "Diferença · " + dif, "Variação · " + percentual(variacao(a,b))];
              },
            },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [modo, meses, rotuloAnterior, rotuloAtual, anterior, atual, corte, aviso]);

  return <article className="bio-table-section bio-chuva-anual">
    <div className="bio-chuva-cabecalho">
      <h3>Precipitação mensal — Comparativo por {modo}</h3>
      <div className="bio-chart-mode no-print" role="group" aria-label="Comparar precipitação por">
        <button type="button" aria-pressed={anual} className={anual ? "is-active" : ""} onClick={() => onModo("ano")}>Ano</button>
        <button type="button" aria-pressed={!anual} className={!anual ? "is-active" : ""} onClick={() => onModo("safra")}>Safra</button>
      </div>
    </div>
    {aviso || !temDados ? <p role="status">{aviso || "Sem leituras de chuva para os períodos selecionados."}</p> : <>
      <small>{anual ? "Ano anterior completo, de janeiro a dezembro, e ano atual" : "Safra anterior completa, de setembro a agosto, e safra atual"} até {data(corte)}.</small>
      <div className="bio-chuva-scroll"><div>
        <canvas ref={ref} role="img" aria-label={meses.map((m,i) => m + " " + rotuloAnterior + " " + mm(anterior[i]) + ", " + rotuloAtual + " " + mm(atual[i])).join(". ")}/>
      </div></div>
      <div className="bio-chuva-cards">
        <div>{nome} {rotuloAnterior}<strong>{mm(somaAnterior)}</strong><small>{data(resumo.inicioAnterior)} a {data(corteAnterior)}</small></div>
        <div>{nome} {rotuloAtual}<strong>{mm(somaAtual)}</strong><small>{data(resumo.inicioAtual)} a {data(corte)}</small></div>
        <div>{anual ? "Variação anual" : "Variação entre safras"}<strong>{percentual(delta)}</strong>
          <small>{somaAnterior === 0 ? "Base anterior igual a zero" : delta == null ? "Dados insuficientes" : "Em relação ao mesmo período de " + rotuloAnterior}</small>
        </div>
      </div>
    </>}
  </article>;
}
