import { InsumosBiometria } from "./InsumosBiometria";
import type { Produto } from "../../lib/insumosBiometria";
import { ChuvaBiometria } from "./ChuvaBiometria";
import { resumirChuva, periodosChuva, type Chuva, type ModoChuva } from "../../lib/chuvaBiometria";
import { useEffect, useState } from "react";
import { api, type AnaliseBiometricaRegistro } from "../../api";
import "./operacoesBiometria.css";
import { periodoIrrigacao, resumoIrrigacao, type Agua } from "../../lib/laminaBiometria";
import { IrrigacaoBiometria } from "./IrrigacaoBiometria";

type Lote = { FAZENDA:number; TALHAO:number };

type Solo = Lote & { DIA:string; SOMA:number; N:number };
type Props = { rows:AnaliseBiometricaRegistro[]; inicio:string; fim:string; revisao:string;
  safra:string; filtroSafra:React.ReactNode };
const chave = (r:Lote) => Number(r.FAZENDA)+":"+Number(r.TALHAO);
const num = (n?:number|null) => n==null || !Number.isFinite(n) ? "—" : n.toLocaleString("pt-BR",{maximumFractionDigits:2});
function useFonte<T>(fonte:string,{inicio,fim,revisao}:Props,safra?:string) {
  const [estado,set] = useState<{itens:T[];aviso:string}>({itens:[],aviso:"Consultando…"});
  useEffect(()=>{
    if (!inicio || !fim || inicio > fim) {
      set({itens:[],aviso:"Confira as datas inicial e final nos filtros da análise."});
      return;
    }
    let ativo=true;
    set({itens:[],aviso:"Consultando…"});
    api.operacoesBiometria<T>(fonte,inicio,fim,safra).then(itens=>{
      if (ativo) set({itens,aviso:""});
    }).catch(()=>{if (ativo) set({itens:[],aviso:"Consulta indisponível"});});
    return ()=>{ativo=false;};
  },[fonte,inicio,fim,revisao,safra]);
  return estado;
}

export function OperacoesBiometria(props:React.PropsWithChildren<Props>) {
  const periodo = periodoIrrigacao(props.inicio, props.fim, props.safra);
  const agua=useFonte<Agua>("irrigacao",{...props,...periodo},props.safra);
  const hoje = new Date().toLocaleDateString("sv-SE", {timeZone: "America/Sao_Paulo"});
  const [modoChuva, setModoChuva] = useState<ModoChuva>("safra");
  // Carrega os dois comparativos juntos para alternar sem nova consulta ao Oracle.
  const inicioAnterior = [periodosChuva(hoje, "safra").inicioAnterior, periodosChuva(hoje, "ano").inicioAnterior].sort()[0];
  const chuva = useFonte<Chuva>("chuva", {...props,
    inicio: props.inicio < inicioAnterior ? props.inicio : inicioAnterior,
    fim: props.fim > hoje ? props.fim : hoje,
  });
  const solo=useFonte<Solo>("solo",props);
  const produtos=useFonte<Produto>("produtos",props);
  const lotes=new Map<string,AnaliseBiometricaRegistro>();
  for(const r of props.rows) {
    const k=Number(r.fazenda)+":"+Number(r.talhao);
    if ((lotes.get(k)?.data ?? "")<r.data) lotes.set(k,r);
  }
  const fazendas=new Set([...lotes.values()].map(r=>Number(r.fazenda)));
  const resumo = resumirChuva(chuva.itens, fazendas, props.inicio, props.fim, hoje, modoChuva);
  const lotesSafra = new Map(props.rows.filter(r => r.data >= periodo.inicio && r.data <= periodo.fim)
    .map(r => [Number(r.fazenda)+":"+Number(r.talhao), r]));
  const fazendasSafra = new Set([...lotesSafra.values()].map(r => Number(r.fazenda)));
  const chuvaSafra = periodo.inicio === props.inicio && periodo.fim === props.fim ? resumo :
    resumirChuva(chuva.itens, fazendasSafra, periodo.inicio, periodo.fim, hoje);
  const irrigacao = resumoIrrigacao(agua.itens, lotesSafra, periodo.inicio, periodo.fim, chuvaSafra.chuvaMensal);
  const medidas=new Map(solo.itens.map(r=>[chave(r),r]));
  let soma=0,n=0;
  for (const k of lotes.keys()) {
    const s = medidas.get(k);
    if (s) {soma+=s.SOMA;n+=s.N;}
  }
  const aplicacoes=produtos.itens.filter(r=>lotes.has(chave(r)));
  const cards=[
    ["Precipitação acumulada",resumo.periodo != null ? num(resumo.periodo)+" mm":"—",chuva.aviso||"Soma das médias diárias das fazendas com leitura"],
    ["Compactação média",n?num(soma/n)+" kPa":"—",solo.aviso||"Última avaliação de cada talhão até a data final"],
  ];
  return <>
    {lotes.size > 0 && <div className="bio-kpis" aria-label="Água, solo e manejo">{cards.map(([nome,valor,nota])=><article className="bio-kpi" key={nome}>
      <span>{nome}</span><strong>{valor}</strong><small>{nota}</small></article>)}</div>}
    {props.children}
    {lotes.size > 0 && <section className="bio-operacoes">
    <h3>Água, solo e manejo</h3>
    <IrrigacaoBiometria resumo={irrigacao} aviso={agua.aviso} avisoChuva={chuva.aviso} periodo={periodo} filtroSafra={props.filtroSafra} />
    <ChuvaBiometria resumo={resumo} aviso={chuva.aviso} onModo={setModoChuva} />
    <InsumosBiometria itens={aplicacoes} aviso={produtos.aviso}
      fazenda={r => lotes.get(chave(r))?.fazendaLabel ?? String(r.FAZENDA)} />
    </section>}
  </>;
}
