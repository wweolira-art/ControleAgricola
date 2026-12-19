import { useEffect, useState } from "react";
import { api, type AnaliseBiometricaRegistro } from "../../api";
import "./operacoesBiometria.css";
import { laminaAcumulada, type Agua } from "../../lib/laminaBiometria";

type Lote = { FAZENDA:number; TALHAO:number };
type Chuva = { FAZENDA:number; DIA:string; MM:number };
type Solo = Lote & { DIA:string; SOMA:number; N:number };
type Produto = Lote & { DIA:string; OPERACAO:string; PRODUTO:string; UNIDADE:string; HECTARES:number; QUANTIDADE:number|null };
type Props = { rows:AnaliseBiometricaRegistro[]; inicio:string; fim:string; revisao:string;
  fazendas:string[]; talhao:string; restringirAmostra:boolean };
const chave = (r:Lote) => Number(r.FAZENDA)+":"+Number(r.TALHAO);
const num = (n?:number|null) => n==null || !Number.isFinite(n) ? "—" : n.toLocaleString("pt-BR",{maximumFractionDigits:2});
const data = (s:string) => s.split("-").reverse().join("/");
const grupos = ["Adubação","Aplicação de calcário","Aplicação de gesso","Tratamento de soqueira"];
function grupo(r:Produto) {
  if (/soqueir/i.test(r.OPERACAO)) return 3;
  if (/calc.r/i.test(r.OPERACAO)) return 1;
  if (/gess/i.test(r.OPERACAO)) return 2;
  return 0;
}

function useFonte<T>(fonte:string,{inicio,fim,revisao}:Props) {
  const [estado,set] = useState<{itens:T[];aviso:string}>({itens:[],aviso:"Consultando…"});
  useEffect(()=>{
    let ativo=true;
    set({itens:[],aviso:"Consultando…"});
    api.operacoesBiometria<T>(fonte,inicio,fim).then(itens=>{
      if (ativo) set({itens,aviso:""});
    }).catch(()=>{if (ativo) set({itens:[],aviso:"Consulta indisponível"});});
    return ()=>{ativo=false;};
  },[fonte,inicio,fim,revisao]);
  return estado;
}

export function OperacoesBiometria(props:React.PropsWithChildren<Props>) {
  const agua=useFonte<Agua>("irrigacao",props);
  const chuva=useFonte<Chuva>("chuva",props);
  const solo=useFonte<Solo>("solo",props);
  const produtos=useFonte<Produto>("produtos",props);
  const lotes=new Map<string,AnaliseBiometricaRegistro>();
  for(const r of props.rows) {
    const k=Number(r.fazenda)+":"+Number(r.talhao);
    if ((lotes.get(k)?.data ?? "")<r.data) lotes.set(k,r);
  }
  const fazendas=new Set([...lotes.values()].map(r=>Number(r.fazenda)));
  const porDia=new Map<string,number[]>();
  const totais=new Map<number,number>();
  for(const r of chuva.itens) {
    if (!fazendas.has(+r.FAZENDA)) continue;
    totais.set(+r.FAZENDA,(totais.get(+r.FAZENDA)??0)+r.MM);
    const dia=porDia.get(r.DIA)??[];
    dia.push(r.MM);
    porDia.set(r.DIA,dia);
  }
  const dias=[...porDia].map(([dia,mm])=>({dia,mm:mm.reduce((s,n)=>s+n,0)/mm.length,n:mm.length}));
  const pico=Math.max(1,...dias.map(d=>d.mm));
  const selecionadas = new Set(props.fazendas.map(Number));
  const apontamentos = agua.itens.filter(r =>
    selecionadas.has(+r.FAZENDA) &&
    (!props.talhao || Number(props.talhao) === +r.TALHAO) &&
    (!props.restringirAmostra || lotes.has(chave(r))));
  const irrig = new Map(apontamentos.map(r => [chave(r), laminaAcumulada([r])]));
  const {area:ha, mm} = laminaAcumulada(apontamentos);
  const medidas=new Map(solo.itens.map(r=>[chave(r),r]));
  let soma=0,n=0;
  const linhas=[...lotes].map(([k,r])=>{
    const a=irrig.get(k), s=medidas.get(k);
    if (s) {soma+=s.SOMA;n+=s.N;}
    return <tr key={k}><td>{r.fazendaLabel}</td><td>{r.talhao}</td><td>{num(r.tch)}</td>
      <td>{num(a?.mm)}</td><td>{num(a?.area || null)}</td>
      <td>{num(totais.get(+r.fazenda))}</td><td>{s?data(s.DIA):"—"}</td><td>{num(s?s.SOMA/s.N:null)}</td></tr>;
  });
  const aplicacoes=produtos.itens.filter(r=>lotes.has(chave(r)));
  const cards=[
    ["Lâmina acumulada",mm!=null?num(mm)+" mm/ha":"—",agua.aviso||"Volume ÷ área aplicada ÷ 10 nas fazendas da biometria"],
    ["Área irrigada acumulada",irrig.size && ha?num(ha)+" ha":"—",agua.aviso||"Inclui reaplicações"],
    ["Precipitação acumulada",dias.length?num(dias.reduce((v,d)=>v+d.mm,0))+" mm":"—",chuva.aviso||"Soma das médias diárias das fazendas com leitura"],
    ["Compactação média",n?num(soma/n)+" kPa":"—",solo.aviso||"Última avaliação de cada talhão até a data final"],
  ];
  return <>
    {(lotes.size > 0 || ha > 0) && <div className="bio-kpis" aria-label="Água, solo e manejo">{cards.map(([nome,valor,nota])=><article className="bio-kpi" key={nome}>
      <span>{nome}</span><strong>{valor}</strong><small>{nota}</small></article>)}</div>}
    {props.children}
    {lotes.size > 0 && <section className="bio-operacoes">
    <h3>Água, solo e manejo</h3>
    <article className="bio-table-section">
      <h3>Precipitação diária (mm)</h3>
      {dias.length?<div className="bio-chuva">{dias.map(d=><div key={d.dia} title={data(d.dia)+" · "+d.n+" fazenda(s) com leitura"}>
        <b>{num(d.mm)}</b><i style={{height:100*d.mm/pico}}/><span>{data(d.dia).slice(0,5)}</span></div>)}</div>
        :<p>{chuva.aviso||"Sem leituras para as fazendas selecionadas."}</p>}
      <h3>Resultados por talhão</h3>
      <small>Última biometria do período. A chuva é medida por fazenda. O traço indica ausência de dados.</small>
      <div className="bio-op-scroll"><table><thead><tr>{["Fazenda","Talhão","TCH (t/ha)","Lâmina (mm)","Irrigação (ha)","Chuva (mm)","Avaliação do solo","Média (kPa)"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{linhas}</tbody></table></div>
    </article>
    <article className="bio-table-section"><h3>Aplicação de insumos</h3>
      {produtos.aviso || grupos.map((g,i)=>{
        const itens=aplicacoes.filter(r=>grupo(r)===i);
        return <details key={g} open={!!itens.length}><summary>{g} · {itens.length}</summary>
          {!itens.length?<p>Sem aplicações no período.</p>:<div className="bio-op-scroll"><table>
            <thead><tr>{["Produto","Fazenda","Talhão","Data","Dose por ha","Área (ha)","Operação"].map(x=><th key={x}>{x}</th>)}</tr></thead>
            <tbody>{itens.map((r,j)=><tr key={j}><td>{r.PRODUTO}</td><td>{lotes.get(chave(r))?.fazendaLabel}</td><td>{r.TALHAO}</td>
              <td>{data(r.DIA)}</td><td>{r.HECTARES>0 && r.QUANTIDADE!=null ? num(r.QUANTIDADE/r.HECTARES)+" "+(r.UNIDADE??"")+"/ha":"—"}</td>
              <td>{num(r.HECTARES)}</td><td>{r.OPERACAO}</td></tr>)}</tbody>
          </table></div>}</details>;
      })}
    </article>
    </section>}
  </>;
}
