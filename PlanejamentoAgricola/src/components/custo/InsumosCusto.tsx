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
  return (
    <div className="insumos-custo">
      <div className="insumos-custo-principal">
        <div className="insumos-custo-rosca" style={{ background: segmentos.length ? `conic-gradient(${segmentos.join(",")})` : "#e4ebe6" }}>
          <div><strong>{moagemTotal > 0 ? formato.format(total / moagemTotal) : "—"}</strong><span>R$/t</span></div>
        </div>
        <div className="insumos-custo-legenda">
          {itens.map((i) => {
            const n = positivos.findIndex((p) => p.chave === i.chave);
            return <div key={i.chave}><i style={{ background: n >= 0 ? cores[n % cores.length] : "#777" }} /><span>{i.label}</span><strong>{percentual(i.valor)}</strong></div>;
          })}
          {!itens.length && <p>Sem custos de insumos no período.</p>}
        </div>
      </div>
      {classes.length > 0 && <section className="insumos-custo-defensivos">
        <h3>Detalhamento dos defensivos</h3>
        <div className="insumos-custo-barra" aria-hidden="true">
          {classes.filter((i) => i.valor > 0).map((i, n) => <i key={i.chave} style={{ flex: i.valor / (totalClasses || 1), background: cores[n % cores.length] }} />)}
        </div>
        <div className="insumos-custo-legenda">
          {classes.map((i) => <div key={i.chave}><span>{i.label}</span><strong>{percentual(i.valor)}</strong></div>)}
        </div>
      </section>}
      <small>Percentuais sobre o custo total. A rosca considera os valores positivos.</small>
    </div>
  );
}
