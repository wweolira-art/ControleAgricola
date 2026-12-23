import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cicloProdutivoApi as api } from "../../api";
import { useApp } from "../../store";
import { statusCiclo, modelosCiclo, modeloConfigurado, type AtividadeCiclo, type OperacaoCiclo, type RelatorioCiclo, type StatusCiclo, type TalhaoCiclo } from "../../lib/cicloProdutivo";
import "./ciclo-produtivo.css";

const icons:Record<StatusCiclo,ReactNode>={
 prazo:<path d="m7 12 3 3 7-7"/>,
 fora:<><path d="M12 7v6"/><path d="M12 16h.01"/></>,
 execucao:<><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"/></>,
 vencido:<path d="m8 8 8 8m0-8-8 8"/>,
 pendente:<><path d="M12 7v5l3 2"/></>,
 aguardando:<path d="M7 12h10"/>,
 "sem-corte":<path d="M7 12h10"/>
};
const labels:Record<StatusCiclo,string>={...statusCiclo,"sem-corte":"Sem data de corte"};
function StatusIcon({status}:{status:StatusCiclo}) {
 return <svg className={"cp-icon cp-"+status} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  {status!=="execucao"&&<circle cx="12" cy="12" r="9"/>}{icons[status]}</svg>;
}
const fmt=(n:number|null|undefined,dec=2)=>n==null?"—":n.toLocaleString("pt-BR",{maximumFractionDigits:dec});
const date=(d:string|null|undefined)=>d?d.split("-").reverse().join("/"):"—";
function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
 useEffect(()=>{const fn=(e:KeyboardEvent)=>{if(e.key==="Escape")close();};window.addEventListener("keydown",fn);return()=>window.removeEventListener("keydown",fn);},[close]);
 return <div className="cp-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}>
  <section className="cp-modal" role="dialog" aria-modal="true" aria-label={title}>
   <header><h3>{title}</h3><button type="button" onClick={close} aria-label="Fechar">✕</button></header>{children}
  </section></div>;
}
type Draft=Omit<AtividadeCiclo,"id">&{id?:number};
const blank=():Draft=>({codigo:0,descricao:"",dacInicio:0,dacLimite:0,ordem:0,ativo:true,fonte:"apontamento"});
function Config({close,changed,safra,initialName}:{close:()=>void;changed:()=>void;safra:string;initialName?:string}) {
 const [rows,setRows]=useState<AtividadeCiclo[]>([]);
 const [draft,setDraft]=useState<Draft>(()=>({...blank(),descricao:initialName??""}));
 const [search,setSearch]=useState(()=>modelosCiclo.find(m=>m.descricao===initialName)?.busca??"");
 const [catalog,setCatalog]=useState<Array<OperacaoCiclo & {ultima:string|null}>>([]);
 const [searching,setSearching]=useState(false);
 const find=async()=>{setSearching(true);setError("");try{setCatalog(await api.operacoes(search,safra));}
  catch(e){setError(String((e as Error).message));}finally{setSearching(false);}};
 const toggle=(o:OperacaoCiclo)=>{
  const list=draft.operacoes??[];
  const next=list.some(x=>x.codigo===o.codigo&&x.descricao===o.descricao)
   ?list.filter(x=>x.codigo!==o.codigo||x.descricao!==o.descricao):[...list,{codigo:o.codigo,descricao:o.descricao}];
  setDraft({...draft,operacoes:next,codigo:next[0]?.codigo??0});
 };
 const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const load=()=>api.atividades().then(setRows).catch(e=>setError(String(e.message??e)));
 useEffect(()=>{void load();},[]);
 const save=async()=>{setBusy(true);setError("");try{
  if(!draft.codigo||!draft.descricao.trim()||draft.dacLimite<draft.dacInicio) throw new Error("Informe código, descrição e uma janela DAC válida.");
  if(draft.fonte==="apontamento"&&!draft.operacoes?.length) throw new Error("Selecione as operações do Oracle para esta atividade.");
  await api.salvarAtividade(draft as AtividadeCiclo);setDraft(blank());await load();changed();
 }catch(e){setError(String((e as Error).message));}finally{setBusy(false);}};
 return <Modal title="Configurar atividades" close={close}>
  <form className="cp-form" onSubmit={e=>{e.preventDefault();void save();}}>
   <div className="cp-fields">
    <label>Origem<select value={draft.fonte} onChange={e=>setDraft({...draft,fonte:e.target.value as Draft["fonte"],codigo:0,operacoes:[]})}><option value="apontamento">Apontamento agrícola</option><option value="biometria">Análise biométrica</option></select></label>
    {draft.fonte==="biometria"&&<label>Código do item biométrico<input type="number" min="1" required value={draft.codigo||""} onChange={e=>setDraft({...draft,codigo:Number(e.target.value)})}/></label>}
    <label>Descrição<input required maxLength={160} value={draft.descricao} onChange={e=>setDraft({...draft,descricao:e.target.value})}/></label>
    <label>DAC inicial<input type="number" min="0" required value={draft.dacInicio} onChange={e=>setDraft({...draft,dacInicio:Number(e.target.value)})}/></label>
    <label>DAC limite<input type="number" min={draft.dacInicio} required value={draft.dacLimite} onChange={e=>setDraft({...draft,dacLimite:Number(e.target.value)})}/></label>
    <label>Ordem<input type="number" min="0" required value={draft.ordem} onChange={e=>setDraft({...draft,ordem:Number(e.target.value)})}/></label>
   </div>
   {draft.fonte==="apontamento"&&<div className="cp-form">
    <label>Buscar operação no Oracle<input value={search} placeholder="Ex. SOQUEIRA, ADUBAÇÃO ou HERBICIDA" onChange={e=>setSearch(e.target.value)}
     onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void find();}}}/></label>
    <button type="button" disabled={searching} onClick={()=>void find()}>Consultar operações</button>
    <small>Últimas ocorrências da safra {safra}. Selecione as operações correspondentes. Códigos podem ter descrições diferentes.</small>
    {(draft.operacoes??[]).map(o=><div key={o.codigo+":"+o.descricao} className="cp-actions"><span>{o.codigo} · {o.descricao}</span><button type="button" onClick={()=>toggle(o)}>Remover</button></div>)}
    <div className="cp-config-list cp-catalog">{catalog.map(o=><label key={o.codigo+":"+o.descricao} className="cp-check">
     <input type="checkbox" checked={(draft.operacoes??[]).some(x=>x.codigo===o.codigo&&x.descricao===o.descricao)} onChange={()=>toggle(o)}/>
     <span>{o.codigo} · {o.descricao} · Última {date(o.ultima)}</span></label>)}</div>
   </div>}
   <label className="cp-check"><input type="checkbox" checked={draft.ativo} onChange={e=>setDraft({...draft,ativo:e.target.checked})}/> Ativa</label>
   <div className="cp-actions"><button disabled={busy} type="submit">{draft.id?"Salvar alteração":"Cadastrar atividade"}</button><button type="button" onClick={()=>setDraft(blank())}>Limpar</button></div>
  </form>
  {error&&<p className="cp-error">{error}</p>}
  <div className="cp-config-list">{rows.map(a=><div key={a.id}><span>{a.codigo} · {a.descricao} · {a.dacInicio}–{a.dacLimite} DAC · {a.ativo?"Ativa":"Inativa"}</span><button onClick={()=>setDraft(a)}>Editar / ativar</button></div>)}</div>
 </Modal>;
}
function Detail({plot,activity,safra,editable,close,refresh}:{plot:TalhaoCiclo;activity:AtividadeCiclo;safra:string;editable:boolean;close:()=>void;refresh:()=>void}) {
 const cell=plot.celulas.find(c=>c.atividadeId===activity.id)!;const v=cell.avaliacao;
 const [cut,setCut]=useState(plot.corte??"");const [oldCut,setOldCut]=useState("");
 const [editing,setEditing]=useState<"corte"|"confirmacao"|null>(null);
 const [inicio,setInicio]=useState(cell.confirmacao?.inicio??v.inicio??"");
 const [fim,setFim]=useState(cell.confirmacao?.fim??v.conclusao??"");
 const [area,setArea]=useState(cell.confirmacao?.area?.toString()??"");
 const [obs,setObs]=useState(cell.confirmacao?.observacao??"");
 const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const save=async(remover=false)=>{
  setBusy(true);setError("");try{
   if(editing==="corte") await api.salvarCorte({safra,fazenda:plot.fazenda,talhao:plot.talhao,corte:cut,anterior:oldCut||null});
   else if(plot.corte) await api.salvarConfirmacao({safra,fazenda:plot.fazenda,talhao:plot.talhao,corte:plot.corte,atividade:activity.id,inicio,fim:fim||null,area:Number(area),observacao:obs,remover});
   refresh();close();
  }catch(e){setError(String((e as Error).message));}finally{setBusy(false);}
 };
 const items:[string,string][]=[
  ["Último corte",date(plot.corte)],["Origem do corte",plot.corteOrigem==="entrada-maquina"?"Última entrada de colhedora identificada pela tag":plot.corteOrigem==="manual"?"Cadastro manual":"Não informado"],["Idade da cana",plot.dac==null?"—":fmt(plot.dac,0)+" dias"],
  ["Janela prevista",activity.dacInicio+"–"+activity.dacLimite+" DAC"],["Início previsto",date(v.inicioPrevisto)],
  ["Data limite",date(v.limite)],["Início efetivo",date(v.inicio)],["Conclusão",date(v.conclusao)],
  ["Última aplicação apontada",date(cell.ultimaAplicacao)],
  ["DAC na conclusão",fmt(v.dacConclusao,0)],["Dias de atraso",fmt(v.atraso,0)],["Área total",fmt(plot.area)+" ha"],
  ["Área atendida",v.areaAtendida==null?"—":fmt(v.areaAtendida)+" ha"],["Status",labels[v.status]]
 ];
 return <Modal title={activity.descricao} close={close}>
  <p className="cp-muted">{plot.nome} ({plot.fazenda}) · Talhão {plot.talhao}</p>
  <div className="cp-detail-grid">{items.map(([k,val])=><div key={k}><small>{k}</small><strong>{val}</strong></div>)}</div>
  <div className="cp-progress"><span style={{width:(v.percentual??0)+"%"}}/></div><small>Execução {v.percentual==null?"sem área confirmada":fmt(v.percentual)+"%"}</small>
  <h4>Produtos aplicados</h4>
  {cell.produtos.length?<ul>{cell.produtos.map((p,i)=><li key={i}>{p.nome} · {p.dose==null?"Dose indisponível":fmt(p.dose,4)+" "+(p.unidade??"unidade")+"/ha"} · {fmt(p.area)} ha</li>)}</ul>:<p className="cp-muted">Sem produtos registrados.</p>}
  <p className="cp-muted">A área automática usa o maior apontamento individual para evitar somar áreas repetidas. Confirme a área única quando houver execução parcial em áreas distintas.</p>
  {editable&&<div className="cp-actions">
   <button onClick={()=>{setEditing("corte");setOldCut("");setCut("");setError("");}}>Registrar corte</button>
   {plot.corte&&<button onClick={()=>{setEditing("corte");setOldCut(plot.corte??"");setCut(plot.corte??"");setError("");}}>Corrigir corte</button>}
   {plot.corte&&<button onClick={()=>{setEditing("confirmacao");setError("");}}>Confirmar área</button>}
  </div>}
  {editing&&<form className="cp-form" onSubmit={e=>{e.preventDefault();void save();}}>
   {editing==="corte"?<label>Data do corte local<input type="date" required value={cut} onChange={e=>setCut(e.target.value)}/></label>:
    <><div className="cp-fields"><label>Início<input type="date" required value={inicio} onChange={e=>setInicio(e.target.value)}/></label>
    <label>Conclusão (se concluído)<input type="date" value={fim} onChange={e=>setFim(e.target.value)}/></label>
    <label>Área única atendida (ha)<input type="number" min="0" step="0.01" required value={area} onChange={e=>setArea(e.target.value)}/></label></div>
    <label>Observação<input value={obs} onChange={e=>setObs(e.target.value)}/></label></>}
   <div className="cp-actions"><button disabled={busy} type="submit">Salvar localmente</button>
    {editing==="confirmacao"&&cell.confirmacao&&<button type="button" onClick={()=>void save(true)}>Remover confirmação</button>}
    <button type="button" onClick={()=>setEditing(null)}>Cancelar</button></div>
  </form>}
  {error&&<p className="cp-error">{error}</p>}
 </Modal>;
}


function CutEditor({plot,safra,close,refresh}:{plot:TalhaoCiclo;safra:string;close:()=>void;refresh:()=>void}) {
 const [value,setValue]=useState(plot.corte??"");const [original,setOriginal]=useState(plot.corte??"");
 const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const save=async()=>{setBusy(true);try{
  await api.salvarCorte({safra,fazenda:plot.fazenda,talhao:plot.talhao,corte:value,anterior:original||null});refresh();close();
 }catch(e){setError(String((e as Error).message));}finally{setBusy(false);}};
 return <Modal title="Alterar data de corte" close={close}>
  <p>{plot.nome} ({plot.fazenda}) · Talhão {plot.talhao}</p>
  <p className="cp-muted">Altere a data exibida e salve. A correção fica registrada localmente e terá prioridade sobre a data obtida da entrada de cana. Você também pode cadastrar outro corte ou corrigir um registro anterior.</p>
  <form className="cp-form" onSubmit={e=>{e.preventDefault();void save();}}>
   <label>Registro<select value={original} onChange={e=>{setOriginal(e.target.value);setValue(e.target.value);}}>
    {plot.corte && !plot.cortes.includes(plot.corte) && <option value={plot.corte}>{date(plot.corte)} · Entrada de cana máquina</option>}
    <option value="">Novo corte</option>{plot.cortes.map(c=><option key={c} value={c}>{date(c)}</option>)}
   </select></label>
   <label>Data do corte<input type="date" required value={value} onChange={e=>setValue(e.target.value)}/></label>
   <button type="submit" disabled={busy}>Salvar alteração localmente</button>
  </form>{error&&<p className="cp-error">{error}</p>}
 </Modal>;
}
export function CicloProdutivo() {
 const {safra,safras,siteGroups,authUser}=useApp();
 const [safraCode,setSafraCode]=useState(safra?.code??"");
 const [ate,setAte]=useState("");const [ref,setRef]=useState("");
 const [data,setData]=useState<RelatorioCiclo|null>(null);
 const [loading,setLoading]=useState(false);const [error,setError]=useState("");
 const [revision,setRevision]=useState(0);const [config,setConfig]=useState<string|null>(null);
 const [detail,setDetail]=useState<{plot:TalhaoCiclo;activity:AtividadeCiclo}|null>(null);
 const [cutPlot,setCutPlot]=useState<TalhaoCiclo|null>(null);
 const [farm,setFarm]=useState("");const [plot,setPlot]=useState("");const [act,setAct]=useState("");
 const [status,setStatus]=useState("");
 const group=siteGroups.find(g=>g.nativeKey==="indicadores");
 const permissions=authUser?.permissions??[];
 const edit= !permissions.length || permissions.includes("admin") ||
  permissions.includes("nativeTab:indicadores:ciclo-produtivo:edit") ||
  (group!=null && permissions.includes("siteGroup:"+group.id+":edit"));
 useEffect(()=>{setSafraCode(safra?.code??"");},[safra?.code]);
 useEffect(()=>{
  if(!safraCode) return;
  let active=true;setLoading(true);setError("");setData(null);
  api.relatorio(safraCode,ref).then(r=>{if(active)setData(r);}).catch(e=>{if(active)setError(String(e.message??e));})
   .finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[safraCode,ref,revision]);
 const refresh=()=>setRevision(x=>x+1);
 const farms=useMemo(()=>Array.from(new Map((data?.talhoes??[]).map(p=>[p.fazenda,p.nome])).entries()).sort((a,b)=>a[1].localeCompare(b[1])),[data]);
 const plots=useMemo(()=>Array.from(new Set((data?.talhoes??[]).filter(p=>!farm||String(p.fazenda)===farm).map(p=>p.talhao))).sort((a,b)=>a-b),[data,farm]);
 const activities=(data?.atividades??[]).filter(a=>!act||String(a.id)===act);
 const modelos= modelosCiclo.filter(m=>!modeloConfigurado(m.id,data?.atividades??[])&&(!act||act==="modelo:"+m.id));
 const filtered=(data?.talhoes??[]).filter(p=>
  (!farm||String(p.fazenda)===farm)&&(!plot||String(p.talhao)===plot)&&
  (!status||p.celulas.some(c=>activities.some(a=>a.id===c.atividadeId)&&c.avaliacao.status===status)));
 const cells=filtered.flatMap(p=>p.celulas.filter(c=>activities.some(a=>a.id===c.atividadeId)));
 const count=(s:StatusCiclo)=>cells.filter(c=>c.avaliacao.status===s).length;
 const completed=count("prazo")+count("fora");
 const cards:[string,string][]=[["Talhões",fmt(filtered.length,0)],["Concluídas no prazo",fmt(count("prazo"),0)],
  ["Concluídas fora do prazo",fmt(count("fora"),0)],["Em execução",fmt(count("execucao"),0)],
  ["Vencidas",fmt(count("vencido"),0)],["Cumprimento do cronograma",completed?fmt(100*count("prazo")/completed,1)+"%":"—"]];
 const statuses:StatusCiclo[]=["prazo","fora","execucao","vencido","pendente","aguardando","sem-corte"];
 return <div className="cp-root">
  <div className="cp-heading"><div><h2>Ciclo Produtivo</h2><p>Acompanhamento dos tratos culturais por talhão</p></div>
   <div className="cp-actions"><button onClick={refresh} disabled={loading}>Atualizar</button>{edit&&<button onClick={()=>setConfig("")}>Configurar atividades</button>}</div></div>
  <div className="cp-filters">
   <label>Safra<select value={safraCode} onChange={e=>{setSafraCode(e.target.value);setRef("");setAte("");setFarm("");setPlot("");}}>
    <option value="">Selecione</option>{safras.map(x=><option key={x.code} value={x.code}>{x.label}</option>)}
   </select></label>
   <label>Data de referência<input type="date" value={ate} onChange={e=>setAte(e.target.value)}/></label>
   <button onClick={()=>{setRef(ate);refresh();}}>Consultar data</button>
   <label>Fazenda<select value={farm} onChange={e=>{setFarm(e.target.value);setPlot("");}}><option value="">Todas</option>{farms.map(([id,n])=><option key={id} value={id}>{n} ({id})</option>)}</select></label>
   <label>Talhão<select value={plot} onChange={e=>setPlot(e.target.value)}><option value="">Todos</option>{plots.map(id=><option key={id} value={id}>{id}</option>)}</select></label>
   <label>Atividade<select value={act} onChange={e=>setAct(e.target.value)}><option value="">Todas</option>{data?.atividades.map(a=><option key={a.id} value={a.id}>{a.descricao}</option>)}{modelosCiclo.filter(m=>!modeloConfigurado(m.id,data?.atividades??[])).map(m=><option key={m.id} value={"modelo:"+m.id}>{m.descricao}</option>)}</select></label>
   <label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todos</option>{statuses.map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></label>
  </div>
  {loading&&<p>Consultando talhões e apontamentos…</p>}
  {error&&<p className="cp-error">{error}</p>}
  {data&&<>
   <div className="cp-cards">{cards.map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
   <div className="cp-panel"><h3>Acompanhamento de Tratos Culturais</h3>
    <p className="cp-muted">Referência {date(data.referencia)} · Última entrada de colhedora identificada pela tag por talhão; cortes manuais têm prioridade</p>
    {modelos.length>0&&<p className="cp-muted">As colunas ainda sem configuração mostram a última aplicação identificada na safra. Configure operações e prazos para calcular o status.</p>}
    <div className="cp-table-wrap"><table className="cp-table">
     <thead><tr><th className="cp-sticky cp-farm-code">Código da fazenda</th><th className="cp-sticky cp-farm">Descrição da fazenda</th><th className="cp-sticky cp-plot">Talhão</th>
      <th>Área (ha)</th><th>Último corte</th><th>DAC</th>
      {activities.map(a=><th key={a.id}>{a.descricao}<small>{a.dacInicio}–{a.dacLimite} DAC</small></th>)}
      {modelos.map(m=><th key={m.id}>{m.descricao}<small>{edit?<button onClick={()=>setConfig(m.descricao)}>Configurar</button>:"Sem janela DAC"}</small></th>)}</tr></thead>
     <tbody>{filtered.map(p=><tr key={p.fazenda+":"+p.talhao}>
      <td className="cp-sticky cp-farm-code">{p.fazenda}</td>
      <td className="cp-sticky cp-farm" title={p.nome}>{p.nome}</td>
      <td className="cp-sticky cp-plot">{p.talhao}</td><td>{fmt(p.area)}</td>
      <td>{edit?<button className="cp-date" onClick={()=>setCutPlot(p)} title={p.corteOrigem==="entrada-maquina"?"Última entrada de cana máquina; gerenciar cortes manuais":"Gerenciar cortes locais"}>{p.corte?date(p.corte):"+ Cadastrar"}</button>:date(p.corte)}</td>
      <td>{fmt(p.dac,0)}</td>
      {activities.map(a=>{const cell=p.celulas.find(c=>c.atividadeId===a.id);if(!cell)return <td key={a.id}>—</td>;
       const st=cell.avaliacao.status;return <td key={a.id}><button className="cp-cell" title={labels[st]+" · Última aplicação: "+date(cell.ultimaAplicacao)} aria-label={a.descricao+" — "+labels[st]+" — Última aplicação "+date(cell.ultimaAplicacao)} onClick={()=>setDetail({plot:p,activity:a})}><StatusIcon status={st}/></button>
        {cell.ultimaAplicacao&&<small className="cp-last-date">{date(cell.ultimaAplicacao)}</small>}</td>;})}
      {modelos.map(m=><td key={m.id} title="Última aplicação identificada pela descrição da operação">
       {p.ultimasModelos?.[m.id]?<><strong>{date(p.ultimasModelos[m.id])}</strong><small>Apontamento</small></>:"—"}
      </td>)}
     </tr>)}</tbody>
    </table>{!filtered.length&&<p>Nenhum talhão para os filtros selecionados.</p>}</div>
    <div className="cp-legend">{statuses.map(s=><span key={s}><StatusIcon status={s}/>{labels[s]}</span>)}</div>
   </div>
  </>}
  {config!==null&&<Config close={()=>setConfig(null)} changed={refresh} safra={safraCode} initialName={config}/>}
  {detail&&<Detail {...detail} safra={safraCode} editable={edit} close={()=>setDetail(null)} refresh={refresh}/>}
  {cutPlot&&<CutEditor plot={cutPlot} safra={safraCode} close={()=>setCutPlot(null)} refresh={refresh}/>}
 </div>;
}

