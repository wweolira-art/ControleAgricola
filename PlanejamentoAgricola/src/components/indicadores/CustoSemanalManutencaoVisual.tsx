import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {api} from "../../api";
import {renderizarCustoSemanal,type DadosCustoSemanal} from "../../lib/custo-semanal-manutencao-visual";

type Filtros=NonNullable<Parameters<typeof api.indicadoresGestaoManutencao>[0]>;
type Contexto={tipo:"custo-semanal";inicio:string;fim:string;filtros:Filtros};
type Evento=CustomEvent<{contexto:string;concluir:()=>void;falhar:(erro:string)=>void}>;
function semanaAte(fim:string) {
  const d=new Date(fim+"T12:00:00Z");
  if(!Number.isFinite(d.getTime())) return {inicio:"",fim:""};
  d.setUTCDate(d.getUTCDate()-6);return {inicio:d.toISOString().slice(0,10),fim};
}
export function CustoSemanalManutencaoVisual({dataFim,filtros}:{dataFim:string;filtros:FiltroCusto}) {
  const [periodo,setPeriodo]=useState(()=>semanaAte(dataFim));
  const [dados,setDados]=useState<DadosCustoSemanal|null>(null);
  const [erro,setErro]=useState("");const [loading,setLoading]=useState(false);
  const requisicao=useRef(0),area=useRef<HTMLDivElement>(null);
  const chave=JSON.stringify(filtros);
  const estaveis=useMemo(()=>JSON.parse(chave) as Filtros,[chave]);
  const consultar=useCallback(async (alvo:{inicio:string;fim:string},salvos?:Filtros)=>{
    const duracao=Date.parse(alvo.fim)-Date.parse(alvo.inicio);
    if(!Number.isFinite(duracao)||duracao<0||duracao>6*86400000) throw new Error("Informe uma semana de até sete dias.");
    const ano=Number(alvo.fim.slice(0,4)),mes=Number(alvo.fim.slice(5,7));
    const id=++requisicao.current,acumuladoInicio=`${mes>=9?ano:ano-1}-09-01`;
    setLoading(true);setErro("");setDados(null);
    try {
      const base={...(salvos??estaveis),modo:"custo" as const};
      const [semana,acumulado]=await Promise.all([
        api.indicadoresGestaoManutencao({...base,dataInicio:alvo.inicio,dataFim:alvo.fim}),
        api.indicadoresGestaoManutencao({...base,dataInicio:acumuladoInicio,dataFim:alvo.fim}),
      ]);
      if(id===requisicao.current) {setPeriodo(alvo);setDados({...alvo,acumuladoInicio,semana:semana.custo,acumulado:acumulado.custo});}
    } catch(e) {
      if(id===requisicao.current) setErro(e instanceof Error?e.message:"Falha ao consultar custos.");
      throw e;
    } finally {if(id===requisicao.current)setLoading(false);}
  },[estaveis]);
  useEffect(()=>{requisicao.current++;setDados(null);setLoading(false);setErro("");return ()=>{requisicao.current++;};},[consultar]);
  useEffect(()=>{
    const atualizar=(e:Event)=>{
      const ev=e as Evento;let c:Contexto;
      try {c=JSON.parse(ev.detail.contexto) as Contexto;} catch {ev.detail.falhar("Período inválido.");return;}
      if(c.tipo!=="custo-semanal") return;
      void consultar(c,c.filtros).then(ev.detail.concluir).catch(e=>ev.detail.falhar(e instanceof Error?e.message:"Falha na consulta."));
    };
    window.addEventListener("agro:atualizar-custo-semanal",atualizar);
    return ()=>window.removeEventListener("agro:atualizar-custo-semanal",atualizar);
  },[consultar]);
  useEffect(()=>{
    if(dados&&area.current) {
      const canvas=renderizarCustoSemanal(dados);canvas.style.width="100%";canvas.style.height="auto";
      area.current.replaceChildren(canvas);
    }
  },[dados]);
  const alterar=(campo:"inicio"|"fim",valor:string)=>{
    requisicao.current++;setLoading(false);setDados(null);setErro("");setPeriodo(p=>({...p,[campo]:valor}));
  };
  const contexto=dados?JSON.stringify({tipo:"custo-semanal",inicio:dados.inicio,fim:dados.fim,filtros:estaveis} satisfies Contexto):undefined;
  return <section className="panel" data-presentation-whole data-presentation-visual={dados?"Relatório de Custo — Semana e Acumulado":undefined}
    data-custo-semanal={dados?true:undefined} data-presentation-contexto={contexto}
    data-presentation-filters={dados?JSON.stringify([`Semana: ${dados.inicio} a ${dados.fim}`,`Acumulado da safra: ${dados.acumuladoInicio} a ${dados.fim}`]):undefined}>
    <div className="no-print" data-custo-semanal-filtro style={{display:"flex",flexWrap:"wrap",gap:12,alignItems:"end"}}>
      <strong>Resultado da semana</strong>
      <label>Início da semana <input type="date" value={periodo.inicio} onChange={e=>alterar("inicio",e.target.value)}/></label>
      <label>Fim da semana <input type="date" value={periodo.fim} onChange={e=>alterar("fim",e.target.value)}/></label>
      <button type="button" className="btn primary" disabled={loading} onClick={()=>void consultar(periodo).catch(e=>setErro(e instanceof Error?e.message:"Falha na consulta."))}>Consultar semana</button>
    </div>
    {erro&&<p role="alert">{erro}</p>}{loading&&<p role="status">Consultando custos…</p>}
    {!dados&&!loading&&!erro&&<p>Selecione a semana e clique em Consultar semana.</p>}
    {dados&&<div ref={area} className="custo-semanal-imagem"/>}
  </section>;
}
type FiltroCusto=Filtros;
