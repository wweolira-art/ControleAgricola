import { useEffect, useRef } from "react";
import { Chart } from "chart.js";
import type {} from "chartjs-plugin-datalabels";
import type { MesAgua, resumoIrrigacao } from "../../lib/laminaBiometria";

const formato = new Intl.NumberFormat("pt-BR", {maximumFractionDigits: 2});
const fmt = (n:number|null) => n === null ? "—" : formato.format(n);
const data = (iso:string) => iso.split("-").reverse().join("/");
const nomes = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
const titulos = {
  lamina: "Lâmina de irrigação mensal (mm/ha)",
  area: "Área irrigada mensal (ha)",
  total: "Precipitação + irrigação (mm)",
};
type Tipo = keyof typeof titulos;

function detalhes(m:MesAgua, combinado:boolean) {
  const linhas = ["Lâmina média · " + fmt(m.mmHa ?? null) + " mm/ha", "Área aplicada · " + fmt(m.area) + " ha"];
  if (combinado) {
    linhas.push("Lâmina acumulada na área física · " + fmt(m.mm) + " mm");
    linhas.push(m.chuva == null ? "Precipitação sem leitura" : "Precipitação · " + fmt(m.chuva) + " mm");
    if (m.mm != null && m.chuva != null) linhas.push("Total · " + fmt(m.mm + m.chuva) + " mm");
  }
  linhas.push("Irrigações · " + m.operacoes.length);
  for (const op of m.operacoes.slice(0,3)) {
    linhas.push(data(op.DIA) + " · Apont. " + op.NUMERO + "/" + op.ITEM + " · Equip. " + op.EQUIPAMENTO,
      "Faz. " + op.FAZENDA + " · Talhão " + op.TALHAO + " · " + fmt(op.AREA) + " ha · " + fmt(op.VOLUME / op.AREA / 10) + " mm");
  }
  if (m.operacoes.length > 3) linhas.push("+ " + (m.operacoes.length - 3) + " operações");
  return linhas;
}

function Colunas({meses,tipo}:{meses:MesAgua[];tipo:Tipo}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const combinado = tipo === "total";
  useEffect(() => {
    if (!ref.current) return;
    const irrigacao = meses.map(m => tipo === "area" ? m.area : combinado ? m.mm : m.mmHa ?? null);
    const series = [{label:"Irrigação",data:irrigacao,backgroundColor:"#197cb7"}];
    if (combinado) series.push({label:"Precipitação",data:meses.map(m => m.chuva),backgroundColor:"#248356"});
    const chart = new Chart(ref.current, {
      type:"bar",
      data:{
        labels:meses.map(m => nomes[Number(m.mes.slice(5))-1] + "/" + m.mes.slice(2,4)),
        datasets:series,
      },
      options:{
        responsive:true, maintainAspectRatio:false, animation:false,
        interaction:{mode:"index",intersect:false,axis:"x"},
        datasets:{bar:{maxBarThickness:58,borderRadius:4}},
        scales:{
          x:{stacked:combinado,grid:{display:false},ticks:{autoSkip:false,maxRotation:0}},
          y:{stacked:combinado,beginAtZero:true,grace:"20%",grid:{color:"#e3ebe7"},ticks:{maxTicksLimit:6}},
        },
        plugins:{
          legend:{display:combinado,position:"top",align:"start",onClick:()=>{},
            labels:{usePointStyle:true,boxWidth:10,boxHeight:10}},
          datalabels:{
            anchor:"end",align:"end",offset:1,color:"#193829",font:{size:11,weight:"bold"},
            display:ctx => {
              const m = meses[ctx.dataIndex];
              return combinado ? ctx.datasetIndex === 1 && m.chuva != null && m.mm != null : irrigacao[ctx.dataIndex] != null;
            },
            formatter:(valor:number,ctx) => fmt(combinado ? valor + (meses[ctx.dataIndex].mm ?? 0) : valor),
          },
          tooltip:{
            backgroundColor:"#10362d",displayColors:false,padding:10,
            callbacks:{label:()=>"",beforeBody:items=>detalhes(meses[items[0].dataIndex],combinado)},
          },
        },
      },
    });
    return () => chart.destroy();
  },[meses,tipo,combinado]);
  return <section className={combinado ? "bio-agua-total" : ""}>
    <h4>{titulos[tipo]}</h4>
    <div className="bio-agua-scroll"><div style={{minWidth:meses.length * 68}}>
      <canvas ref={ref} role="img" aria-label={titulos[tipo] + ". " + meses.map(m => m.mes + " " + detalhes(m,combinado).slice(0,combinado?4:2).join(", ")).join(". ")}/>
    </div></div>
  </section>;
}

export function IrrigacaoBiometria({resumo:r, aviso, avisoChuva, periodo, filtroSafra}:{
  filtroSafra:React.ReactNode;
  resumo:ReturnType<typeof resumoIrrigacao>; aviso:string; avisoChuva:string; periodo:{inicio:string;fim:string};
}) {
  return <article className="bio-table-section bio-agua">
    <div className="bio-agua-cabecalho">
      <h3>Acompanhamento da irrigação</h3>
      {filtroSafra}
    </div>
    {aviso || !r.talhoes ? <p role="status">{aviso || "Sem talhões cadastrados para a seleção nesta safra."}</p> : <>
      <small>{data(periodo.inicio)} a {data(periodo.fim)} · {r.talhoes} {r.talhoes === 1 ? "talhão" : "talhões"}</small>
      <div className="bio-agua-cards">
        <div>Lâmina média<strong>{fmt(r.mmHa)} mm/ha</strong><small>Volume ÷ área aplicada ÷ 10</small></div>
        <div>Área irrigada acumulada<strong>{fmt(r.area)} ha</strong><small>Inclui reaplicações</small></div>
        <div>Área total dos talhões<strong>{fmt(r.hectares)} ha</strong><small>Área física selecionada</small></div>
        <div>Irrigações realizadas<strong>{r.quantidade}</strong><small>Itens de apontamento por talhão</small></div>
      </div>
      {r.hectares == null && <p>Área física indisponível para fazenda/talhão {r.semArea.join(", ")}. Lâmina e total de água indisponíveis.</p>}
      <div className="bio-agua-graficos">
        <Colunas tipo="lamina" meses={r.meses}/>
        <Colunas tipo="area" meses={r.meses}/>
        <Colunas tipo="total" meses={r.meses}/>
      </div>
      <small>{avisoChuva ? "Precipitação · " + avisoChuva : "O total acima das colunas soma a irrigação e a chuva das fazendas selecionadas. Meses sem leitura de chuva ficam sem total."}</small>
    </>}
  </article>;
}
