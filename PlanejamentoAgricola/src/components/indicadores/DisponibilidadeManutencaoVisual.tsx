import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {api,type GestaoManutencaoData} from "../../api";
import {renderizarDisponibilidadeManutencao,type DadosVisualDisponibilidade} from "../../lib/disponibilidade-manutencao-visual";
import "./disponibilidade-manutencao-visual.css";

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

export function DisponibilidadeManutencaoVisual({dataFim,filtros,tipos,equipamentos}:{
  dataFim:string;filtros:Filtros;tipos:GestaoManutencaoData["filtros"]["tipos"];
  equipamentos:GestaoManutencaoData["filtros"]["equipamentos"];
}) {
  const [rascunho,setRascunho]=useState(()=>semanaAte(dataFim));
  const [semana,setSemana]=useState(()=>semanaAte(dataFim));
  const [tipoLocal,setTipoLocal]=useState("geral");
  const [equipamentosLocais,setEquipamentosLocais]=useState<number[]|null>(null);
  const [buscaEquipamento,setBuscaEquipamento]=useState("");
  const [dados,setDados]=useState<DadosVisualDisponibilidade|null>(null);
  const [filtrosAplicados,setFiltrosAplicados]=useState<Filtros>({});
  const [erro,setErro]=useState("");
  const [carregando,setCarregando]=useState(false);
  const area=useRef<HTMLDivElement>(null),requisicao=useRef(0);
  function alterarSemana(campo:"inicio"|"fim",valor:string) {
    requisicao.current++;setCarregando(false);setDados(null);setErro("");
    setRascunho(p=>({...p,[campo]:valor}));
  }
  const filtrosTipo=tipoLocal==="geral"?filtros:{
    ...filtros,categoria:null,codEquipamento:null,codEquipamentos:[],
    codTipoEquipamento:tipoLocal==="todos"?null:Number(tipoLocal),
  };
  const efetivos=equipamentosLocais===null?filtrosTipo:{
    ...filtrosTipo,codEquipamento:null,codEquipamentos:equipamentosLocais,
  };
  const opcoesEquipamento=equipamentos.filter(e=>
    (filtrosTipo.codTipoEquipamento==null || e.codTipoEquipamento===filtrosTipo.codTipoEquipamento) &&
    (!filtrosTipo.categoria || e.categoria===filtrosTipo.categoria));
  const selecionados=equipamentosLocais??(filtrosTipo.codEquipamentos?.length
    ?filtrosTipo.codEquipamentos:filtrosTipo.codEquipamento!=null?[filtrosTipo.codEquipamento]:[]);
  const encontrados=opcoesEquipamento.filter(e=>
    (String(e.codEquipamento)+" "+e.label).toLocaleLowerCase("pt-BR").includes(buscaEquipamento.trim().toLocaleLowerCase("pt-BR")));
  function alternarEquipamento(codigo:number) {
    setEquipamentosLocais(prev=>{
      const atuais=prev??selecionados;
      return atuais.includes(codigo)?atuais.filter(c=>c!==codigo):[...atuais,codigo];
    });
  }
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
        setSemana(alvo);setRascunho(alvo);setFiltrosAplicados(efetivos);
        setDados({...alvo,inicioSafra:inicioDaSafra,safra:resumir(safra),semana:resumir(sem)});
      }
    } catch(e) {
      if(id===requisicao.current) {setDados(null);setErro(e instanceof Error?e.message:"Falha ao consultar disponibilidade.");}
      throw e;
    } finally {if(id===requisicao.current)setCarregando(false);}
  },[filtrosEstaveis]);
  useEffect(()=>{
    const alvo=semanaAte(dataFim);
    setSemana(alvo);setRascunho(alvo);
  },[dataFim]);
  useEffect(()=>{
    // Alterar filtros exige uma nova consulta explícita.
    requisicao.current++;
    setDados(null);setCarregando(false);setErro("");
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
    ...(filtrosAplicados.codEquipamentos?.length?["Equipamentos: "+filtrosAplicados.codEquipamentos.join(", ")]:[]),
    ...(filtrosAplicados.codEquipamento!=null?["Equipamento: "+filtrosAplicados.codEquipamento]:[]),
  ]):undefined;
  return <section className="panel" data-presentation-whole data-presentation-visual={dados?"Disponibilidade Mecânica — Semanal e Safra":undefined}
    data-presentation-contexto={contexto} data-presentation-filters={filtrosDescricao} data-manutencao-exportacao={dados?JSON.stringify(dados):undefined}>
    <div className="no-print manutencao-visual-filtros" data-manutencao-filtro>
      <strong>Disponibilidade Mecânica</strong>
      <label>Tipo de equipamento
        <select value={tipoLocal} onChange={e=>{setTipoLocal(e.target.value);setEquipamentosLocais(null);setBuscaEquipamento("");}}>
          <option value="geral">Seguir filtros gerais</option>
          <option value="todos">Todos os tipos</option>
          {tipos.map(t=><option key={t.codTipoEquipamento} value={t.codTipoEquipamento}>{t.label}</option>)}
        </select>
      </label>
      <details>
        <summary>Equipamentos · {selecionados.length?selecionados.length+" selecionado(s)":"Todos"}</summary>
        <div style={{display:"grid",gap:8,padding:10,minWidth:260}}>
          <input type="search" aria-label="Buscar equipamento" placeholder="Buscar código ou descrição"
            value={buscaEquipamento} onChange={e=>setBuscaEquipamento(e.target.value)}/>
          <div style={{display:"flex",gap:8}}>
            <button type="button" className="btn" onClick={()=>setEquipamentosLocais([])}>Todos do tipo</button>
            <button type="button" className="btn" onClick={()=>setEquipamentosLocais(null)}>Restaurar</button>
          </div>
          <div style={{maxHeight:220,overflowY:"auto",display:"grid",gap:4}}>
            {encontrados.map(e=><label key={e.codEquipamento} style={{display:"flex",alignItems:"center",gap:6}}>
              <input type="checkbox" checked={selecionados.includes(e.codEquipamento)}
                onChange={()=>alternarEquipamento(e.codEquipamento)}/>
              {e.label}
            </label>)}
            {!encontrados.length && <small>Nenhum equipamento encontrado.</small>}
          </div>
        </div>
      </details>
      <label>Início da semana <input type="date" value={rascunho.inicio} onChange={e=>alterarSemana("inicio",e.target.value)}/></label>
      <label>Fim da semana <input type="date" value={rascunho.fim} onChange={e=>alterarSemana("fim",e.target.value)}/></label>
      <button className="btn primary" disabled={carregando} onClick={()=>void consultar(rascunho).catch(()=>{})}>Consultar semana</button>
    </div>
    {erro && <p role="alert">{erro}</p>}
    {carregando && <p role="status">Consultando disponibilidade…</p>}
    {!dados && !carregando && !erro && <p>Selecione os filtros e clique em Consultar semana.</p>}
    <div ref={area}/>
  </section>;
}
