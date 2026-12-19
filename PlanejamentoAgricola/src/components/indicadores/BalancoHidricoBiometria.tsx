import {useEffect, useRef, useState} from "react";
import {Chart, type ChartDataset} from "chart.js";
import type {} from "chartjs-plugin-datalabels";
import {fases, type ConfigKc} from "../../lib/balancoHidrico";
import {balancoDiario, kcReferencia, type CicloCana, type MeteoDia, type ModoMeteo} from "../../lib/balancoDiario";

import type {MesAgua} from "../../lib/laminaBiometria";
import type {DiaCampo, HistoricoCampo} from "../../lib/chuvaCampo";

const numero = new Intl.NumberFormat("pt-BR",{maximumFractionDigits:2});
const mm = (n:number|null) => n == null ? "—" : numero.format(n) + " mm";
const data = (s:string) => s.split("-").reverse().join("/");
const mesNome = (mes:string) => new Date(mes+"-01T12:00:00Z").toLocaleDateString("pt-BR",
  {month:"short",year:"2-digit",timeZone:"UTC"}).replace(". de ","/");
type Linha = ReturnType<typeof balancoDiario>["linhas"][number];

function Grafico({linhas,saldo=false}:{linhas:Linha[];saldo?:boolean}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const titulo = saldo ? "Saldo hídrico mensal (mm)" : "Água recebida e demanda da cultura (mm)";
  const disponivel = linhas.some(m => saldo ? m.saldo != null || m.saldoParcial != null : m.etc != null || m.chuva != null || m.irrigacao != null);
  useEffect(()=>{
    if (!ref.current) return;
    const datasets:ChartDataset<"line"|"bar">[] = saldo ? [
      {type:"bar", label:"Saldo",data:linhas.map(m=>m.saldo??m.saldoParcial),
        backgroundColor:linhas.map(m=>{
          const v=m.saldo??m.saldoParcial;
          return v!=null && v<0 ? (m.saldo==null?"#c33f4280":"#c33f42") : (m.saldo==null?"#20815380":"#208153");
        })},
    ] : [
      {type:"bar",label:"Irrigação",data:linhas.map(m=>m.irrigacao),backgroundColor:"#197cb7",stack:"aporte",order:2},
      {type:"bar",label:"Chuva (observada + estimada)",data:linhas.map(m=>m.chuva),backgroundColor:linhas.map(m=>m.diasEstimados?"#71a888":"#248356"),stack:"aporte",order:2},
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
          datalabels:{display:ctx=>saldo && (linhas[ctx.dataIndex].saldo??linhas[ctx.dataIndex].saldoParcial)!=null,
            anchor:"end",align:"end",formatter:(v:number)=>numero.format(v),color:"#18392b",font:{weight:"bold"}},
          tooltip:{displayColors:false,backgroundColor:"#10362d",callbacks:{label:()=>"",beforeBody:items=>{
            const m=linhas[items[0].dataIndex];
            return ["Chuva · "+mm(m.chuva)+(m.diasEstimados?" (inclui estimativas)":""),"Dias com estimativa · "+m.diasEstimados,
              "Cobertura após complemento · "+m.diasChuvaCompleta+"/"+m.dias+" dias","Irrigação · "+mm(m.irrigacao),"Aporte completo · "+mm(m.aporte),
              "Origem · "+(m.campos.join(", ") || "Campo indisponível")+" · "+m.pontos.length+" pontos",
              "ETo · "+mm(m.eto), "Fases · "+(m.fases.join(", ") || "Não identificadas"),
              "ETc · "+mm(m.etc),"Saldo completo · "+mm(m.saldo),
              "Saldo parcial · "+mm(m.saldoParcial)+" ("+m.diasComparaveis+" dias comparáveis)"];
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

type Props = { meses:MesAgua[]; inicio:string; fim:string; safra:string; hoje:string;
  lotes:{chave:string;area:number|null}[]; ciclos:CicloCana[]; meteo:MeteoDia[];
  historico:HistoricoCampo[]; dias:DiaCampo[]; aviso:string; avisoEto:string;
  avisoCampos:string; avisoCiclo:string; armazenamento:string };

export function BalancoHidricoBiometria(p:Props) {
  const [modo,setModo] = useState<ModoMeteo>("historico");
  const [config,setConfig] = useState<ConfigKc>(()=>{
    try {
      const salvo=JSON.parse(localStorage.getItem(p.armazenamento)||"null");
      if (salvo?.coeficientes && salvo?.faseMes)
        return {...salvo,coeficientes:{...kcReferencia,...Object.fromEntries(Object.entries(salvo.coeficientes).filter(([,v])=>typeof v==="string" && Number(v.replace(",","."))>0))}};
    } catch { /* Armazenamento indisponível. */ }
    return {coeficientes:{...kcReferencia},faseMes:{}};
  });
  const [erro,setErro]=useState(false);
  function editar(proxima:ConfigKc) {
    setConfig(proxima);
    try {localStorage.setItem(p.armazenamento,JSON.stringify(proxima));setErro(false);}
    catch {setErro(true);}
  }
  const r=balancoDiario({...p,modo,config,irrigacaoDisponivel:!p.aviso,chuvaDisponivel:!p.avisoCampos});
  const cards=[
    ["Precipitação",r.chuva],["Irrigação acumulada",r.irrigacao],["Aporte hídrico",r.aporte],
    ["Evapotranspiração de referência · ETo",r.eto],["Evapotranspiração da cultura · ETc",r.etc],["Saldo hídrico simplificado",r.saldo],
  ] as const;
  return <article className="bio-table-section bio-agua bio-balanco">
    <h3>Balanço Hídrico Agrícola</h3>
    <small>Safra {p.safra} · {data(p.inicio)} a {data(p.fim)}</small>
    <div className="bio-chart-mode" role="group" aria-label="Origem meteorológica">
      {(["historico","previsao"] as const).map(m=><button key={m} type="button" aria-pressed={modo===m}
        className={modo===m?"is-active":""} onClick={()=>setModo(m)}>{m==="historico"?"Histórico":"Previsão"}</button>)}
    </div>
    <small>{modo==="historico"?"Chuva observada por Campo · ETo histórica Open-Meteo":"Chuva e ETo previstas pela Open-Meteo · a partir de hoje"}</small>
    {!r.linhas.length ? <p role="status">Nenhum dia deste tipo no período selecionado.</p> : <>
      <div className="bio-agua-cards">{cards.map(([nome,n])=><div key={nome}>{nome}
        <strong style={nome.startsWith("Saldo") && n!=null?{color:n<0?"#b72b38":"#176841"}:undefined}>{mm(n)}</strong>
        {r.diasEstimados>0 && ["Precipitação","Aporte hídrico","Saldo hídrico simplificado"].includes(nome) && <small>Inclui estimativas</small>}
      </div>)}<div>Atendimento da demanda hídrica
        <strong>{r.atendimento==null?"—":numero.format(r.atendimento)+"%"}</strong>
        {r.atendimento!=null && r.diasEstimados>0 && <small>Inclui estimativas</small>}
        {r.atendimento==null && r.atendimentoParcial!=null && <small>Parcial · {numero.format(r.atendimentoParcial)}% em {r.diasComparaveis} dias comparáveis</small>}
      </div>
        {r.saldoParcial!=null && <div>Saldo nos dias comparáveis
          <strong>{mm(r.saldoParcial)}</strong><small>{r.diasComparaveis} dias com chuva observada em todos os Campos e ETc disponível</small></div>}
      </div>
      {modo==="historico" && <div className="bio-cobertura-chuva">
        <strong>Cobertura pluviométrica observada · {r.coberturaPluviometrica==null?"—":numero.format(r.coberturaPluviometrica)+"%"}</strong>
        <progress max={100} value={r.coberturaPluviometrica??0} aria-label="Cobertura pluviométrica observada"/>
        <small>{r.diasEstimados} de {r.dias} dias com complemento Open-Meteo · cobertura após complemento {r.coberturaComplementada==null?"—":numero.format(r.coberturaComplementada)+"%"} · ponderada pela área</small>
      </div>}
      <div className="bio-agua-graficos"><Grafico linhas={r.linhas}/><Grafico linhas={r.linhas} saldo/></div>
      {(p.aviso || p.avisoEto || p.avisoCampos || p.avisoCiclo || r.linhas.some(m=>m.faltas.length>0)) &&
        <details><summary>Disponibilidade dos dados</summary><div className="bio-balanco-notas">
          {[p.aviso,p.avisoEto,p.avisoCampos,p.avisoCiclo].filter(Boolean).map(a=><div key={a}>{a}</div>)}
          {r.linhas.filter(m=>m.faltas.length).map(m=><div key={m.mes}>{mesNome(m.mes)} · Faltam: {m.faltas.join("; ")}.
            {m.datasIncompletas.length>0 && " Dias: "+m.datasIncompletas.map(d=>d.slice(8)).join(", ")+ "."}</div>)}
        </div></details>}
      <details><summary>Origem da precipitação por mês</summary>
        {r.linhas.map(m=><p key={m.mes}>{mesNome(m.mes)} · {modo==="previsao"?"Open-Meteo":(m.campos.join(", ")||"Campo não identificado")+" · "+m.pontos.length+" pontos · "+m.diasEstimados+" dias complementados"}</p>)}
      </details>
      <details><summary>Configurar Kc por fase de desenvolvimento</summary>
        <p>Fase estimada pelos dias desde o plantio ou último corte. Os limites de 60, 180 e 330 dias são indicativos. Ajuste a fase mensal quando necessário. Os coeficientes de referência podem ser alterados.</p>
        <div className="bio-kc">{fases.map(f=><label key={f}>{f}
          <input inputMode="decimal" placeholder={kcReferencia[f] || "Interpolado"} value={config.coeficientes[f]??""}
            onChange={e=>editar({...config,coeficientes:{...config.coeficientes,[f]:e.target.value}})}/>
        </label>)}</div>
        <div className="bio-kc">{r.linhas.map(m=><label key={m.mes}>{mesNome(m.mes)}
          <select value={config.faseMes[m.mes]??""} onChange={e=>editar({...config,faseMes:{...config.faseMes,[m.mes]:e.target.value}})}>
            <option value="">Automática por talhão</option>{fases.map(f=><option key={f}>{f}</option>)}
          </select></label>)}</div>
        {erro && <p role="alert">Não foi possível salvar no navegador.</p>}
      </details>
      <small>Chuva estimada pela Open-Meteo onde falta medição. Sem apontamento de irrigação no histórico, considera-se zero registrado. Saldo = chuva + irrigação − ETc. Atendimento = aporte / ETc × 100. Barras de saldo claras representam somente dias comparáveis. O balanço não considera a reserva de água no solo.</small>
    </>}
  </article>;
}
