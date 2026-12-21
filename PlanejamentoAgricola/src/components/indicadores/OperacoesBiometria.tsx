import { InsumosBiometria } from "./InsumosBiometria";
import type { Produto } from "../../lib/insumosBiometria";
import { ChuvaBiometria } from "./ChuvaBiometria";
import { resumirChuva, periodosChuva, type Chuva, type ModoChuva } from "../../lib/chuvaBiometria";
import { useEffect, useState } from "react";
import { api, type AnaliseBiometricaRegistro } from "../../api";
import "./operacoesBiometria.css";
import { periodoIrrigacao, resumoIrrigacao, type Agua } from "../../lib/laminaBiometria";
import { IrrigacaoBiometria } from "./IrrigacaoBiometria";
import { BalancoHidricoBiometria } from "./BalancoHidricoBiometria";
import type { CicloCana } from "../../lib/balancoDiario";
import type { IrrigacaoDia } from "../../lib/balancoTalhoes";
import { chuvaPorFazenda, type DiaCampo, type HistoricoCampo } from "../../lib/chuvaCampo";
import { useApp } from "../../store";
import { datasSafraBiometria, safraBiometria } from "../../lib/periodo-biometria";

type Lote = { FAZENDA:number; TALHAO:number };

type Solo = Lote & { DIA:string; SOMA:number; N:number };
type Props = { rows:AnaliseBiometricaRegistro[]; inicio:string; fim:string; revisao:string; kpisIniciais?:React.ReactNode };
const chave = (r:Lote) => Number(r.FAZENDA)+":"+Number(r.TALHAO);
const num = (n?:number|null) => n==null || !Number.isFinite(n) ? "—" : n.toLocaleString("pt-BR",{maximumFractionDigits:2});
function useFonte<T>(fonte:string,{inicio,fim,revisao}:Props,safra?:string, ativa=true) {
  const [estado,set] = useState<{itens:T[];aviso:string}>({itens:[],aviso:"Consultando…"});
  useEffect(()=>{
    if (!ativa) return;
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
  },[fonte,inicio,fim,revisao,safra,ativa]);
  return estado;
}

function useChuvaCampos(inicio:string,fim:string,revisao:string) {
  const [estado,setEstado]=useState<{itens:Chuva[];aviso:string}>({itens:[],aviso:"Consultando pluviômetros…"});
  useEffect(()=>{
    let ativo=true;
    if (!inicio || !fim || inicio>fim) {setEstado({itens:[],aviso:"Período inválido."});return;}
    const partes:{inicio:string;fim:string}[]=[];
    for (let t=Date.parse(inicio+"T00:00:00Z");t<=Date.parse(fim+"T00:00:00Z");t+=365*86400000) {
      partes.push({inicio:new Date(t).toISOString().slice(0,10),
        fim:new Date(Math.min(t+364*86400000,Date.parse(fim+"T00:00:00Z"))).toISOString().slice(0,10)});
    }
    setEstado({itens:[],aviso:"Consultando pluviômetros…"});
    Promise.all(partes.map(p=>api.chuvaCampoBiometria(p.inicio,p.fim))).then(rs=>{
      if (!ativo) return;
      const historico=rs.flatMap(r=>r.historico), dias=rs.flatMap(r=>r.dias);
      setEstado({itens:chuvaPorFazenda(dias,historico),aviso:""});
    }).catch(()=>{if (ativo) setEstado({itens:[],aviso:"Consulta de pluviômetros indisponível."});});
    return ()=>{ativo=false;};
  },[inicio,fim,revisao]);
  return estado;
}

function areasPorFazenda(lotes:{chave:string;area:number|null}[]) {
  const areas=new Map<number,number>();
  for (const l of lotes) {
    const f=Number(l.chave.split(":")[0]);
    if (l.area!=null && l.area>0) areas.set(f,(areas.get(f)??0)+l.area);
  }
  return areas;
}

function PainelIrrigacao(props: Props & {
  hoje:string; chuva:{itens:Chuva[];aviso:string}; inicioChuva:string; fimChuva:string;
  lotes:Map<string,AnaliseBiometricaRegistro>;
  onArea:(area:number|null)=>void;
}) {
  const {safras} = useApp();
  const [escolha, setEscolha] = useState("");
  const automatica = safraBiometria(props.fim || props.hoje);
  const safra = escolha || automatica;
  const periodo = escolha ? datasSafraBiometria(escolha, props.hoje)
    : periodoIrrigacao(props.inicio, props.fim, automatica);
  const atual = safraBiometria(props.hoje);
  const anterior = safraBiometria(datasSafraBiometria(atual, props.hoje).inicio.slice(0,4) + "-08-31");
  const opcoes = [...new Set([...safras.map(s => s.code), atual, anterior, safra, automatica])].sort().reverse();
  const filtro = <label>Safra da irrigação
    <select value={escolha} onChange={e => setEscolha(e.target.value)}>
      <option value="">Período da aba ({automatica})</option>
      {opcoes.map(codigo => <option key={codigo} value={codigo}>{codigo}</option>)}
    </select>
  </label>;
  const agua = useFonte<Agua>("irrigacao",{...props,...periodo},safra);
  const irrigacaoBalanco = useFonte<IrrigacaoDia>("irrigacao-balanco",{...props,...periodo},safra);
  const fora = periodo.inicio < props.inicioChuva || periodo.fim > props.fimChuva;
  const historico = useFonte<Chuva>("chuva",{...props,...periodo},undefined,fora);
  const chuva = fora ? historico : props.chuva;
  const fazendas = new Set([...props.lotes.values()].map(r => Number(r.fazenda)));
  const codigos = [...fazendas].sort((a,b)=>a-b).join(",");
  const [meteo,setMeteo] = useState<{
    rows:Awaited<ReturnType<typeof api.meteoBiometria>>["rows"]; avisos:string[]; chave:string
  }>({rows:[],avisos:[],chave:""});
  const chaveMeteo = periodo.inicio+"|"+periodo.fim+"|"+codigos;
  useEffect(()=>{
    let ativo=true;
    if (!codigos || !periodo.inicio || !periodo.fim || periodo.inicio>periodo.fim) return;
    const lista=codigos.split(",").map(Number);
    Promise.all(Array.from({length:Math.ceil(lista.length/20)},(_,i)=>
      api.meteoBiometria(periodo.inicio,periodo.fim,lista.slice(i*20,i*20+20))
        .catch(()=>({rows:[],avisos:["Falha ao consultar Open-Meteo."]})))).then(resultados=>{
          if (ativo) setMeteo({rows:resultados.flatMap(r=>r.rows),avisos:resultados.flatMap(r=>r.avisos),chave:chaveMeteo});
        });
    return ()=>{ativo=false;};
  },[periodo.inicio,periodo.fim,codigos,chaveMeteo]);
  const carregou=meteo.chave===chaveMeteo;
  const registros=carregou?meteo.rows:[];
  const avisoMeteo=!carregou?"Consultando Open-Meteo…":meteo.avisos.join(" · ");
  const [ciclo,setCiclo]=useState<{safra:string;rows:CicloCana[];aviso:string}>({safra:"",rows:[],aviso:""});
  useEffect(()=>{
    let ativo=true;
    api.ciclosBiometria(safra).then(rows=>{if (ativo) setCiclo({safra,rows,aviso:""});})
      .catch(()=>{if (ativo) setCiclo({safra,rows:[],aviso:"Cadastro de plantio e corte indisponível."});});
    return ()=>{ativo=false;};
  },[safra,props.revisao]);
  const chaveCampo=periodo.inicio+"|"+periodo.fim;
  const [camposChuva,setCamposChuva]=useState<{
    chave:string; historico:HistoricoCampo[]; dias:DiaCampo[]; aviso:string
  }>({chave:"",historico:[],dias:[],aviso:"Consultando pluviômetros por Campo…"});
  useEffect(()=>{
    let ativo=true;
    if (!periodo.inicio || !periodo.fim || periodo.inicio>periodo.fim) return;
    api.chuvaCampoBiometria(periodo.inicio,periodo.fim).then(r=>{
      if (ativo) setCamposChuva({...r,chave:chaveCampo,aviso:""});
    }).catch(()=>{
      if (ativo) setCamposChuva({chave:chaveCampo,historico:[],dias:[],aviso:"Consulta de pluviômetros indisponível."});
    });
    return ()=>{ativo=false;};
  },[periodo.inicio,periodo.fim,chaveCampo]);
  const campoAtual=camposChuva.chave===chaveCampo ? camposChuva : null;
  const areasAgua=new Map(agua.itens.map(r=>[r.FAZENDA+":"+r.TALHAO,r.HECTARES]));
  const lotesChuva=[...props.lotes].map(([chave,r])=>({
    chave,area:areasAgua.get(chave) != null && areasAgua.get(chave)!>0 ? areasAgua.get(chave)! : r.areaHa
  }));
  const {chuvaMensal} = resumirChuva(chuva.itens, fazendas, periodo.inicio, periodo.fim, props.hoje, "safra", areasPorFazenda(lotesChuva));
  const resumo = resumoIrrigacao(agua.itens, props.lotes, periodo.inicio, periodo.fim, chuvaMensal);
  const areaAplicada=agua.aviso || !resumo.talhoes ? null : resumo.area;
  useEffect(()=>{props.onArea(areaAplicada);},[areaAplicada,props.onArea]);
  const armazenamento = "biometria:kc:" + safra + ":" + [...props.lotes.keys()].sort().join(",");
  return <>
    <IrrigacaoBiometria resumo={resumo} aviso={agua.aviso} avisoChuva={chuva.aviso}
      periodo={periodo} filtroSafra={filtro} />
    <BalancoHidricoBiometria key={armazenamento} armazenamento={armazenamento} irrigacoes={irrigacaoBalanco.itens}
      {...periodo} hoje={props.hoje} safra={safra}
      lotes={lotesChuva} ciclos={ciclo.safra===safra?ciclo.rows:[]} meteo={registros}
      historico={campoAtual?.historico ?? []} dias={campoAtual?.dias ?? []}
      avisoCampos={campoAtual?.aviso ?? "Consultando pluviômetros por Campo…"}
      avisoCiclo={ciclo.safra===safra?ciclo.aviso:"Consultando cadastro dos talhões…"}
      aviso={irrigacaoBalanco.aviso} avisoEto={avisoMeteo}/>
  </>;
}

export function OperacoesBiometria(props:React.PropsWithChildren<Props>) {
  const [areaAplicada,setAreaAplicada]=useState<number|null>(null);
  const hoje = new Date().toLocaleDateString("sv-SE", {timeZone: "America/Sao_Paulo"});
  const [modoChuva, setModoChuva] = useState<ModoChuva>("safra");
  // Carrega os dois comparativos juntos para alternar sem nova consulta ao Oracle.
  const inicioAnterior = [periodosChuva(hoje, "safra").inicioAnterior, periodosChuva(hoje, "ano").inicioAnterior].sort()[0];
  const inicioChuva = props.inicio < inicioAnterior ? props.inicio : inicioAnterior;
  const fimChuva = props.fim > hoje ? props.fim : hoje;
  const chuva = useChuvaCampos(inicioChuva,fimChuva,props.revisao);
  const solo=useFonte<Solo>("solo",props);
  const produtos=useFonte<Produto>("produtos",props);
  const lotes=new Map<string,AnaliseBiometricaRegistro>();
  for(const r of props.rows) {
    const k=Number(r.fazenda)+":"+Number(r.talhao);
    if ((lotes.get(k)?.data ?? "")<r.data) lotes.set(k,r);
  }
  const fazendas=new Set([...lotes.values()].map(r=>Number(r.fazenda)));
  const resumo = resumirChuva(chuva.itens, fazendas, props.inicio, props.fim, hoje, modoChuva,
    areasPorFazenda([...lotes].map(([chave,r])=>({chave,area:r.areaHa}))));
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
    <div className="bio-kpis" aria-label="Indicadores da análise">{props.kpisIniciais}
      {lotes.size > 0 && <article className="bio-kpi">
        <span>Área irrigada</span><strong>{areaAplicada==null?"—":num(areaAplicada)+" ha"}</strong>
        <small>Irrigação acumulada · inclui reaplicações</small>
      </article>}
      {lotes.size > 0 && cards.map(([nome,valor,nota])=><article className="bio-kpi" key={nome}>
      <span>{nome}</span><strong>{valor}</strong><small>{nota}</small></article>)}
    </div>
    {props.children}
    {lotes.size > 0 && <section className="bio-operacoes">
    <h3>Água, solo e manejo</h3>
    <InsumosBiometria itens={aplicacoes} aviso={produtos.aviso}
      fazenda={r => lotes.get(chave(r))?.fazendaLabel ?? String(r.FAZENDA)} />
    <PainelIrrigacao {...props} hoje={hoje} lotes={lotes} chuva={chuva} inicioChuva={inicioChuva} fimChuva={fimChuva} onArea={setAreaAplicada} />
    <ChuvaBiometria resumo={resumo} aviso={chuva.aviso} onModo={setModoChuva} />
    </section>}
  </>;
}
