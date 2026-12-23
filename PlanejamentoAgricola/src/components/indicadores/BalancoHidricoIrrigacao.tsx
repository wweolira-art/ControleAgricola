import {useEffect,useMemo,useRef,useState} from "react";
import {api} from "../../api";
import type {CicloCana} from "../../lib/balancoDiario";
import type {IrrigacaoDia} from "../../lib/balancoTalhoes";
import type {DiaCampo,HistoricoCampo} from "../../lib/chuvaCampo";
import {datasSafraBiometria} from "../../lib/periodo-biometria";
import {BalancoHidricoBiometria} from "./BalancoHidricoBiometria";

type Dados={
  inicio:string;fim:string;safra:string;ciclos:CicloCana[];
  lotes:{chave:string;area:number|null}[];irrigacoes:IrrigacaoDia[];
  historico:HistoricoCampo[];dias:DiaCampo[];
  meteo:Awaited<ReturnType<typeof api.meteoBiometria>>["rows"];
  aviso:string;avisoEto:string;avisoCampos:string;avisoCiclo:string;
};
const hojeLocal=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"America/Sao_Paulo"});

export function BalancoHidricoIrrigacao({safra, fazendas}:{
  safra:string;fazendas:{codFazenda:number;descricao:string}[];
}) {
  const hoje=hojeLocal();
  const periodo=useMemo(()=>datasSafraBiometria(safra,hoje),[safra,hoje]);
  const limite=useMemo(()=>datasSafraBiometria(safra,""),[safra]);
  const [inicio,setInicio]=useState(periodo.inicio),[fim,setFim]=useState(periodo.fim);
  const [faz,setFaz]=useState(""),[tal,setTal]=useState("");
  const [ciclos,setCiclos]=useState<CicloCana[]>([]);
  const [dados,setDados]=useState<Dados|null>(null);
  const [loading,setLoading]=useState(false),[erro,setErro]=useState("");
  const request=useRef(0);
  useEffect(()=>{
    let ativo=true;
    request.current++;
    setInicio(periodo.inicio);setFim(periodo.fim);setFaz("");setTal("");
    setDados(null);setCiclos([]);setLoading(false);setErro("");
    if(safra) api.ciclosBiometria(safra).then(r=>{if(ativo)setCiclos(r);})
      .catch(()=>{if(ativo)setErro("Não foi possível consultar o cadastro dos talhões.");});
    return ()=>{ativo=false;request.current++;};
  },[safra,periodo.inicio,periodo.fim]);
  const opcoesFaz=useMemo(()=>{
    const nomes=new Map(fazendas.map(f=>[Number(f.codFazenda),f.descricao]));
    return [...new Set(ciclos.map(c=>c.FAZENDA))].sort((a,b)=>a-b)
      .map(id=>({id,nome:nomes.get(id)??String(id)}));
  },[ciclos,fazendas]);
  const opcoesTal=useMemo(()=>[...new Set(ciclos.filter(c=>!faz || String(c.FAZENDA)===faz)
    .map(c=>c.TALHAO))].sort((a,b)=>a-b),[ciclos,faz]);
  function alterar(fn:()=>void) {
    request.current++;setLoading(false);setDados(null);setErro("");fn();
  }
  async function consultar() {
    if(!safra || !inicio || !fim || inicio>fim || inicio<limite.inicio || fim>limite.fim) {
      setErro("Informe um período válido dentro da safra.");return;
    }
    const id=++request.current;
    setLoading(true);setErro("");setDados(null);
    try {
      const [cs,ir,chuva]=await Promise.all([
        api.ciclosBiometria(safra),
        api.operacoesBiometria<IrrigacaoDia>("irrigacao-balanco",inicio,fim,safra)
          .then(itens=>({itens,aviso:""})).catch(()=>({itens:[] as IrrigacaoDia[],aviso:"Apontamentos de irrigação indisponíveis."})),
        api.chuvaCampoBiometria(inicio,fim).then(r=>({...r,aviso:""}))
          .catch(()=>({historico:[] as HistoricoCampo[],dias:[] as DiaCampo[],aviso:"Consulta de pluviômetros indisponível."}))
      ]);
      if(id!==request.current)return;
      setCiclos(cs);
      const selecionados=cs.filter(c=>(!faz || String(c.FAZENDA)===faz) && (!tal || String(c.TALHAO)===tal));
      const lotes=selecionados.map(c=>({chave:c.FAZENDA+":"+c.TALHAO,area:c.AREA??null}));
      const ids=[...new Set(selecionados.map(c=>c.FAZENDA))];
      const meteo=await Promise.all(Array.from({length:Math.ceil(ids.length/20)},(_,i)=>
        api.meteoBiometria(inicio,fim,ids.slice(i*20,i*20+20))
          .catch(()=>({rows:[],avisos:["Falha ao consultar Open-Meteo."]}))));
      if(id!==request.current)return;
      setDados({inicio,fim,safra,ciclos:selecionados,lotes,
        irrigacoes:ir.itens.filter(r=>(!faz || String(r.FAZENDA)===faz) && (!tal || String(r.TALHAO)===tal)),
        historico:chuva.historico,dias:chuva.dias,meteo:meteo.flatMap(m=>m.rows),
        aviso:ir.aviso,avisoCampos:chuva.aviso,avisoCiclo:"",
        avisoEto:meteo.flatMap(m=>m.avisos).join(" · ")});
    } catch(e) {
      if(id===request.current)setErro(e instanceof Error?e.message:"Não foi possível consultar o balanço.");
    } finally {if(id===request.current)setLoading(false);}
  }
  return <div className="bio-operacoes">
    <section className="bio-agua">
      <h3>Filtros do balanço hídrico</h3>
      <div className="irrig-filters">
        <label>Safra<input value={safra} readOnly/></label>
        <label>Início<input type="date" value={inicio} min={limite.inicio} max={limite.fim}
          onChange={e=>alterar(()=>setInicio(e.target.value))}/></label>
        <label>Fim<input type="date" value={fim} min={limite.inicio} max={limite.fim}
          onChange={e=>alterar(()=>setFim(e.target.value))}/></label>
        <label>Fazenda<select value={faz} onChange={e=>alterar(()=>{setFaz(e.target.value);setTal("");})}>
          <option value="">Todas</option>{opcoesFaz.map(f=><option key={f.id} value={f.id}>{f.nome} ({f.id})</option>)}
        </select></label>
        <label>Talhão<select value={tal} onChange={e=>alterar(()=>setTal(e.target.value))}>
          <option value="">Todos</option>{opcoesTal.map(t=><option key={t} value={t}>{t}</option>)}
        </select></label>
        <button type="button" className="btn primary" disabled={loading || !safra} onClick={()=>void consultar()}>
          {loading?"Consultando…":"Consultar"}</button>
      </div>
      {erro && <p role="alert">{erro}</p>}
      {loading && <p role="status">Consultando chuva, irrigação e dados meteorológicos…</p>}
      {!dados && !loading && <p>Selecione os filtros e consulte o balanço.</p>}
    </section>
    {dados && (dados.lotes.length ? <BalancoHidricoBiometria key={dados.safra+":"+faz+":"+tal}
      {...dados} hoje={hoje} armazenamento={"irrigacao:kc:"+dados.safra}/>
      : <p>Nenhum talhão cadastrado para os filtros selecionados.</p>)}
  </div>;
}
