import {useEffect, useRef, useState} from "react";
import {Chart, type ChartDataset} from "chart.js";
import type {} from "chartjs-plugin-datalabels";
import {balancoHidrico, fases, type ETo, type ConfigKc} from "../../lib/balancoHidrico";
import type {Chuva} from "../../lib/chuvaBiometria";
import type {MesAgua} from "../../lib/laminaBiometria";
import type {ChuvaMensalCampo} from "../../lib/chuvaCampo";

const numero = new Intl.NumberFormat("pt-BR",{maximumFractionDigits:2});
const mm = (n:number|null) => n == null ? "—" : numero.format(n) + " mm";
const data = (s:string) => s.split("-").reverse().join("/");
const mesNome = (mes:string) => new Date(mes+"-01T12:00:00Z").toLocaleDateString("pt-BR",
  {month:"short",year:"2-digit",timeZone:"UTC"}).replace(". de ","/");
type Linha = ReturnType<typeof balancoHidrico>["linhas"][number];

function Grafico({linhas,saldo=false}:{linhas:Linha[];saldo?:boolean}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const titulo = saldo ? "Saldo hídrico mensal (mm)" : "Água recebida e demanda da cultura (mm)";
  const disponivel = linhas.some(m => saldo ? m.saldo != null : m.etc != null || m.chuva != null || m.irrigacao != null);
  useEffect(()=>{
    if (!ref.current) return;
    const datasets:ChartDataset<"line"|"bar">[] = saldo ? [
      {type:"bar", label:"Saldo",data:linhas.map(m=>m.saldo),
        backgroundColor:linhas.map(m=>m.saldo != null && m.saldo < 0 ? "#c33f42" : "#208153")},
    ] : [
      {type:"bar",label:"Irrigação",data:linhas.map(m=>m.irrigacao),backgroundColor:"#197cb7",stack:"aporte",order:2},
      {type:"bar",label:"Chuva",data:linhas.map(m=>m.chuva),backgroundColor:"#248356",stack:"aporte",order:2},
    ];
    if (!saldo && linhas.some(m=>m.etc!=null)) datasets.push({
      type:"line",label:"Demanda (ETc)",data:linhas.map(m=>m.etc),borderColor:"#b86b00",
      backgroundColor:"#b86b00",stack:"demanda",pointRadius:4,spanGaps:false,order:1,
    });
    const chart = new Chart(ref.current,{
      type:"bar",data:{labels:linhas.map(m=>mesNome(m.mes)),datasets},
      options:{
        responsive:true,maintainAspectRatio:false,animation:false,
        interaction:{mode:"index",intersect:false,axis:"x"},
        datasets:{bar:{maxBarThickness:54,borderRadius:4}},
        scales:{x:{stacked:true,grid:{display:false},ticks:{autoSkip:false,maxRotation:0}},
          y:{stacked:true,beginAtZero:true,grace:"20%",ticks:{maxTicksLimit:6},
            grid:{color:c=>c.tick.value===0?"#819988":"#e1ebe5"}}},
        plugins:{
          legend:{display:!saldo,position:"top",align:"start",onClick:()=>{},
            labels:{usePointStyle:true,boxWidth:9,boxHeight:9}},
          datalabels:{display:ctx=>saldo && linhas[ctx.dataIndex].saldo!=null,
            anchor:"end",align:"end",formatter:(v:number)=>numero.format(v),color:"#18392b",font:{weight:"bold"}},
          tooltip:{displayColors:false,backgroundColor:"#10362d",callbacks:{label:()=>"",beforeBody:items=>{
            const m=linhas[items[0].dataIndex];
            return ["Chuva registrada · "+mm(m.chuva),"Irrigação · "+mm(m.irrigacao),"Aporte · "+mm(m.aporte),
              "Origem · "+(m.campos.join(", ") || "Campo indisponível")+" · "+m.pontos.length+" pontos",
              "ETo · "+mm(m.eto), (m.fase || "Fase não definida")+" · Kc "+(m.kc==null?"—":numero.format(m.kc)),
              "ETc · "+mm(m.etc),"Saldo · "+mm(m.saldo)];
          }}},
        },
      },
    });
    return ()=>chart.destroy();
  },[linhas,saldo]);
  return <section><h4>{titulo}</h4>
    {disponivel ? <div className="bio-agua-scroll"><div style={{minWidth:linhas.length*76}}>
      <canvas ref={ref} role="img" aria-label={titulo}/>
    </div></div> : <p role="status">{saldo ? "Saldo indisponível. Faltam dados para comparar o aporte com a ETc." : "Sem dados disponíveis para o gráfico."}</p>}
  </section>;
}

type Props = { meses:MesAgua[]; inicio:string; fim:string; safra:string; fazendas:Set<number>;
  chuva:Chuva[]; eto:ETo[]; aviso:string; avisoEto:string; avisoChuva:string; armazenamento:string; previsao?:boolean;
  chuvaCampos:Map<string,ChuvaMensalCampo>; avisoCampos:string };

export function BalancoHidricoBiometria(p:Props) {
  const [config,setConfig] = useState<ConfigKc>(()=>{
    try {
      const salvo = JSON.parse(localStorage.getItem(p.armazenamento) || "null");
      if (salvo?.coeficientes && salvo?.faseMes) return salvo;
    } catch { /* Sem acesso ao armazenamento local. */ }
    return {coeficientes:{},faseMes:{}};
  });
  const [erro,setErro] = useState(false);
  function editar(proxima:ConfigKc) {
    setConfig(proxima);
    try {localStorage.setItem(p.armazenamento,JSON.stringify(proxima)); setErro(false);}
    catch {setErro(true);}
  }
  const r = balancoHidrico(p.meses,p.inicio,p.fim,p.fazendas,p.eto,p.chuva,config,p.chuvaCampos);
  const parcial = r.linhas.some(m=>!m.chuvaCompleta);
  const mesesConfiguraveis = r.linhas.filter(m => m.eto != null && m.chuvaCompleta && m.irrigacao != null);
  const podeConfigurar = mesesConfiguraveis.length > 0;
  const cards = [
    ["Precipitação registrada",r.chuva],["Irrigação acumulada",r.irrigacao],["Aporte hídrico",r.aporte],
    ["Evapotranspiração de referência · ETo",r.eto],["Evapotranspiração da cultura · ETc",r.etc],["Saldo hídrico simplificado",r.saldo],
  ] as const;
  return <article className="bio-table-section bio-agua bio-balanco">
    <h3>Balanço Hídrico Agrícola</h3>
    <small>Safra {p.safra} · {data(p.inicio)} a {data(p.fim)} · Mesmo período da irrigação</small>
    <small> ETo da Open-Meteo · {p.previsao ? "Inclui previsão meteorológica" : "Histórico de reanálise"}</small>
    {p.aviso ? <p role="status">{p.aviso}</p> : <>
      <div className="bio-agua-cards">{cards.map(([nome,n])=><div key={nome}>{nome}
        <strong style={nome.startsWith("Saldo") && n!=null ? {color:n<0?"#b72b38":"#176841"}:undefined}>{mm(n)}</strong>
      </div>)}</div>
      <div className="bio-balanco-notas" role="status">
        {r.eto==null && <div>{p.avisoEto ? "ETo · "+p.avisoEto : "ETo diária indisponível ou incompleta no Oracle. ETc e saldo dependem dessa leitura em cada fazenda."}</div>}
        {p.avisoCampos && <div>{p.avisoCampos}</div>}
        {parcial && <div>Chuva por Campo com cobertura incompleta. Meses sem leitura representativa ficam sem aporte e saldo.</div>}
        {r.irrigacao==null && <div>Há meses sem aplicação registrada ou sem área física válida.</div>}
        {mesesConfiguraveis.some(m=>m.kc==null) && <div>Defina a fase e o Kc dos meses com dados disponíveis para calcular a ETc.</div>}
      </div>
      <details>
        <summary>Origem da precipitação por mês</summary>
        {r.linhas.map(m=><p key={m.mes}><strong>{mesNome(m.mes)}</strong> · {m.campos.join(", ") || "Campo não identificado"} ·
          {" "}{m.pontos.length} pontos · {m.chuvaCompleta ? "Média por Campo, ponderada pela área agrícola" : "Indisponível"}
          {m.pontos.length>0 && " · Pontos " + m.pontos.join(", ")}</p>)}
      </details>
      {podeConfigurar && <details>
        <summary>Configurar Kc por fase de desenvolvimento</summary>
        <p>Informe os coeficientes e escolha a fase predominante de cada mês. A configuração vale para os talhões selecionados nesta safra e fica salva neste navegador.</p>
        <div className="bio-kc">{fases.map(f=><label key={f}>{f}
          <input type="text" inputMode="decimal" placeholder="Kc" value={config.coeficientes[f]??""}
            aria-invalid={!!config.coeficientes[f] && !(Number(config.coeficientes[f].replace(",","."))>0)}
            onChange={e=>editar({...config,coeficientes:{...config.coeficientes,[f]:e.target.value}})}/>
        </label>)}</div>
        <div className="bio-kc">{mesesConfiguraveis.map(m=><label key={m.mes}>{mesNome(m.mes)}
          <select value={m.fase??""} onChange={e=>editar({...config,faseMes:{...config.faseMes,[m.mes]:e.target.value}})}>
            <option value="">Escolha a fase</option>{fases.map(f=><option key={f}>{f}</option>)}
          </select>
        </label>)}</div>
        {erro && <p role="alert">Não foi possível salvar no navegador. Os ajustes valem somente nesta sessão.</p>}
      </details>}
      <div className="bio-agua-graficos"><Grafico linhas={r.linhas}/><Grafico linhas={r.linhas} saldo/></div>
      <small>Saldo = chuva + irrigação − ETc. Valores negativos indicam possível déficit, positivos indicam possível excedente. O cálculo não considera armazenamento de água no solo.</small>
    </>}
  </article>;
}
