import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {api,type GestaoManutencaoData} from "../../api";
import {renderizarDisponibilidadeManutencao,type DadosVisualDisponibilidade} from "../../lib/disponibilidade-manutencao-visual";

type Filtros=NonNullable<Parameters<typeof api.indicadoresGestaoManutencao>[0]>;
type Contexto={tipo:"manutencao";inicio:string;fim:string;filtros:Filtros};
type Evento=CustomEvent<{contexto:string;concluir:()=>void;falhar:(erro:string)=>void}>;
const deslocar=(iso:string,dias:number)=>{
  const d=new Date(iso+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+dias);return d.toISOString().slice(0,10);
};
function semanaAte(iso:string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(Date.parse(iso))) iso=new Date().toISOString().slice(0,10);
  const d=new Date(iso+"T12:00:00Z");
  const fim=deslocar(iso,-((d.getUTCDay()+3)%7));
  return {inicio:deslocar(fim,-6),fim};
}
function inicioSafra(iso:string) {
  const ano=Number(iso.slice(0,4)),mes=Number(iso.slice(5,7));
  return `${mes>=9?ano:ano-1}-09-01`;
}
function resumir(d:GestaoManutencaoData) {
  return {kpis:d.kpis,meta:d.meta,meses:d.meses,semanas:d.semanas};
}

export function DisponibilidadeManutencaoVisual({dataFim,filtros,tipos}:{
  dataFim:string;filtros:Filtros;tipos:GestaoManutencaoData["filtros"]["tipos"];
}) {
  const [rascunho,setRascunho]=useState(()=>semanaAte(dataFim));
  const [semana,setSemana]=useState(()=>semanaAte(dataFim));
  const [tipoLocal,setTipoLocal]=useState("geral");
  const semanaAtual=useRef(semana);
  const [dados,setDados]=useState<DadosVisualDisponibilidade|null>(null);
  const [filtrosAplicados,setFiltrosAplicados]=useState<Filtros>({});
  const [erro,setErro]=useState("");
  const [carregando,setCarregando]=useState(false);
  const area=useRef<HTMLDivElement>(null),requisicao=useRef(0);
  const efetivos=tipoLocal==="geral"?filtros:{
    ...filtros,categoria:null,codEquipamento:null,codEquipamentos:[],
    codTipoEquipamento:tipoLocal==="todos"?null:Number(tipoLocal),
  };
  const chave=JSON.stringify(efetivos);
  const filtrosEstaveis=useMemo(()=>JSON.parse(chave) as Filtros,[chave]);
  const consultar=useCallback(async (alvo:{inicio:string;fim:string},filtrosSalvos?:Filtros)=>{
    const invalida=!alvo.inicio || !alvo.fim || alvo.inicio>alvo.fim;
    const longa=Date.parse(alvo.fim)-Date.parse(alvo.inicio)>6*86400000;
    if(invalida || longa) {
      const mensagem=invalida?"Informe uma semana válida.":"Selecione até sete dias para a semana.";
      setErro(mensagem);throw new Error(mensagem);
    }
    const id=++requisicao.current, inicioDaSafra=inicioSafra(alvo.fim);
    alvo={...alvo,inicio:alvo.inicio<inicioDaSafra?inicioDaSafra:alvo.inicio};
    setCarregando(true);setErro("");setDados(null);
    try {
      const efetivos=filtrosSalvos??filtrosEstaveis;
      const base={...efetivos,modo:"indicadores" as const};
      const [safra,sem]=await Promise.all([
        api.indicadoresGestaoManutencao({...base,dataInicio:inicioDaSafra,dataFim:alvo.fim}),
        api.indicadoresGestaoManutencao({...base,dataInicio:alvo.inicio,dataFim:alvo.fim}),
      ]);
      if(id===requisicao.current) {
        semanaAtual.current=alvo;setSemana(alvo);setRascunho(alvo);setFiltrosAplicados(efetivos);
        setDados({...alvo,inicioSafra:inicioDaSafra,safra:resumir(safra),semana:resumir(sem)});
      }
    } catch(e) {
      if(id===requisicao.current) {setDados(null);setErro(e instanceof Error?e.message:"Falha ao consultar disponibilidade.");}
      throw e;
    } finally {if(id===requisicao.current)setCarregando(false);}
  },[filtrosEstaveis]);
  useEffect(()=>{
    semanaAtual.current=semanaAte(dataFim);
    setSemana(semanaAtual.current);setRascunho(semanaAtual.current);
  },[dataFim]);
  useEffect(()=>{
    void consultar(semanaAtual.current).catch(()=>{});
    return ()=>{requisicao.current++;};
  },[dataFim,consultar]);
  useEffect(()=>{
    const atualizar=(e:Event)=>{
      const evento=e as Evento;
      let contexto:Contexto;
      try {contexto=JSON.parse(evento.detail.contexto) as Contexto;}
      catch {evento.detail.falhar("Semana de manutenção inválida.");return;}
      if(contexto.tipo!=="manutencao") return;
      void consultar({inicio:contexto.inicio,fim:contexto.fim},contexto.filtros).then(()=>evento.detail.concluir())
        .catch(e=>evento.detail.falhar(e instanceof Error?e.message:"Falha ao consultar manutenção."));
    };
    window.addEventListener("agro:atualizar-manutencao",atualizar);
    return ()=>window.removeEventListener("agro:atualizar-manutencao",atualizar);
  },[consultar]);
  useEffect(()=>{
    if(!dados || !area.current) return;
    const tela=renderizarDisponibilidadeManutencao(dados);
    area.current.replaceChildren(tela);
    tela.style.width="100%";tela.style.height="auto";tela.setAttribute("aria-label","Disponibilidade mecânica semanal e acumulada");
  },[dados]);
  const contexto= dados?JSON.stringify({tipo:"manutencao",...semana,filtros:filtrosAplicados} satisfies Contexto):undefined;
  const filtrosDescricao=dados?JSON.stringify([
    "Semana: "+semana.inicio+" a "+semana.fim,
    "Safra: "+dados.inicioSafra+" a "+semana.fim,
    ...(filtrosAplicados.categoria?["Categoria: "+filtrosAplicados.categoria]:[]),
    ...(filtrosAplicados.codTipoEquipamento!=null?["Tipo: "+(tipos.find(t=>t.codTipoEquipamento===filtrosAplicados.codTipoEquipamento)?.label??filtrosAplicados.codTipoEquipamento)]:[]),
  ]):undefined;
  return <section className="panel" data-presentation-whole data-presentation-visual={dados?"Disponibilidade Mecânica — Semanal e Safra":undefined}
    data-presentation-contexto={contexto} data-presentation-filters={filtrosDescricao} data-manutencao-exportacao={dados?JSON.stringify(dados):undefined}>
    <div className="no-print" data-manutencao-filtro style={{display:"flex",alignItems:"end",gap:12,flexWrap:"wrap",marginBottom:12}}>
      <strong>Disponibilidade Mecânica</strong>
      <label>Tipo de equipamento
        <select value={tipoLocal} onChange={e=>setTipoLocal(e.target.value)}>
          <option value="geral">Seguir filtros gerais</option>
          <option value="todos">Todos os tipos</option>
          {tipos.map(t=><option key={t.codTipoEquipamento} value={t.codTipoEquipamento}>{t.label}</option>)}
        </select>
      </label>
      <label>Início da semana <input type="date" value={rascunho.inicio} onChange={e=>setRascunho(p=>({...p,inicio:e.target.value}))}/></label>
      <label>Fim da semana <input type="date" value={rascunho.fim} onChange={e=>setRascunho(p=>({...p,fim:e.target.value}))}/></label>
      <button className="btn primary" disabled={carregando} onClick={()=>void consultar(rascunho).catch(()=>{})}>Consultar semana</button>
    </div>
    {erro && <p role="alert">{erro}</p>}
    {carregando && <p role="status">Consultando disponibilidade…</p>}
    <div ref={area}/>
  </section>;
}
