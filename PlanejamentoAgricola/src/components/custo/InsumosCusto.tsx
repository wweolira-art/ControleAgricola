import { useMemo } from "react";
import type { CustoMatrizLinha, CustoMatrizSubprocessoData } from "../../api";
import "./insumos-custo.css";

const cores = ["#287b43", "#0797b9", "#9a4b91", "#b99219", "#54768b", "#6e8762"];
const partes = ["preparo", "plantio", "tratos_planta", "colheita_mudas", "tratos_soca", "colheita", "irrigacao", "administrativo", "arrendamento"];
const formato = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const valorLinha = (linha: CustoMatrizLinha) =>
  partes.reduce((soma, chave) => soma + (linha.celulas[chave]?.valor ?? 0), 0);

type Props = {
  matriz: CustoMatrizSubprocessoData | null;
  totalGeral: number;
  moagemTotal: number;
};

export function InsumosCusto({ matriz, totalGeral, moagemTotal }: Props) {
  const { itens, classes } = useMemo(() => {
    const linhas = (matriz?.linhas ?? []).filter((l) => l.secao === "insumos" && l.tipo !== "subtotal");
    const preparar = (l: CustoMatrizLinha) => ({ chave: l.chave, label: l.label, valor: valorLinha(l) });
    return {
      itens: linhas.filter((l) => l.grupo !== "defensivo_classe").map(preparar).filter((l) => l.valor !== 0).sort((a, b) => b.valor - a.valor),
      classes: linhas.filter((l) => l.grupo === "defensivo_classe").map(preparar).filter((l) => l.valor !== 0).sort((a, b) => b.valor - a.valor),
    };
  }, [matriz]);
  if (!matriz) return <p>Detalhamento de insumos indisponível enquanto a matriz não estiver carregada.</p>;
  const total = itens.reduce((s, i) => s + i.valor, 0);
  const positivos = itens.filter((i) => i.valor > 0);
  const somaPositiva = positivos.reduce((s, i) => s + i.valor, 0);
  let acumulado = 0;
  const segmentos = positivos.map((i, n) => {
    const inicio = acumulado;
    acumulado += somaPositiva ? i.valor / somaPositiva * 100 : 0;
    return `${cores[n % cores.length]} ${inicio}% ${acumulado}%`;
  });
  const percentual = (valor: number) => totalGeral > 0 ? `${formato.format(valor / totalGeral * 100)}%` : "—";
  const totalClasses = classes.reduce((s, i) => s + Math.max(0, i.valor), 0);
  const lados = [itens.filter((_, i) => i % 2 === 0), itens.filter((_, i) => i % 2 === 1)];
  const corItem = (chave: string) => {
    const n = positivos.findIndex((i) => i.chave === chave);
    return n >= 0 ? cores[n % cores.length] : "#777";
  };
  const legendaLateral = (lista: typeof itens, lado: "esquerda" | "direita") => (
    <div className={`insumos-custo-lateral ${lado}`}>
      {lista.map((i) => (
        <div key={i.chave} style={{ "--cor-item": corItem(i.chave) } as React.CSSProperties}>
          <span>{i.label}</span><strong>{percentual(i.valor)}</strong><i aria-hidden="true" />
        </div>
      ))}
    </div>
  );
  let posicao = 0;
  const barras = classes.filter((i) => i.valor > 0).map((i, n) => {
    const inicio = posicao;
    posicao += i.valor / (totalClasses || 1) * 350;
    return { ...i, inicio, fim: posicao, cor: cores[(n + 1) % cores.length] };
  });
  return (
    <div className="insumos-custo">
      <div className="insumos-custo-principal">
        {legendaLateral(lados[0], "esquerda")}
        <div className="insumos-custo-rosca" style={{ background: segmentos.length ? `conic-gradient(${segmentos.join(",")})` : "#e4ebe6" }}>
          <div><strong>{moagemTotal > 0 ? formato.format(total / moagemTotal) : "—"}</strong><span>R$/t</span></div>
        </div>
        {legendaLateral(lados[1], "direita")}
        {!itens.length && <p>Sem custos de insumos no período.</p>}
      </div>
      {classes.length > 0 && <section className="insumos-custo-defensivos">
        <h3>Detalhamento dos defensivos</h3>
        <svg className="insumos-custo-barra" viewBox="0 0 400 85" role="img" aria-label="Distribuição dos custos de defensivos">
          {barras.map((i) => {
            const x = 12 + i.inicio;
            const fim = 12 + i.fim;
            const y = (v: number) => 16 + v * .09;
            return <g key={i.chave}>
              <polygon points={`${x},${y(i.inicio)} ${x + 10},${y(i.inicio) - 8} ${fim + 10},${y(i.fim) - 8} ${fim},${y(i.fim)}`} fill={i.cor} opacity=".7" />
              <polygon points={`${x},${y(i.inicio)} ${fim},${y(i.fim)} ${fim},${y(i.fim) + 35} ${x},${y(i.inicio) + 35}`} fill={i.cor} />
              {fim - x > 85 && <text x={(x + fim) / 2} y={y((i.inicio + i.fim) / 2) + 14} textAnchor="middle" fill="white" fontSize="11" fontWeight="700">
                <tspan x={(x + fim) / 2}>{i.label}</tspan>
                <tspan x={(x + fim) / 2} dy="13">{percentual(i.valor)}</tspan>
              </text>}
            </g>;
          })}
          {barras.length > 0 && <polygon points="362,47.5 372,39.5 372,74.5 362,82.5" fill={barras[barras.length - 1].cor} opacity=".65" />}
        </svg>
        <div className="insumos-custo-legenda">
          {classes.map((i) => <div key={i.chave}><i style={{ background: barras.find((b) => b.chave === i.chave)?.cor ?? "#777" }} /><span>{i.label}</span><strong>{percentual(i.valor)}</strong></div>)}
        </div>
      </section>}
      <small>Percentuais sobre o custo total. A rosca considera os valores positivos.</small>
    </div>
  );
}
