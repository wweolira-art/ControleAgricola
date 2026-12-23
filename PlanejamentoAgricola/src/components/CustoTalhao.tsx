import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { authStorage } from "../api";

type Local = { faz: number; zona: number | null; tal: number; nome: string | null; area: number | null };
type Linha = { mes: string; faz: number; zona: number | null; tal: number; atividade: number | null;
  atividadeNome: string | null; categoria: string; item: string | null; itemNome: string | null; origem: string; valor: number | null };
type Relatorio = { rows: Linha[]; locais: Local[]; inicio: string; fim: string; subprocessosSelecionados?: string[]; empenho?: number|null; detalhado?: boolean; gruposDiretos?: Array<{codigo:number|null; descricao:string|null; valor:number|null}> | null };
type Subprocesso = { id: string; nome: string };
type Empenho = { codigo: number; nome: string | null };
type Fazenda = { faz: number; nome: string };
const palette = ["#167758","#287bb5","#e29a32","#7356ad","#0f8795","#ad6544","#64748b","#b24c76","#819342"];
const categories = ["Insumos","Mão de obra","Máquinas","Serviços de terceiros","Oficina","Transporte","Administrativo e apoio","Arrendamento","Outros indiretos"];
const color = (s: string) => { const i=categories.indexOf(s); return palette[(i>=0 ? i : [...s].reduce((n,c)=>n+c.charCodeAt(0),0)) % palette.length]; };
const brl = (n: number) => n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const num = (n: number) => n.toLocaleString("pt-BR",{maximumFractionDigits:2});
const compactMonth = (s: string) => s.replace("-","");
const monthLabel = (s: string) => s.slice(4,6)+"/"+s.slice(2,4);
function periodoInicial() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = hoje.getMonth() + 1;
  return { inicio: `${mes >= 9 ? ano : ano - 1}-09`, fim: `${ano}-${String(mes).padStart(2, "0")}` };
}
async function request<T>(url: string, signal?: AbortSignal): Promise<T> {
  const token=authStorage.getToken();
  let r: Response;
  try {
    r=await fetch(url,{signal,headers:{Accept:"application/json",...(token?{Authorization:"Bearer "+token}:{})},cache:"no-store",redirect:"manual"});
  } catch (e) {
    if(signal?.aborted) throw e;
    throw new Error("Não foi possível conectar ao servidor de custos. Verifique se a API está em execução e tente novamente.");
  }
  if(r.type==="opaqueredirect" || (r.status>=300 && r.status<400)) {
    throw new Error("A consulta foi redirecionada. Entre novamente no sistema e tente consultar.");
  }
  if(r.status===524) throw new Error("A conexão com o servidor expirou. Tente consultar novamente.");
  const body=await r.text();
  let data: {error?: string};
  try { data=JSON.parse(body); }
  catch {
    throw new Error("O servidor retornou uma página em vez dos dados de custos ("+r.status+"). Reinicie a API do Planejamento Agrícola e recarregue a página. Se persistir, verifique o endereço da API.");
  }
  if(!r.ok) throw new Error(data?.error || "Falha ao consultar custos ("+r.status+").");
  return data as T;
}
function waitForReport(signal: AbortSignal): Promise<void> {
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException("Consulta cancelada","AbortError"));return;}
    const cancel=()=>{clearTimeout(timer);reject(new DOMException("Consulta cancelada","AbortError"));};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",cancel);resolve();},3000);
    signal.addEventListener("abort",cancel,{once:true});
  });
}
async function loadReport(query: URLSearchParams, signal: AbortSignal): Promise<Relatorio> {
  const {id}=await request<{id:string}>("/api/custo-talhao/relatorio/iniciar?"+query,signal);
  if(!id) throw new Error("A API está desatualizada. Reinicie o Planejamento Agrícola.");
  for(;;) {
    const status=await request<{state:"queued"|"running"|"done";result?:Relatorio}>(
      "/api/custo-talhao/relatorio/"+encodeURIComponent(id),signal);
    if(status.state==="done" && status.result) return status.result;
    await waitForReport(signal);
  }
}
const sum = (r: Linha[]) => r.reduce((a,x)=>a+(x.valor ?? 0),0);
const keyPlot = (r: {faz:number;zona:number|null;tal:number}) => [r.faz,r.zona ?? "?",r.tal].join("/");
function groupRows<T>(rows: T[], key: (r:T)=>string) {
  const map=new Map<string,T[]>();
  for(const r of rows){const k=key(r); const a=map.get(k); if(a)a.push(r);else map.set(k,[r]);}
  return map;
}
function exportRows(rows: Linha[], farms: Fazenda[], filename: string) {
  return import("xlsx").then(XLSX=>{
    const sheet=XLSX.utils.json_to_sheet(rows.map(r=>({
      Mês:monthLabel(r.mes),Fazenda:r.faz,Nome:farms.find(f=>f.faz===r.faz)?.nome ?? "",
      Zona:r.zona,Talhão:r.tal,Atividade:r.atividade,Descrição:r.atividadeNome,Categoria:r.categoria,
      Item:r.item,Produto:r.itemNome,Origem:r.origem,Valor:r.valor
    })));
    const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,"Lançamentos");
    const summary=[...groupRows(rows,r=>r.categoria)].map(([categoria,items])=>({Categoria:categoria,Valor:sum(items)}));
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(summary),"Resumo por categoria");
    const activities=[...groupRows(rows,r=>r.atividadeNome ?? "Sem atividade")].map(([atividade,items])=>({Atividade:atividade,Valor:sum(items)}));
    XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(activities),"Resumo por atividade");
    XLSX.writeFile(book,filename);
  });
}

type ActivityGroup = { name: string; items: Linha[]; value: number };
function ActivityCostPanel({groups, activities, activity, onActivity, category, onClearCategory, farmName}: {
  groups: ActivityGroup[]; activities: string[]; activity: string; onActivity: (v:string)=>void;
  category: string; onClearCategory: ()=>void; farmName: (id:number)=>string;
}) {
  const [open,setOpen]=useState("");
  const [activeCategory,setActiveCategory]=useState("");
  const [search,setSearch]=useState("");
  const [order,setOrder]=useState<"maior"|"menor"|"nome">("maior");
  const [itemPage,setItemPage]=useState(0);
  const [selectedItem,setSelectedItem]=useState("");
  const [entryPage,setEntryPage]=useState(0);
  const [activitySearch,setActivitySearch]=useState("");
  const resetItems=()=>{setSearch("");setItemPage(0);setSelectedItem("");setEntryPage(0);};
  const normalized=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  const shown=groups.filter(g=>normalized(g.name.split("|")[1] ?? "").includes(normalized(activitySearch)));
  const current=groups.find(g=>g.name===open);
  const cats=current ? [...groupRows(current.items,r=>r.categoria)].map(([name,items])=>({name,items,value:sum(items)}))
    .sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)) : [];
  const cat=cats.find(c=>c.name===activeCategory);
  const catWeight=cats.reduce((s,c)=>s+Math.abs(c.value),0);
  const items=cat ? [...groupRows(cat.items,r=>JSON.stringify(r.item!=null?["code",r.item]:["name",r.itemNome]))]
    .map(([key,entries])=>({key,code:entries[0].item,name:entries[0].itemNome ?? "Sem descrição",entries,value:sum(entries)}))
    .filter(i=>normalized((i.code ?? "")+" "+i.name).includes(normalized(search)))
    .sort((a,b)=>order==="nome"?a.name.localeCompare(b.name,"pt-BR"):order==="menor"?a.value-b.value:b.value-a.value) : [];
  const pages=Math.max(1,Math.ceil(items.length/10));
  const currentPage=Math.min(itemPage,pages-1);
  return <section className="ct-panel ct-activity-panel">
    <div className="ct-heading"><div><h3>Custos por atividade</h3><p className="ct-note">Abra uma atividade para consultar a composição e os itens.</p></div>
      <div className="ct-activity-filters">
        <label>Buscar atividade<input value={activitySearch} onChange={e=>setActivitySearch(e.target.value)} placeholder="Nome da atividade" /></label>
        <label>Atividade<select value={activity} onChange={e=>{onActivity(e.target.value);setOpen("");resetItems();}}>
          <option value="">Todas</option>{activities.map(a=><option key={a} value={a}>{a.split("|")[1]}</option>)}
        </select></label>
      </div>
    </div>
    {category && <button onClick={onClearCategory}>Limpar filtro · {category}</button>}
    <div className="ct-activity-list">
      {!shown.length && <p>Nenhuma atividade encontrada.</p>}
      {shown.map(g=>{
        const expanded=g.name===open;
        const overview=[...groupRows(g.items,r=>r.categoria)].map(([name,entries])=>({name,value:sum(entries)}))
          .sort((a,b)=>Math.abs(b.value)-Math.abs(a.value));
        return <div className={"ct-activity "+(expanded?"is-open":"")} key={g.name}>
          <button className="ct-activity-head" aria-expanded={expanded} onClick={()=>{
            setOpen(expanded?"":g.name);setActiveCategory("");resetItems();
          }}><span className="ct-activity-title"><span><b aria-hidden="true">{expanded?"▾":"▸"}</b> {g.name.split("|")[1]}</span>
            <small>{overview.slice(0,3).map(c=>c.name+" · "+brl(c.value)).join("  |  ")}{overview.length>3?"  |  +"+(overview.length-3)+" categorias":""}</small>
          </span><strong>{brl(g.value)}</strong></button>
          {expanded && <div className="ct-activity-body">
            <h4>Composição da atividade</h4>
            <div className="ct-category-bar" aria-label="Distribuição por categoria">{cats.map(c=><i key={c.name} title={c.name+": "+brl(c.value)}
              style={{width:(catWeight?100*Math.abs(c.value)/catWeight:0)+"%",background:color(c.name)}} />)}</div>
            <div className="ct-category-cards">{cats.map(c=><button key={c.name} className={cat?.name===c.name?"active":""}
              aria-pressed={cat?.name===c.name} onClick={()=>{setActiveCategory(c.name);resetItems();}}>
              <span><i style={{background:color(c.name)}}/>{c.name}</span><strong>{brl(c.value)}</strong>
              <small>{catWeight?(100*Math.abs(c.value)/catWeight).toLocaleString("pt-BR",{maximumFractionDigits:1}):"0"}% da composição</small>
            </button>)}</div>
            {!cat && <p className="ct-note">Selecione uma categoria para ver os itens agrupados.</p>}
            {cat && <>
              <div className="ct-heading ct-item-heading"><h4>Itens · {cat.name}</h4>
                <div className="ct-activity-filters">
                  <label>Buscar item<input placeholder="Código ou descrição" value={search} onChange={e=>{setSearch(e.target.value);setItemPage(0);setSelectedItem("");}} /></label>
                  <label>Ordenar<select value={order} onChange={e=>{setOrder(e.target.value as typeof order);setItemPage(0);setSelectedItem("");}}>
                    <option value="maior">Maior valor</option><option value="menor">Menor valor</option><option value="nome">Nome</option>
                  </select></label>
                </div>
              </div>
              <div className="ct-table-wrap"><table><thead><tr><th>Item</th><th>Código</th><th>Lançamentos</th><th>Valor</th><th></th></tr></thead>
                <tbody>{items.slice(currentPage*10,(currentPage+1)*10).map(item=><Fragment key={item.key}>
                  <tr><td>{item.name}</td><td>{item.code ?? "—"}</td><td>{item.entries.length}</td><td><b>{brl(item.value)}</b></td>
                    <td><button aria-expanded={selectedItem===item.key} onClick={()=>{setSelectedItem(selectedItem===item.key?"":item.key);setEntryPage(0);}}>
                      {selectedItem===item.key?"Fechar":"Ver lançamentos"}</button></td></tr>
                  {selectedItem===item.key && <tr><td colSpan={5}><div className="ct-entry-panel">
                    <h4>Lançamentos · {item.name}</h4>
                    <table><thead><tr><th>Mês</th><th>Fazenda / talhão</th><th>Origem</th><th>Valor</th></tr></thead>
                      <tbody>{item.entries.slice(entryPage*10,(entryPage+1)*10).map((r,i)=><tr key={i}>
                        <td>{monthLabel(r.mes)}</td><td>{farmName(r.faz)} / {r.tal}{r.zona!=null?" · Z"+r.zona:""}</td>
                        <td>{r.origem}</td><td>{brl(r.valor ?? 0)}</td></tr>)}</tbody></table>
                    <div className="ct-toolbar"><span>Página {entryPage+1} de {Math.max(1,Math.ceil(item.entries.length/10))}</span><div>
                      <button disabled={!entryPage} onClick={()=>setEntryPage(entryPage-1)}>Anterior</button>
                      <button disabled={(entryPage+1)*10>=item.entries.length} onClick={()=>setEntryPage(entryPage+1)}>Próxima</button>
                    </div></div>
                  </div></td></tr>}
                </Fragment>)}
                {!items.length && <tr><td colSpan={5}>Nenhum item encontrado.</td></tr>}</tbody></table></div>
              <div className="ct-toolbar"><span>{items.length} itens · Página {currentPage+1} de {pages}</span><div>
                <button disabled={!currentPage} onClick={()=>{setItemPage(currentPage-1);setSelectedItem("");}}>Anterior</button>
                <button disabled={currentPage+1>=pages} onClick={()=>{setItemPage(currentPage+1);setSelectedItem("");}}>Próxima</button>
              </div></div>
            </>}
          </div>}
        </div>;
      })}
    </div>
  </section>;
}

export function CustoTalhao() {
  const initial=periodoInicial();
  const [inicio,setInicio]=useState(initial.inicio),[fim,setFim]=useState(initial.fim);
  const [faz,setFaz]=useState(""),[zona,setZona]=useState(""),[tal,setTal]=useState(""),[atividade,setAtividade]=useState("");
  const [farms,setFarms]=useState<Fazenda[]>([]),[data,setData]=useState<Relatorio|null>(null);
  const [subprocessos,setSubprocessos]=useState<Subprocesso[]>([]),[selecionados,setSelecionados]=useState<string[]>([]);
  const [empenhos,setEmpenhos]=useState<Empenho[]>([]),[empenho,setEmpenho]=useState("");
  const [loading,setLoading]=useState(false),[error,setError]=useState(""),[category,setCategory]=useState("");
  const [audit,setAudit]=useState(false),[page,setPage]=useState(0),[sort,setSort]=useState<"total"|"ha">("total");
  const [loadedPeriod,setLoadedPeriod]=useState("");
  useEffect(()=>{
    const ctrl=new AbortController();
    request<Fazenda[]>("/api/custo-talhao/locais",ctrl.signal).then(setFarms).catch(e=>{if(e.name!=="AbortError")setError(e.message);});
    request<Subprocesso[]>("/api/custo-talhao/subprocessos",ctrl.signal).then(setSubprocessos).catch(e=>{if(e.name!=="AbortError")setError("Não foi possível carregar os subprocessos: "+e.message);});
    request<Empenho[]>("/api/custo-talhao/empenhos",ctrl.signal).then(setEmpenhos).catch(e=>{if(e.name!=="AbortError")setError("Não foi possível carregar os empenhos: "+e.message);});
    return ()=>ctrl.abort();
  },[]);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>{
    controller.current?.abort();
    setLoading(false);setData(null);setError("");setCategory("");setAtividade("");setPage(0);
    return ()=>controller.current?.abort();
  },[inicio,fim,faz,zona,tal,selecionados,empenho]);
  async function consultar(){
    if(!inicio || !fim || inicio>fim){setError("Informe um período válido.");return;}
    controller.current?.abort();
    const ctrl=new AbortController();controller.current=ctrl;setLoading(true);setError("");setCategory("");setAtividade("");setPage(0);
    const q=new URLSearchParams({inicio:compactMonth(inicio),fim:compactMonth(fim)});
    if(faz)q.set("faz",faz);if(zona)q.set("zona",zona);if(tal)q.set("tal",tal);if(selecionados.length)q.set("subprocessosSelecionados",selecionados.join(","));if(empenho)q.set("empenho",empenho);
    try{const result=await loadReport(q,ctrl.signal);
      if(!ctrl.signal.aborted){setData(result);setLoadedPeriod(inicio+" a "+fim);}
    }catch(e){if(!ctrl.signal.aborted){setError(e instanceof Error?e.message:String(e));setData(null);}}
    finally{if(controller.current===ctrl)setLoading(false);}
  }
  const all=data?.rows ?? [];
  const activities=useMemo(()=>[...groupRows(all,r=>String(r.atividade ?? "")+"|"+(r.atividadeNome ?? "Sem atividade")).keys()].sort(),[all]);
  const rows=useMemo(()=>all.filter(r=>!atividade || String(r.atividade ?? "")+"|"+(r.atividadeNome ?? "Sem atividade")===atividade),[all,atividade]);
  const visible=useMemo(()=>rows.filter(r=>!category || r.categoria===category),[rows,category]);
  const byCategory=useMemo(()=>[...groupRows(rows,r=>r.categoria)].map(([name,items])=>({name,value:sum(items)})).sort((a,b)=>b.value-a.value),[rows]);
  const total=sum(rows);
  const locMap=useMemo(()=>new Map((data?.locais ?? []).map(l=>[keyPlot(l),l])),[data]);
  const plots=useMemo(()=>[...groupRows(rows,keyPlot)].map(([key,items])=>{
    const r=items[0],loc=locMap.get(key);return {key,faz:r.faz,zona:r.zona,tal:r.tal,area:loc?.area ?? null,nome:loc?.nome,value:sum(items)};
  }).sort((a,b)=>sort==="ha"?(b.area && a.area ? b.value/b.area-a.value/a.area : a.area ? -1 : b.area ? 1 : 0):b.value-a.value),[rows,locMap,sort]);
  const area=plots.length && plots.every(p=>p.area!=null && p.area>0) ? plots.reduce((a,p)=>a+(p.area ?? 0),0) : null;
  const byActivity=useMemo(()=>[...groupRows(visible,r=>String(r.atividade ?? "")+"|"+(r.atividadeNome ?? "Sem atividade"))]
    .map(([name,items])=>({name,items,value:sum(items)})).sort((a,b)=>b.value-a.value),[visible]);
  // A impressão reúne os lançamentos repetidos em uma linha por item e categoria.
  const printItems=useMemo(()=>[...groupRows(visible.filter(r=>r.categoria==="Insumos" || r.categoria==="Serviços de terceiros"),r=>JSON.stringify([r.categoria,r.item ?? r.itemNome]))]
    .map(([,items])=>({categoria:items[0].categoria,item:items[0].item,nome:items[0].itemNome,valor:sum(items)}))
    .sort((a,b)=>Math.abs(b.valor)-Math.abs(a.valor)),[visible]);
  const printCategories=useMemo(()=>[...groupRows(visible,r=>r.categoria)]
    .map(([name,items])=>({name,value:sum(items)})).sort((a,b)=>b.value-a.value),[visible]);
  const months=useMemo(()=>[...groupRows(rows,r=>r.mes)].sort(([a],[b])=>a.localeCompare(b)).map(([mes,items])=>({
    mes,values:[...groupRows(items,r=>r.categoria)].map(([name,rs])=>({name,value:sum(rs)})),value:sum(items)
  })),[rows]);
  const maxMonth=Math.max(1,...months.map(m=>m.values.reduce((a,v)=>a+Math.max(0,v.value),0)));
  const maxNeg=Math.max(0,...months.map(m=>m.values.reduce((a,v)=>a+Math.max(0,-v.value),0)));
  const positive=byCategory.reduce((a,c)=>a+Math.max(0,c.value),0);
  let pos=0;
  const donut=byCategory.filter(c=>c.value>0).map(c=>{const start=pos;pos+=100*c.value/positive;return color(c.name)+" "+start+"% "+pos+"%";}).join(",");
  const farmName=(id:number)=>farms.find(f=>f.faz===id)?.nome ?? String(id);
  const exportExcel=()=>void exportRows(visible,farms,"custo-por-talhao.xlsx").catch(e=>setError(String(e)));
  return <div className="ct-report">
    <div className="ct-screen">
      <section className="ct-panel">
        <div className="ct-heading"><div><h2>Custo por Talhão</h2><p>Custos por atividade, origem e critério de distribuição. Consulta em segundo plano.</p></div></div>
        <div className="ct-filters">
          <label>Mês inicial<input type="month" value={inicio} onChange={e=>setInicio(e.target.value)} /></label>
          <label>Mês final<input type="month" value={fim} onChange={e=>setFim(e.target.value)} /></label>
          <label>Fazenda<select value={faz} onChange={e=>{setFaz(e.target.value);setZona("");setTal("");}}>
            <option value="">Todas as fazendas</option>{farms.map(f=><option key={f.faz} value={f.faz}>{f.nome} ({f.faz})</option>)}
          </select></label>
          <div className="ct-subprocess-filter"><span>Subprocessos</span><details><summary>{selecionados.length ? `${selecionados.length} selecionado(s)` : "Todos os subprocessos"}</summary><div className="ct-subprocess-menu"><div className="ct-subprocess-actions"><button type="button" onClick={()=>setSelecionados(subprocessos.map(s=>s.id))}>Selecionar todos</button><button type="button" onClick={()=>setSelecionados([])}>Limpar</button></div><div className="ct-subprocess-options">{subprocessos.map(s=><label key={s.id}><input type="checkbox" checked={selecionados.includes(s.id)} onChange={()=>setSelecionados(atual=>atual.includes(s.id)?atual.filter(id=>id!==s.id):[...atual,s.id])}/><span>{s.nome} ({s.id})</span></label>)}{!subprocessos.length && <span>Nenhum subprocesso disponível.</span>}</div></div></details></div>
          <label>Empenho<select value={empenho} onChange={e=>setEmpenho(e.target.value)}><option value="">Todos os empenhos</option>{empenhos.map(e=><option key={e.codigo} value={String(e.codigo)}>{e.codigo} — {e.nome ?? "Sem descrição"}</option>)}</select></label>
          <label>Zona<input type="number" min="0" placeholder="Todas" value={zona} onChange={e=>setZona(e.target.value)} /></label>
          <label>Talhão<input type="number" min="0" placeholder="Todos" value={tal} onChange={e=>setTal(e.target.value)} /></label>
          <button className="ct-primary" disabled={loading} onClick={()=>void consultar()}>{loading?"Consultando…":"Consultar"}</button>
        </div>
        {error && <p role="alert" className="ct-error">{error}</p>}
        {loading && <p role="status" className="ct-note">Consultando os custos no Oracle. Consultas de períodos longos podem levar alguns minutos.</p>}
      </section>
      {data && <>
        {data.detalhado && <p className="ct-note">{data.subprocessosSelecionados?.length ? `Subprocessos: ${data.subprocessosSelecionados.map(id=>subprocessos.find(s=>s.id===id)?.nome ?? id).join(", ")}. ` : ""}{data.empenho != null ? `Empenho: ${data.empenho} — ${empenhos.find(e=>e.codigo===data.empenho)?.nome ?? ""}. ` : ""}Os valores contábeis são rateados aos talhões pela área apontada, com todos os grupos de empenho disponíveis na matriz. Lançamentos sem rateio ou sem área apontada não são distribuídos.</p>}
        <div className="ct-toolbar"><span>Consulta de {loadedPeriod}</span><div>
          <button onClick={exportExcel}>Exportar Excel</button><button onClick={()=>window.print()}>Imprimir / PDF</button>
        </div></div>
        <div className="ct-cards">
          {[[data.detalhado ? "Custo rateado aos talhões" : "Custo total",brl(total)],
            [data.detalhado ? "Custo direto da fazenda" : "Custos diretos", data.detalhado ? (data.gruposDiretos == null ? "Indisponível" : brl(data.gruposDiretos.reduce((s,g)=>s+(g.valor ?? 0),0))) : brl(sum(rows.filter(r=>r.origem.startsWith("Direto"))))],
            ["Rateados e estimados",brl(sum(rows.filter(r=>!r.origem.startsWith("Direto"))))],
            ["Custo por hectare",area?brl(total/area):"Indisponível"]].map(([label,value])=>
            <div className="ct-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}
        </div>
        {data.detalhado && data.gruposDiretos != null ? <section className="ct-panel">
          <h3>Lançamentos diretos por grupo de empenho — fazenda</h3>
          <p className="ct-note">Valores registrados diretamente no item de custo da fazenda, antes do rateio por talhão. Este quadro não é filtrado por atividade e pode diferir dos totais estimados abaixo.</p>
          <div className="ct-table-wrap"><table><thead><tr><th>Código</th><th>Grupo de empenho</th><th>Valor</th></tr></thead><tbody>
            {data.gruposDiretos.map(g=><tr key={g.codigo ?? "sem"}><td>{g.codigo ?? "—"}</td><td>{g.descricao?.trim() || "Não informado"}</td><td><strong>{brl(g.valor ?? 0)}</strong></td></tr>)}
            {!data.gruposDiretos.length && <tr><td colSpan={3}>Nenhum lançamento direto identificado para os filtros selecionados.</td></tr>}
            {data.gruposDiretos.length>0 && <tr><td colSpan={2}><strong>Total</strong></td><td><strong>{brl(data.gruposDiretos.reduce((total,g)=>total+(g.valor ?? 0),0))}</strong></td></tr>}
          </tbody></table></div>
        </section> : null}
        {data.detalhado && data.gruposDiretos == null && (zona || tal) ? <p className="ct-note">Os lançamentos diretos são registrados por fazenda e não identificam o talhão ou a zona; o quadro abaixo mostra apenas valores estimados para o filtro aplicado.</p> : null}
        {data.detalhado ? <section className="ct-panel">
          <div className="ct-heading"><div><h3>Custos rateados por grupo de empenho — talhões</h3><p className="ct-note">Valores filtrados, distribuídos aos talhões pela área apontada. Clique em um grupo para filtrar o detalhamento.</p></div>
            {category && <button type="button" onClick={()=>{setCategory("");setPage(0);}}>Mostrar todos os grupos</button>}
          </div>
          <div className="ct-table-wrap"><table><thead><tr><th>Grupo de empenho</th><th>Valor</th><th>Ação</th></tr></thead><tbody>
            {byCategory.map(c=><tr key={c.name}><td>{c.name}</td><td><strong>{brl(c.value)}</strong></td><td><button type="button" aria-pressed={category===c.name} onClick={()=>{setCategory(category===c.name?"":c.name);setPage(0);}}>{category===c.name?"Remover filtro":"Ver detalhes"}</button></td></tr>)}
            {!byCategory.length && <tr><td colSpan={3}>Nenhum custo rateado encontrado para os filtros selecionados.</td></tr>}
            {byCategory.length>0 && <tr><td><strong>Total</strong></td><td><strong>{brl(total)}</strong></td><td /></tr>}
          </tbody></table></div>
        </section> : <section className="ct-panel"><h3>Custos por grupo de empenho</h3><p>Selecione um ou mais subprocessos e clique em Consultar para visualizar os grupos de empenho. A consulta sem seleção apresenta a composição por categoria.</p></section>}
        <div className="ct-grid">
          <section className="ct-panel"><h3>{data.detalhado ? "Custos por grupo de empenho" : "Composição do custo"}</h3>
            {byCategory.length ? <div className="ct-composition">
              <div className="ct-donut" style={{background:donut?"conic-gradient("+donut+")":"#dbe4e9"}}><div>{brl(total)}</div></div>
              <div className="ct-legend">{byCategory.map(c=><button key={c.name} onClick={()=>{setCategory(category===c.name?"":c.name);setPage(0);}} className={category===c.name?"selected":""}>
                <i style={{background:color(c.name)}}/><span>{c.name}</span><b>{brl(c.value)}</b>
              </button>)}</div>
            </div>:<p>Sem lançamentos no período.</p>}
          </section>
          <section className="ct-panel"><h3>Evolução mensal</h3>
            <div className="ct-months">{months.map(m=><div className="ct-month" key={m.mes}>
              <b>{brl(m.value)}</b><div className="ct-positive" title={m.values.map(v=>v.name+": "+brl(v.value)).join("\n")}>
                {m.values.filter(v=>v.value>0).map(v=><i key={v.name} style={{height:100*v.value/maxMonth+"%",background:color(v.name)}}/>)}
              </div><div className="ct-negative" style={{height:maxNeg?45:0}}>
                {m.values.filter(v=>v.value<0).map(v=><i key={v.name} style={{height:100*(-v.value)/maxNeg+"%",background:color(v.name)}}/>)}
              </div><span>{monthLabel(m.mes)}</span>
            </div>)}</div>
            <p className="ct-note">Valores negativos aparecem abaixo da linha de base.</p>
          </section>
        </div>
        <ActivityCostPanel groups={byActivity} activities={activities} activity={atividade}
          onActivity={v=>{setAtividade(v);setPage(0);}} category={category}
          onClearCategory={()=>setCategory("")} farmName={farmName} />
        <section className="ct-panel"><div className="ct-heading"><h3>Comparativo entre talhões</h3>
          <label>Ordenar por <select value={sort} onChange={e=>setSort(e.target.value as "total"|"ha")}><option value="total">Custo total</option><option value="ha">R$/ha</option></select></label></div>
          <div className="ct-table-wrap"><table><thead><tr><th>Fazenda</th><th>Zona</th><th>Talhão</th><th>Área (ha)</th><th>Custo total</th><th>R$/ha</th></tr></thead>
          <tbody>{plots.map(p=><tr key={p.key}><td>{farmName(p.faz)} ({p.faz})</td><td>{p.zona ?? "—"}</td><td>{p.tal}</td>
            <td>{p.area?num(p.area):"—"}</td><td>{brl(p.value)}</td><td>{p.area?brl(p.value/p.area):"—"}</td></tr>)}</tbody></table></div>
          <p className="ct-note">Área cadastral mais recente dos talhões com lançamentos. Áreas ausentes impedem o cálculo de R$/ha.</p>
        </section>
        <section className="ct-panel"><button className="ct-toggle" onClick={()=>{setAudit(!audit);setPage(0);}}>
          {audit?"▾":"▸"} Auditoria dos lançamentos ({visible.length})
        </button>
        {audit && <><div className="ct-table-wrap"><table><thead><tr><th>Mês</th><th>Fazenda / talhão</th><th>Atividade</th><th>Item</th><th>Origem</th><th>Valor</th></tr></thead>
          <tbody>{visible.slice(page*100,(page+1)*100).map((r,i)=><tr key={i}><td>{monthLabel(r.mes)}</td>
            <td>{farmName(r.faz)} / {r.tal}</td><td>{r.atividadeNome ?? "—"}</td><td>{r.item} · {r.itemNome ?? "—"}</td>
            <td><span className={"ct-badge "+(r.origem.startsWith("Direto")?"direct":r.origem.startsWith("Estimado")?"estimated":"allocated")}>{r.origem}</span></td>
            <td>{brl(r.valor ?? 0)}</td></tr>)}</tbody></table></div>
          <div className="ct-toolbar"><span>Página {page+1} de {Math.max(1,Math.ceil(visible.length/100))}</span><div>
            <button disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button>
            <button disabled={(page+1)*100>=visible.length} onClick={()=>setPage(page+1)}>Próxima</button></div></div></>}
        </section>
        <p className="ct-note">Rateio de máquinas por horas e histórico do equipamento. Apontamentos de RH vinculados ao subprocesso de máquinas são excluídos para reduzir dupla contagem. Despesas contábeis e indiretas são estimadas por área apontada no mês e objeto de custo. A conciliação pode exigir revisão de sobreposições. Serviços sem zona só recebem atribuição quando o cadastro identifica uma única zona.</p>
      </>}
      {!data && !loading && <section className="ct-panel"><p>Selecione os filtros e consulte os custos do período.</p></section>}
    </div>
    {data && <div className="ct-print"><h1>Custo por Talhão</h1>
      <p>{loadedPeriod} · {faz ? farmName(Number(faz)) : "Todas as fazendas"}{zona ? " · Zona "+zona : ""}{tal ? " · Talhão "+tal : ""}{data.empenho != null ? " · Empenho "+data.empenho : ""}{data.subprocessosSelecionados?.length ? " · "+data.subprocessosSelecionados.map(id=>subprocessos.find(s=>s.id===id)?.nome ?? id).join(", ") : ""}</p>
      {data.detalhado && <p>Valores contábeis rateados pela área apontada. Lançamentos sem rateio ou sem área apontada não são distribuídos.</p>}
      {(atividade || category) && <p>{atividade ? "Atividade: "+atividade.split("|")[1] : ""} {category ? " · Categoria: "+category : ""}</p>}
      <p><b>Total {brl(sum(visible))}</b></p>
      <h2>Resumo por categoria</h2>
      <table><thead><tr><th>Categoria</th><th>Valor</th></tr></thead><tbody>
        {printCategories.map(c=><tr key={c.name}><td>{c.name}</td><td>{brl(c.value)}</td></tr>)}
      </tbody></table>
      <h2>Custos por atividade</h2>
      <table><thead><tr><th>Atividade</th><th>Valor</th></tr></thead><tbody>
        {byActivity.slice(0,20).map(a=><tr key={a.name}><td>{a.name.split("|")[1]}</td><td>{brl(a.value)}</td></tr>)}
        {byActivity.length>20 && <tr><td>Demais atividades</td><td>{brl(byActivity.slice(20).reduce((s,a)=>s+a.value,0))}</td></tr>}
      </tbody></table>
      {["Insumos","Serviços de terceiros"].map(categoria=>{
        const items=printItems.filter(r=>r.categoria===categoria);
        if(!items.length) return null;
        return <section key={categoria}><h2>Detalhamento · {categoria}</h2>
          <table><thead><tr><th>Item</th><th>Valor</th></tr></thead>
          <tbody>{items.slice(0,20).map((r,i)=><tr key={i}>
            <td>{[r.item,r.nome].filter(Boolean).join(" · ") || "Sem descrição"}</td><td>{brl(r.valor)}</td></tr>)}
            {items.length>20 && <tr><td>Demais itens ({items.length-20})</td>
              <td>{brl(items.slice(20).reduce((s,r)=>s+r.valor,0))}</td></tr>}
            <tr><td><b>Total {categoria}</b></td><td><b>{brl(items.reduce((s,r)=>s+r.valor,0))}</b></td></tr>
          </tbody></table>
        </section>;
      })}
      <p>Detalhamento completo disponível na exportação Excel. Valores rateados e estimados sujeitos a conciliação contábil.</p>
    </div>}
  </div>;
}
