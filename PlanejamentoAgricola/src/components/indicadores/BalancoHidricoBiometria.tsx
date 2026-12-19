import {useEffect,useMemo,useRef,useState} from "react";
import {Chart,type ChartDataset} from "chart.js";
import type {} from "chartjs-plugin-datalabels";
import {fases,type ConfigKc} from "../../lib/balancoHidrico";
import {kcReferencia,type CicloCana,type MeteoDia,type ModoMeteo} from "../../lib/balancoDiario";
import {calcularBalancoTalhoes,consolidarBalancoTalhoes,type IrrigacaoDia,type TalhaoBalanco} from "../../lib/balancoTalhoes";
import type {DiaCampo,HistoricoCampo} from "../../lib/chuvaCampo";
import {AuditoriaBalanco} from "./AuditoriaBalanco";

const n=(v:number|null)=>v==null?"—":v.toLocaleString("pt-BR",{maximumFractionDigits:2});
const mm=(v:number|null)=>v==null?"—":n(v)+" mm";
const data=(s:string)=>s.split("-").reverse().join("/");
const mesNome=(mes:string)=>new Date(mes+"-01T12:00:00Z").toLocaleDateString("pt-BR",
  {month:"short",year:"2-digit",timeZone:"UTC"}).replace(". de ","/");
type Linha=ReturnType<typeof consolidarBalancoTalhoes>["linhas"][number];

function Grafico({linhas,saldo=false}:{linhas:Linha[];saldo?:boolean}) {
  const ref=useRef<HTMLCanvasElement>(null);
  const titulo=saldo?"Saldo hídrico mensal (mm)":"Água recebida e demanda da cultura (mm)";
  const disponivel=linhas.some(m=>saldo?m.saldo!=null:m.chuva!=null || m.irrigacao!=null || m.etc!=null);
  useEffect(()=>{
    if(!ref.current) return;
    const datasets:ChartDataset<"line"|"bar">[]=saldo?[
      {type:"bar",label:"Saldo",data:linhas.map(m=>m.saldo),
        backgroundColor:linhas.map(m=>m.saldo!=null && m.saldo<0?"#c33f42":"#208153")},
    ]:[
      {type:"bar",label:"Irrigação equivalente",data:linhas.map(m=>m.irrigacao),backgroundColor:"#197cb7",stack:"aporte",order:2},
      {type:"bar",label:"Precipitação",data:linhas.map(m=>m.chuva),backgroundColor:"#248356",stack:"aporte",order:2},
      {type:"line",label:"Demanda (ETc)",data:linhas.map(m=>m.etc),borderColor:"#b86b00",backgroundColor:"#b86b00",
        stack:"demanda",pointRadius:4,spanGaps:false,order:1},
    ];
    const chart=new Chart(ref.current,{type:"bar",data:{labels:linhas.map(m=>mesNome(m.mes)),datasets},
      options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:"index",intersect:false,axis:"x"},
        datasets:{bar:{maxBarThickness:54,borderRadius:4}},
        scales:{x:{stacked:true,grid:{display:false}},y:{stacked:true,beginAtZero:true,grace:"20%",ticks:{maxTicksLimit:6}}},
        plugins:{legend:{display:!saldo,position:"top",align:"start"},
          datalabels:{display:ctx=>saldo && linhas[ctx.dataIndex].saldo!=null,anchor:"end",align:"end",formatter:(v:number)=>n(v)},
          tooltip:{callbacks:{afterBody:items=>linhas[items[0].dataIndex].estimado?["Inclui estimativas ou dias sem apontamento de irrigação"]:[]}}}}});
    return ()=>chart.destroy();
  },[linhas,saldo]);
  return <section><h4>{titulo}</h4>{disponivel?<div className="bio-agua-scroll"><div style={{minWidth:linhas.length*76}}>
    <canvas ref={ref} role="img" aria-label={titulo}/></div></div>:<p>Dados insuficientes para este gráfico.</p>}</section>;
}

function Individual({talhoes}:{talhoes:TalhaoBalanco[]}) {
  const [chave,setChave]=useState("");
  const t=talhoes.find(x=>x.chave===chave)??talhoes[0];
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    if(!ref.current || !t) return;
    const chart=new Chart(ref.current,{type:"line",data:{labels:t.dias.map(d=>data(d.dia)),datasets:[{
      label:"Saldo acumulado (mm)",data:t.dias.map(d=>d.acumulado),borderColor:"#208153",pointRadius:1,
      segment:{borderColor:c=>(c.p1.parsed.y??0)<0?"#c33f42":"#208153"},spanGaps:false,
    }]},options:{responsive:true,maintainAspectRatio:false,animation:false,
      scales:{x:{ticks:{maxTicksLimit:10}},y:{title:{display:true,text:"mm"}}},
      plugins:{datalabels:{display:false}}}});
    return ()=>chart.destroy();
  },[t]);
  if(!t) return null;
  return <section><h4>Saldo acumulado individual</h4>
    <label>Talhão <select value={t.chave} onChange={e=>setChave(e.target.value)}>
      {talhoes.map(x=><option key={x.chave} value={x.chave}>{x.fazenda} / {x.talhao}</option>)}
    </select></label>
    {!t.dias.some(d=>d.acumulado!=null)?<p>Saldo acumulado indisponível por falta de dados.</p>:
      <div style={{height:240}}><canvas ref={ref} role="img" aria-label="Saldo acumulado individual"/></div>}
  </section>;
}

type Props={inicio:string;fim:string;safra:string;hoje:string; lotes:{chave:string;area:number|null}[];
  ciclos:CicloCana[];meteo:MeteoDia[];historico:HistoricoCampo[];dias:DiaCampo[];
  irrigacoes:IrrigacaoDia[];aviso:string;avisoEto:string;avisoCampos:string;avisoCiclo:string;armazenamento:string};

export function BalancoHidricoBiometria(p:Props) {
  const [modo,setModo]=useState<ModoMeteo>("historico");
  const [chave,setChave]=useState("");
  const [config,setConfig]=useState<ConfigKc>(()=>{
    try {
      const salvo=JSON.parse(localStorage.getItem(p.armazenamento)||"null");
      if(salvo?.coeficientes) return {coeficientes:{...kcReferencia,...salvo.coeficientes},faseMes:{}};
    } catch { /* Armazenamento indisponível. */ }
    return {coeficientes:{...kcReferencia},faseMes:{}};
  });
  const [erro,setErro]=useState(false);
  const todos=useMemo(()=>calcularBalancoTalhoes({inicio:p.inicio,fim:p.fim,hoje:p.hoje,modo,
    lotes:p.lotes,ciclos:p.ciclos,meteo:p.meteo,historico:p.historico,chuva:p.dias,
    irrigacoes:p.irrigacoes,irrigacaoDisponivel:!p.aviso,config}),
    [p.inicio,p.fim,p.hoje,modo,p.lotes,p.ciclos,p.meteo,p.historico,p.dias,p.irrigacoes,p.aviso,config]);
  const selecionados=useMemo(()=>chave && todos.some(t=>t.chave===chave)?todos.filter(t=>t.chave===chave):todos,[todos,chave]);
  const r=useMemo(()=>consolidarBalancoTalhoes(selecionados),[selecionados]);
  function editar(c:ConfigKc) {
    setConfig(c);
    try {localStorage.setItem(p.armazenamento,JSON.stringify(c));setErro(false);} catch {setErro(true);}
  }
  const cards=[["Precipitação",r.chuva],["Irrigação equivalente",r.irrigacao],["Aporte hídrico",r.aporte],
    ["ETo",r.eto],["ETc",r.etc],["Saldo hídrico",r.saldo]] as const;
  return <article className="bio-table-section bio-agua bio-balanco">
    <h3>Balanço Hídrico Agrícola</h3><small>Safra {p.safra} · {data(p.inicio)} a {data(p.fim)}</small>
    <div className="bio-chart-mode" role="group" aria-label="Origem meteorológica">
      {(["historico","previsao"] as const).map(m=><button key={m} type="button" aria-pressed={modo===m}
        className={modo===m?"is-active":""} onClick={()=>setModo(m)}>{m==="historico"?"Histórico":"Previsão"}</button>)}
    </div>
    <label>Talhão no balanço <select value={selecionados.length===1 && chave?selecionados[0].chave:""} onChange={e=>setChave(e.target.value)}>
      <option value="">Todos os selecionados</option>{todos.map(t=><option key={t.chave} value={t.chave}>{t.fazenda} / {t.talhao}</option>)}
    </select></label>
    {!r.linhas.length?<p role="status">Nenhum dia deste tipo no período selecionado.</p>:<>
      <div className="bio-agua-cards">{cards.map(([nome,v])=><div key={nome}>{nome}
        <strong style={nome==="Saldo hídrico" && v!=null?{color:v<0?"#b72b38":"#176841"}:undefined}>{mm(v)}</strong>
      </div>)}<div>Atendimento da demanda<strong>{r.atendimento==null?"—":n(r.atendimento)+"%"}</strong></div>
        <div>Saldo dos dias comparáveis<strong>{mm(r.saldoComparavel)}</strong>
          <small>Somente dias com aporte e ETc disponíveis em cada talhão.</small></div>
      <div>Área com saldo negativo<strong>{r.percentualAreaNegativa==null?"—":n(r.percentualAreaNegativa)+"%"}</strong></div></div>
      <div className="bio-cobertura-chuva"><strong>Cobertura pluviométrica observada · {n(r.cobertura)}%</strong>
        <progress max={100} value={r.cobertura??0} aria-label="Cobertura pluviométrica observada"/>
        <small>Média ponderada pela área · resultados podem incluir chuva estimada e irrigação sem apontamento.</small></div>
      <div className="bio-agua-graficos"><Grafico linhas={r.linhas}/><Grafico linhas={r.linhas} saldo/></div>
      <section><h4>Talhões com maior déficit</h4>
        {r.ranking.length?<div style={{overflow:"auto",maxHeight:260}}><table><thead><tr><th>Fazenda / talhão</th><th>Área (ha)</th><th>Saldo (mm)</th></tr></thead>
          <tbody>{r.ranking.map(t=><tr key={t.chave}><td><button type="button" onClick={()=>setChave(t.chave)}>{t.fazenda} / {t.talhao}</button></td>
            <td>{n(t.area)}</td><td style={{color:"#b72b38"}}>{n(t.saldo)}</td></tr>)}</tbody></table></div>:<p>Sem déficits calculados no período.</p>}
        {r.percentualAreaNegativa==null && <small>Área negativa indisponível enquanto houver talhões sem saldo calculado.</small>}
      </section>
      <Individual talhoes={selecionados}/>
      <AuditoriaBalanco talhoes={selecionados}/>
      <details><summary>Disponibilidade e metodologia</summary>
        {[p.aviso,p.avisoEto,p.avisoCampos,p.avisoCiclo].filter(Boolean).map((a,i)=><p key={i}>{a}</p>)}
        <p>Chuva observada por Campo, com complemento Open-Meteo quando falta leitura. ETo representa a localização da fazenda. A fase é estimada por dias desde o plantio ou último corte disponível.</p>
        <p>Lâmina aplicada = volume ÷ (área irrigada × 10). Lâmina equivalente = volume ÷ (área física × 10). Sem apontamento histórico, zero representa apenas o volume registrado. A consolidação pondera pela área física.</p>
      </details>
      <details><summary>Configurar Kc por fase</summary>
        <p>As fases são estimadas individualmente pelos limites indicativos de 60, 180 e 330 dias. Ajuste os coeficientes de referência se necessário.</p>
        <div className="bio-kc">{fases.map(f=><label key={f}>{f}<input inputMode="decimal" value={config.coeficientes[f]??""}
          onChange={e=>editar({...config,coeficientes:{...config.coeficientes,[f]:e.target.value}})}/></label>)}</div>
        {erro && <p role="alert">Não foi possível salvar no navegador.</p>}
      </details>
      <small>Saldo = chuva + irrigação equivalente − ETc. O cálculo não considera a reserva de água no solo.</small>
    </>}
  </article>;
}
