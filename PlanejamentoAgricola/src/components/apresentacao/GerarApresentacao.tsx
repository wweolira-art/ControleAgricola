import {useEffect,useMemo,useRef,useState,type DragEvent} from "react";
import {useApp,type Page} from "../../store";
import {pathFromPage} from "../../lib/appRoutes";
import {canAccessPage} from "../../lib/permissions";
import {GESTAO_COLHEITA_EMBED_TABS,INDICADORES_GROUPS} from "../../lib/nativeEmbedTabs";
import {COST_PLANNING_TABS} from "../../lib/permissions";
import {atualizarDashboardsExportacao} from "../../lib/atualizarDashboardApresentacao";
import {atualizarVisualSalvo} from "../../lib/atualizarVisualApresentacao";
import {
  exportarApresentacao,lerApresentacao,novoId,renderizarSlide,salvarApresentacao,
  lerBibliotecaApresentacoes,salvarBibliotecaApresentacoes,
  prepararImagemCapa,slideValido,secoesSubcapa,
  type BibliotecaApresentacoes,type ConteudoAbertura,type ControleVisual,type SlidePersonalizado,type VisualSlide,type ImagemSlide,
} from "../../lib/apresentacaoPersonalizada";
import "./apresentacao.css";

type Fonte={id:string;label:string;caminho:string};
type Item={id:string;titulo:string};
type Pedido={slide:string;fonteId:string;substituir?:string;datas?:string[]};
const MIME="application/x-agro-visual";
const novoSlide=(n:number):SlidePersonalizado=>({id:novoId(),titulo:"Slide "+n,visuais:[]});
function numerarSlides(lista:SlidePersonalizado[]) {
  return lista.map((s,i)=>/^Slide \d+$/.test(s.titulo)?{...s,titulo:"Slide "+(i+1)}:s);
}

export function GerarApresentacao() {
  const {authUser,siteGroups,sheets}=useApp();
  const fontes=useMemo(()=>{
    const permissoes=authUser?.permissions??[], lista:Fonte[]=[];
    const add=(label:string,p:Page)=>{
      if(!canAccessPage(permissoes,p,siteGroups)) return;
      const caminho=pathFromPage(p,sheets,siteGroups);
      if(!lista.some(f=>f.caminho===caminho)) lista.push({id:caminho,label,caminho});
    };
    const grupo=siteGroups.find(g=>g.nativeKey==="indicadores");
    if(grupo) {
      add("Indicador CTT · Indicadores – Colhedora e tratores",{kind:"siteGroup",groupId:grupo.id,
        section:"agricola",tabKey:"colheita-producao",subPath:["desempenho-e-producao","indicador-ctt"]});
      add("Indicador CTT · Perdas na colheita",{kind:"siteGroup",groupId:grupo.id,
        section:"agricola",tabKey:"colheita-producao",subPath:["qualidade-colheita"]});
      add("Gestão de colheita-CTT · Consumo de combustível",{kind:"siteGroup",groupId:grupo.id,
        section:"agricola",tabKey:"colheita-producao",subPath:["consumo-de-combustivel"]});
      add("Gestão de manutenção · Disponibilidade Mecânica",{kind:"siteGroup",groupId:grupo.id,
        section:"automotivo",tabKey:"gestao-manutencao"});
      for(const sec of INDICADORES_GROUPS) for(const rel of sec.reports)
        if(rel.native && !grupo.hiddenNativeTabs?.includes(rel.id))
          add(sec.title+" · "+rel.label,{kind:"siteGroup",groupId:grupo.id,section:sec.id,tabKey:rel.id});
    }
    const colheita=siteGroups.find(g=>g.nativeKey==="gestao-colheita");
    if(colheita) for(const tab of GESTAO_COLHEITA_EMBED_TABS)
      if(!colheita.hiddenNativeTabs?.includes(tab.id))
        add("Gestão de colheita · "+tab.label,{kind:"siteGroup",groupId:colheita.id,tabKey:tab.id});
    for(const tab of COST_PLANNING_TABS) add("Custo e Planejamento · "+tab.label,{kind:"costPlanning",view:{tab:tab.tab}});
    for(const s of sheets.filter(s=>s.visible && s.kind==="cost_center"))
      add("Centro de custo · "+s.title,{kind:"costPlanning",view:{tab:"sheet",sheetId:s.id}});
    return lista;
  },[authUser,siteGroups,sheets]);
  const [fonte,setFonte]=useState("");
  const atual=fontes.find(f=>f.id===fonte)??fontes[0];
  const [itens,setItens]=useState<Item[]>([]);
  const [slides,setSlides]=useState<SlidePersonalizado[]>(()=>[novoSlide(1)]);
  const [slideAtivo,setSlideAtivo]=useState("");
  const [multiplos,setMultiplos]=useState(false);
  const ativo=slides.find(s=>s.id===slideAtivo)??slides[0];
  const [carregado,setCarregado]=useState(false);
  const [biblioteca,setBiblioteca]=useState<BibliotecaApresentacoes>([]);
  const [apId,setApId]=useState<string>(novoId);
  const [nome,setNome]=useState("Minha apresentação");
  const [salvando,setSalvando]=useState(false);
  const [status,setStatus]=useState("");
  const [exportando,setExportando]=useState(false);
  const [atualizandoVisual,setAtualizandoVisual]=useState<string|null>(null);
  const [atualizarAntesExportar,setAtualizarAntesExportar]=useState(false);
  const [apresentando,setApresentando]=useState(false);
  const [pos,setPos]=useState(0);
  const [substituir,setSubstituir]=useState<{slide:string;visual:string}|null>(null);
  const [edicaoPeriodo,setEdicaoPeriodo]=useState<{
    slide:string;visual:string;titulo:string;fonte:string;controles:ControleVisual[];etapa:"editar"|"consultar";
  }|null>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const pedidos=useRef(new Map<string,Pedido>());
  const restauracao=useRef<ControleVisual[]|null>(null);
  const chave=authUser?.email??"usuario";
  useEffect(()=>{
    let vivo=true;
    setCarregado(false);
    Promise.all([lerApresentacao(chave),lerBibliotecaApresentacoes(chave)]).then(([d,b])=>{
      if(vivo) {
        if(d?.slides?.length) {setSlides(d.slides);setApId(d.id??novoId());setNome(d.nome??"Minha apresentação");}
        setBiblioteca(b);setCarregado(true);
      }
    }).catch(()=>{if(vivo) setStatus("Não foi possível abrir o rascunho local.");});
    return ()=>{vivo=false;};
  },[chave]);
  useEffect(()=>{
    if(!carregado) return;
    const timer=window.setTimeout(()=>{void salvarApresentacao(chave,{slides,id:apId,nome}).catch(()=>setStatus("Não foi possível salvar o rascunho local."));},300);
    return ()=>clearTimeout(timer);
  },[slides,apId,nome,carregado,chave]);
  useEffect(()=>{
    function receber(ev:MessageEvent) {
      if(ev.origin!==location.origin || ev.source!==frame.current?.contentWindow) return;
      const d=ev.data;
      if(d?.tipo==="visual-picker:restauracao-falhou") {
        setStatus("Não foi possível restaurar todos os filtros. Ajuste-os diretamente na origem antes de consultar.");return;
      }
      if(d?.tipo==="visual-picker:catalogo" && Array.isArray(d.itens)) {
        setItens(d.itens);
        if(d.itens.length && restauracao.current) {
          frame.current?.contentWindow?.postMessage({tipo:"visual-picker:restaurar",controles:restauracao.current},location.origin);
          restauracao.current=null;
        }
      }
      if(d?.tipo!=="visual-picker:imagem" && d?.tipo!=="visual-picker:erro") return;
      const pedido=pedidos.current.get(d.pedido);
      if(!pedido) return;
      pedidos.current.delete(d.pedido);
      if(d.tipo==="visual-picker:erro") {setStatus(d.erro||"Falha ao capturar.");return;}
      if(typeof d.imagem!=="string" || !d.imagem.startsWith("data:image/png")) return;
      if(pedido.datas && d.filtrosDeclarados && Array.isArray(d.filtros) && d.filtros.some((f:string)=>/\d{4}-\d{2}-\d{2}/.test(String(f))) &&
        pedido.datas.some(data=>!d.filtros.some((f:string)=>String(f).includes(data)))) {
        setStatus("O relatório ainda mostra outro período. Clique em Consultar na origem e tente novamente.");return;
      }
      const visual:VisualSlide={id:pedido.substituir??novoId(),titulo:String(d.titulo),imagem:d.imagem,
        filtros:Array.isArray(d.filtros)?d.filtros.map(String):[],
        caminho:typeof d.caminho==="string" && d.caminho.startsWith("/") && !d.caminho.startsWith("//")?d.caminho:pedido.fonteId,
        fonteId:pedido.fonteId,
        controles:Array.isArray(d.controles)?d.controles:undefined,versaoCaptura:3,layoutAmplo:!!d.layoutAmplo,
        contexto:typeof d.contexto==="string"?d.contexto:undefined};
      setSlides(prev=>prev.map(s=>s.id!==pedido.slide?s:{...s,visuais:pedido.substituir
        ?s.visuais.map(v=>v.id===pedido.substituir?visual:v):[...s.visuais,visual]}));
      setSubstituir(null);setEdicaoPeriodo(null);setStatus(pedido.substituir?"Visual atualizado. Salve a apresentação para manter a alteração.":"Visual adicionado ao slide.");
    }
    window.addEventListener("message",receber);
    return ()=>window.removeEventListener("message",receber);
  },[]);
  useEffect(()=>{
    if(!apresentando) return;
    const tecla=(e:KeyboardEvent)=>{
      if(e.key==="Escape") setApresentando(false);
      if(e.key==="ArrowRight") setPos(p=>Math.min(slides.length-1,p+1));
      if(e.key==="ArrowLeft") setPos(p=>Math.max(0,p-1));
    };
    window.addEventListener("keydown",tecla);
    return ()=>window.removeEventListener("keydown",tecla);
  },[apresentando,slides.length]);
  function capturar(id:string,slide:string) {
    if(!frame.current?.contentWindow) return;
    const substituicao=substituir?.slide===slide?substituir.visual:undefined;
    const destino=slides.find(s=>s.id===slide);
    const pendente=[...pedidos.current.values()].some(p=>p.slide===slide && !p.substituir);
    if(!substituicao && (destino?.tipo || (!multiplos && (destino?.visuais.length || pendente)))) {
      const novo=novoSlide(slides.length+1);
      setSlides(prev=>{
        const i=prev.findIndex(s=>s.id===slide);
        const lista=[...prev];lista.splice(i<0?lista.length:i+1,0,novo);
        return numerarSlides(lista);
      });
      slide=novo.id;
    }
    setSlideAtivo(slide);
    const pedido=novoId();
    pedidos.current.set(pedido,{slide,fonteId:atual?.id??"",substituir:substituicao,
      datas:edicaoPeriodo?.etapa==="consultar" && edicaoPeriodo.visual===substituicao
        ?edicaoPeriodo.controles.filter(c=>c.tipo==="date").map(c=>c.valor):undefined});
    frame.current.contentWindow.postMessage({tipo:"visual-picker:capturar",id,pedido},location.origin);
    window.setTimeout(()=>{
      if(pedidos.current.delete(pedido)) setStatus("A captura não respondeu. Consulte o visual e tente novamente.");
    },15000);
  }
  function mudarFonte(id:string) {restauracao.current=null;setItens([]);setFonte(id);setStatus("");setSubstituir(null);setEdicaoPeriodo(null);}
  function atualizarSlide(id:string,fn:(s:SlidePersonalizado)=>SlidePersonalizado) {
    setSlides(prev=>prev.map(s=>s.id===id?fn(s):s));
  }
  async function atualizarVisual(s:SlidePersonalizado,v:VisualSlide) {
    if(atualizandoVisual) return;
    if(!fontes.some(f=>f.id===v.fonteId || f.caminho===v.caminho ||
      (v.caminho.startsWith(f.caminho+"/") && f.caminho.endsWith("/colheita-producao")))) {
      setStatus("Origem indisponível para este usuário.");return;
    }
    setAtualizandoVisual(v.id);setStatus("Consultando a origem com os filtros salvos…");
    try {
      const novo=await atualizarVisualSalvo(v);
      atualizarSlide(s.id,slide=>({...slide,visuais:slide.visuais.map(x=>x.id===v.id?novo:x)}));
      setStatus("Visual atualizado com os dados atuais do período salvo.");
    } catch(e) {setStatus(e instanceof Error?e.message:"Não foi possível atualizar o visual.");}
    finally {setAtualizandoVisual(null);}
  }
  function adicionarAbertura(tipo:"capa"|"subcapa") {
    const existente=slides.find(s=>s.tipo===tipo);
    if(existente) {setSlideAtivo(existente.id);setStatus("Esta abertura já existe. Edite-a na lista de slides.");return;}
    const abertura:ConteudoAbertura=tipo==="capa"
      ?{subtitulo:"",descricao:"",campos:[],mostrarTexto:false}
      :{subtitulo:"",descricao:"",campos:[],secoes:[{titulo:"",itens:[""]}]};
    const s:SlidePersonalizado={id:novoId(),titulo:tipo==="capa"?"Capa":"Subcapa",tipo,abertura,visuais:[]};
    setSlides(prev=>{
      const i=tipo==="capa"?0:prev[0]?.tipo==="capa"?1:0;
      const lista=[...prev];lista.splice(i,0,s);return numerarSlides(lista);
    });
    setSlideAtivo(s.id);setSubstituir(null);setEdicaoPeriodo(null);setStatus("");
  }
  function editarPeriodo(s:SlidePersonalizado,v:VisualSlide) {
    const f=fontes.find(x=>x.caminho===v.caminho)??fontes.find(x=>x.id===v.fonteId);
    if(!f) {setStatus("Origem indisponível para este usuário.");return;}
    if(!v.controles?.some(c=>c.tipo==="date")) {
      setStatus("Este visual não tem datas salvas. Abra a origem, ajuste o período e capture-o novamente.");
      if(atual?.id!==f.id) setItens([]);
      setFonte(f.id);setSlideAtivo(s.id);setSubstituir({slide:s.id,visual:v.id});return;
    }
    setEdicaoPeriodo({slide:s.id,visual:v.id,titulo:v.titulo,fonte:f.id,controles:v.controles.map(c=>({...c})),etapa:"editar"});
    setSlideAtivo(s.id);setSubstituir(null);setStatus("");
  }
  function aplicarPeriodo() {
    if(!edicaoPeriodo) return;
    if(edicaoPeriodo.controles.some(c=>c.tipo==="date"&&!c.valor)) {setStatus("Informe as datas do período.");return;}
    const datas=edicaoPeriodo.controles.filter(c=>c.tipo==="date");
    if(datas.length===2 && datas[0]!.valor>datas[1]!.valor) {setStatus("A data inicial deve ser anterior ou igual à final.");return;}
    if(atual?.id===edicaoPeriodo.fonte && frame.current?.contentWindow) {
      frame.current.contentWindow.postMessage({tipo:"visual-picker:restaurar",controles:edicaoPeriodo.controles},location.origin);
    } else {
      restauracao.current=edicaoPeriodo.controles;setItens([]);setFonte(edicaoPeriodo.fonte);
    }
    setSubstituir({slide:edicaoPeriodo.slide,visual:edicaoPeriodo.visual});
    setEdicaoPeriodo({...edicaoPeriodo,etapa:"consultar"});
    setStatus("Na origem, clique em Consultar e aguarde os dados do novo período.");
  }
  function gerarPeriodo() {
    if(!edicaoPeriodo) return;
    const encontrados=itens.filter(i=>i.titulo===edicaoPeriodo.titulo);
    if(encontrados.length!==1) {setStatus("Selecione o visual correspondente no catálogo para substituir.");return;}
    capturar(encontrados[0]!.id,edicaoPeriodo.slide);
  }
  function moverSlide(i:number,delta:number) {
    setSlides(prev=>{const next=[...prev],j=i+delta;if(j<0||j>=next.length)return prev;
      [next[i],next[j]]=[next[j]!,next[i]!];return next;});
  }
  function soltar(e:DragEvent,slide:string) {
    e.preventDefault();
    const id=e.dataTransfer.getData(MIME);
    if(id && itens.some(x=>x.id===id)) capturar(id,slide);
  }
  async function exportar() {
    setExportando(true);setStatus("");
    try {
      const completos=slides.filter(slideValido);
      if(!completos.length) {setStatus("Adicione um visual, capa ou subcapa com título antes de exportar.");return;}
      let resultado=completos;
      if(atualizarAntesExportar) {
        setStatus("Atualizando os dashboards antigos. A consulta pode levar alguns instantes.");
        try {
          resultado=await atualizarDashboardsExportacao(completos);
          const atualizados=new Map(resultado.map(s=>[s.id,s]));
          setSlides(prev=>prev.map(s=>atualizados.get(s.id)??s));
        } catch(e) {
          setStatus((e instanceof Error?e.message:"Falha ao atualizar o Dashboard.")+" Desmarque a atualização para exportar os visuais salvos.");
          return;
        }
      }
      setStatus("Gerando PowerPoint…");
      await exportarApresentacao(resultado);
      const ignorados=slides.length-completos.length;
      setStatus("PowerPoint gerado."+(ignorados?" "+ignorados+" slide(s) vazio(s) foram ignorados.":""));
    }
    catch(e) {setStatus(e instanceof Error?e.message:"Falha ao exportar.");}
    finally {setExportando(false);}
  }
  async function guardar(atualizarMensagem=true) {
    const registro={id:apId,nome:nome.trim()||"Minha apresentação",slides,atualizadoEm:new Date().toISOString()};
    const lista=[registro,...biblioteca.filter(a=>a.id!==apId)];
    await salvarBibliotecaApresentacoes(chave,lista);
    setBiblioteca(lista);
    if(atualizarMensagem) setStatus("Apresentação salva neste navegador.");
  }
  async function executarBiblioteca(acao:"salvar"|"nova"|"abrir"|"excluir",id?:string) {
    if(salvando||!carregado) return;
    if(acao==="excluir" && !window.confirm("Excluir esta apresentação salva?")) return;
    setSalvando(true);
    try {
      if(acao==="salvar") {await guardar();return;}
      if(acao==="excluir") {
        const lista=biblioteca.filter(a=>a.id!==id);
        await salvarBibliotecaApresentacoes(chave,lista);setBiblioteca(lista);
        if(id===apId) {const s=novoSlide(1);setSlides([s]);setSlideAtivo(s.id);setApId(novoId());setNome("Minha apresentação");setSubstituir(null);}
        setStatus("Apresentação excluída da biblioteca.");return;
      }
      const destino=acao==="abrir"?biblioteca.find(a=>a.id===id):undefined;
      if(acao==="abrir" && (!destino||destino.id===apId)) return;
      if(slides.some(s=>s.visuais.length || s.tipo || s.imagens?.length) || biblioteca.some(a=>a.id===apId)) await guardar(false);
      if(destino) {
        setSlides(destino.slides);setApId(destino.id);setNome(destino.nome);
        setSlideAtivo(destino.slides[0]?.id??"");setStatus("Apresentação aberta.");
      } else {
        const s=novoSlide(1);setSlides([s]);setSlideAtivo(s.id);setApId(novoId());setNome("Nova apresentação");
        setStatus("Nova apresentação criada.");
      }
      setSubstituir(null);setEdicaoPeriodo(null);
    } catch {setStatus("Não foi possível salvar ou abrir a apresentação local.");}
    finally {setSalvando(false);}
  }
  return <div className="apresentacao-builder">
    <div className="apresentacao-toolbar apresentacao-cabecalho">
      <div><h3>Montar apresentação</h3><p>Escolha uma origem, ajuste os filtros no relatório e arraste os visuais para os slides.</p></div>
      <label>Nome da apresentação <input value={nome} onChange={e=>setNome(e.target.value)}/></label>
      <button className="btn primary" disabled={!carregado||salvando} onClick={()=>void executarBiblioteca("salvar")}>Salvar apresentação</button>
      <button className="btn" disabled={!carregado||salvando} onClick={()=>void executarBiblioteca("nova")}>Nova apresentação</button>
      <button className="btn" disabled={!slides.some(slideValido)} onClick={()=>{setPos(0);setApresentando(true);}}>Apresentar</button>
      <button className="btn primary" disabled={exportando||!slides.some(slideValido)} onClick={()=>void exportar()}>
        {exportando?"Gerando…":"Exportar PowerPoint"}</button>
    </div>
    <div className="apresentacao-exportacao">
      <label><input type="checkbox" checked={atualizarAntesExportar} disabled={exportando}
        onChange={e=>setAtualizarAntesExportar(e.target.checked)}/> Atualizar dashboards antigos antes de exportar</label>
      {slides.some(s=>!slideValido(s)) && <small>Slides vazios serão ignorados na exportação.</small>}
    </div>
    {status && <p role="status">{status}</p>}
    <details className="apresentacao-biblioteca">
      <summary>Apresentações salvas ({biblioteca.length})</summary>
      {biblioteca.length?biblioteca.map(a=><div className="apresentacao-toolbar" key={a.id}>
        <strong>{a.nome}</strong><small>{new Date(a.atualizadoEm).toLocaleString("pt-BR")} · {a.slides.length} slide(s){a.id===apId?" · Aberta":""}</small>
        <button className="btn" disabled={salvando||a.id===apId} onClick={()=>void executarBiblioteca("abrir",a.id)}>Abrir</button>
        <button className="btn" disabled={salvando} onClick={()=>void executarBiblioteca("excluir",a.id)}>Excluir</button>
      </div>):<p>Nenhuma apresentação salva.</p>}
    </details>
    <div className="apresentacao-workspace">
      <section className="apresentacao-fontes">
        <h3>Visuais disponíveis</h3>
        <label>Origem do visual<select value={atual?.id??""} onChange={e=>mudarFonte(e.target.value)}>
          {fontes.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}
        </select></label>
        {atual && <iframe key={atual.id} ref={frame} title="Relatório e filtros do visual"
          src={atual.caminho+"?visual-picker=1"} className="apresentacao-frame"/>}
        <p>Após alterar os filtros, consulte o relatório. Os visuais abaixo usam os dados exibidos.</p>
        {substituir && <p role="status">Selecione o visual para substituir a captura anterior. <button className="btn" onClick={()=>setSubstituir(null)}>Cancelar</button></p>}
        <div className="apresentacao-catalogo">
          {itens.length?itens.map(item=><div key={item.id} className="apresentacao-item" draggable
            onDragStart={e=>{e.dataTransfer.setData(MIME,item.id);e.dataTransfer.effectAllowed="copy";}}>
            <span aria-hidden="true">⠿</span><strong>{item.titulo}</strong>
            <button className="btn" onClick={()=>capturar(item.id,substituir?.slide??ativo!.id)}>
              {substituir?"Substituir":"Adicionar"}</button>
          </div>):<p>Nenhum visual disponível nesta tela. Consulte os dados ou escolha outra origem.</p>}
        </div>
      </section>
      <section className="apresentacao-slides">
        <div className="apresentacao-toolbar"><h3>Slides</h3><button className="btn primary" onClick={()=>{
          const s=novoSlide(slides.length+1);setSlides(p=>[...p,s]);setSlideAtivo(s.id);setSubstituir(null);
        }}>+ Slide</button>
          <button className="btn" disabled={slides.some(s=>s.tipo==="capa")} onClick={()=>adicionarAbertura("capa")}>+ Capa</button>
          <button className="btn" disabled={slides.some(s=>s.tipo==="subcapa")} onClick={()=>adicionarAbertura("subcapa")}>+ Subcapa</button>
        </div>
        <label><input type="checkbox" checked={multiplos} onChange={e=>setMultiplos(e.target.checked)}/> Permitir vários visuais no mesmo slide</label>
        {edicaoPeriodo && <div className="apresentacao-periodo">
          <strong>Atualizar período · {edicaoPeriodo.titulo}</strong>
          {edicaoPeriodo.etapa==="editar" ? <>
            {edicaoPeriodo.controles.filter(c=>c.tipo==="date").map(c=><label key={c.indice}>
              {c.nome==="Filtro"?"Data":c.nome}
              <input type="date" value={c.valor} onChange={e=>setEdicaoPeriodo(p=>p?{...p,controles:p.controles.map(x=>x.indice===c.indice?{...x,valor:e.target.value}:x)}:p)}/>
            </label>)}
            <button className="btn primary" onClick={aplicarPeriodo}>Aplicar filtros na origem</button>
          </> : <>
            <p>Consulte o relatório na origem. Depois gere o visual atualizado para substituir o slide.</p>
            <button className="btn primary" disabled={!itens.some(i=>i.titulo===edicaoPeriodo.titulo)} onClick={gerarPeriodo}>Gerar atualização do slide</button>
            <button className="btn" onClick={()=>{setEdicaoPeriodo({...edicaoPeriodo,etapa:"editar"});setSubstituir(null);}}>Editar datas</button>
          </>}
          <button className="btn" onClick={()=>{restauracao.current=null;setEdicaoPeriodo(null);setSubstituir(null);setStatus("");}}>Cancelar</button>
        </div>}
        {slides.some(s=>s.visuais.length>1) && <button className="btn" onClick={()=>{
          const lista=numerarSlides(slides.flatMap(s=>s.visuais.length<=1?[s]:s.visuais.map((v,i)=>
            i===0?{...s,visuais:[v]}:{id:novoId(),titulo:"Slide 1",visuais:[v]})));
          setSlides(lista);setSlideAtivo(lista[0]!.id);setSubstituir(null);
          setStatus("Visuais separados em slides individuais.");
        }}>Separar visuais em slides</button>}
        {slides.map((s,i)=><article key={s.id} className={`apresentacao-slide ${ativo?.id===s.id?"selecionado":""}`}
          onDragOver={e=>e.preventDefault()} onDrop={e=>soltar(e,s.id)}>
          <div className="apresentacao-toolbar">
            <button className="btn" onClick={()=>{setSlideAtivo(s.id);setSubstituir(null);}}>Selecionar {i+1}</button>
            <input aria-label={"Título do slide "+(i+1)} placeholder={s.tipo==="capa"?"Título opcional":undefined}
              value={s.titulo} onChange={e=>atualizarSlide(s.id,x=>({...x,titulo:e.target.value}))}/>
            <button className="btn" disabled={!i} onClick={()=>moverSlide(i,-1)} aria-label="Mover para cima">↑</button>
            <button className="btn" disabled={i===slides.length-1} onClick={()=>moverSlide(i,1)} aria-label="Mover para baixo">↓</button>
            <button className="btn" disabled={slides.length===1} onClick={()=>setSlides(p=>numerarSlides(p.filter(x=>x.id!==s.id)))}>Excluir</button>
          </div>
          {s.tipo?<EditorAbertura slide={s} atualizar={fn=>atualizarSlide(s.id,x=>({...x,abertura:fn(x.abertura??{subtitulo:"",descricao:"",campos:[]})}))}
            erro={setStatus}/>:s.visuais.length?s.visuais.map(v=><div className="apresentacao-captura" key={v.id}>
            <img src={v.imagem} alt={v.titulo}/><strong>{v.titulo}</strong>
            <small>{v.filtros.join(" · ")||"Sem filtros identificados"}</small>
            <div><button className="btn" onClick={()=>editarPeriodo(s,v)}>Editar período</button>
            <button className="btn" disabled={!!atualizandoVisual} onClick={()=>void atualizarVisual(s,v)}>
              {atualizandoVisual===v.id?"Atualizando…":"Atualizar visual"}
            </button>
            <button className="btn" onClick={()=>atualizarSlide(s.id,x=>({...x,visuais:x.visuais.filter(a=>a.id!==v.id)}))}>Remover</button></div>
          </div>):<p>Arraste um visual ou adicione uma imagem a este slide.</p>}
          <EditorImagensSlide slide={s} erro={setStatus} atualizar={fn=>atualizarSlide(s.id,x=>({...x,imagens:fn(x.imagens??[])}))}/>
        </article>)}
      </section>
    </div>
    {apresentando && <ApresentacaoTela slides={slides} pos={pos} setPos={setPos} fechar={()=>setApresentando(false)}/>}
  </div>;
}

function EditorImagensSlide({slide,atualizar,erro}:{slide:SlidePersonalizado;atualizar:(fn:(itens:ImagemSlide[])=>ImagemSlide[])=>void;erro:(s:string)=>void}) {
  const mudar=(id:string,valor:Partial<ImagemSlide>)=>atualizar(itens=>itens.map(i=>i.id===id?{...i,...valor}:i));
  return <details className="apresentacao-config-subcapa apresentacao-imagens-slide">
    <summary>Imagens do slide ({slide.imagens?.length??0})</summary>
    <label>Adicionar imagem
      <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={e=>{
        const arquivos=[...(e.target.files??[])];e.target.value="";if(!arquivos.length) return;
        void Promise.all(arquivos.map(prepararImagemCapa)).then(fontes=>atualizar(itens=>[
          ...itens,...fontes.map((src,j)=>{
            const grande=!slide.tipo&&!slide.visuais.length&&!itens.length&&fontes.length===1;
            const n=itens.length+j;
            return {id:novoId(),src,x:grande?20:Math.max(0,62-(n%3)*18),y:grande?15:Math.min(70,18+Math.floor(n/3)*18),largura:grande?60:32};
          }),
        ])).catch(err=>erro(err instanceof Error?err.message:"Falha ao carregar a imagem."));
      }}/>
    </label>
    {(slide.imagens??[]).map((img,i)=><div className="apresentacao-imagem-item" key={img.id}>
      <img src={img.src} alt={"Imagem "+(i+1)}/>
      <div>{([['x','Posição horizontal'],['y','Posição vertical'],['largura','Largura']] as const).map(([campo,rotulo])=><label key={campo}>
        {rotulo} (%) <input type="number" min={campo==="largura"?1:0} max={campo==="largura"?100:99} value={img[campo]}
          onChange={e=>{const n=Number(e.target.value);if(Number.isFinite(n)) mudar(img.id,{[campo]:Math.max(campo==="largura"?1:0,Math.min(campo==="largura"?100:99,n))});}}/>
      </label>)}</div>
      <button className="btn" onClick={()=>atualizar(itens=>itens.filter(x=>x.id!==img.id))}>Remover imagem</button>
    </div>)}
  </details>;
}

function EditorAbertura({slide,atualizar,erro}:{
  slide:SlidePersonalizado;atualizar:(fn:(a:ConteudoAbertura)=>ConteudoAbertura)=>void;erro:(s:string)=>void;
}) {
  const a=slide.abertura??{subtitulo:"",descricao:"",campos:[]};
  return <div className="apresentacao-abertura">
    {slide.tipo==="capa" && <>
      <label>Imagem da capa
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
          const file=e.target.files?.[0];if(!file) return;
          void prepararImagemCapa(file).then(imagem=>atualizar(x=>({...x,imagem})))
            .catch(err=>erro(err instanceof Error?err.message:"Falha ao carregar a imagem."));
          e.target.value="";
        }}/>
      </label>
      {a.imagem && <button className="btn" onClick={()=>atualizar(x=>({...x,imagem:undefined}))}>Remover imagem</button>}
      <label className="apresentacao-check"><input type="checkbox" checked={a.mostrarTexto!==false}
        onChange={e=>atualizar(x=>({...x,mostrarTexto:e.target.checked}))}/> Exibir título e subtítulo sobre a imagem</label>
      <EditorTextosCapa slide={slide} abertura={a} atualizar={atualizar}/>
    </>}
    {slide.tipo==="capa" && <label>Subtítulo <input value={a.subtitulo} onChange={e=>atualizar(x=>({...x,subtitulo:e.target.value}))}/></label>}
    {slide.tipo==="subcapa" && <details className="apresentacao-config-subcapa">
      <summary>Configurações da subcapa · {secoesSubcapa(a).length} seção(ões)</summary>
      <EditorSecoesSubcapa abertura={a} atualizar={atualizar}/>
    </details>}
  </div>;
}

function EditorSecoesSubcapa({abertura,atualizar}:{
  abertura:ConteudoAbertura;atualizar:(fn:(a:ConteudoAbertura)=>ConteudoAbertura)=>void;
}) {
  const secoes=secoesSubcapa(abertura);
  function alterar(i:number,valor:{titulo?:string;itens?:string[]}) {
    atualizar(a=>({...a,secoes:secoesSubcapa(a).map((s,j)=>j===i?{...s,...valor}:s)}));
  }
  return <>
    <small>Organize a subcapa em títulos de seção e tópicos. Digite um tópico por linha.</small>
    {secoes.map((s,i)=><div className="apresentacao-secao-subcapa" key={i}>
      <label>Título da seção <input value={s.titulo} placeholder="Ex.: Indicadores CCT"
        onChange={e=>alterar(i,{titulo:e.target.value})}/></label>
      <label>Tópicos <textarea rows={Math.max(3,Math.min(10,s.itens.length+1))} value={s.itens.join("\n")}
        placeholder="Um tópico por linha" onChange={e=>alterar(i,{itens:e.target.value.split("\n")})}/></label>
      <button className="btn" onClick={()=>atualizar(a=>({...a,secoes:secoesSubcapa(a).filter((_,j)=>j!==i)}))}>Remover seção</button>
    </div>)}
    <button className="btn" onClick={()=>atualizar(a=>({...a,secoes:[...secoesSubcapa(a),{titulo:"",itens:[""]}]}))}>+ Seção</button>
    <button className="btn" onClick={()=>{
      if(secoes.some(s=>s.titulo.trim()||s.itens.some(i=>i.trim())) && !window.confirm("Substituir as seções atuais pelo exemplo?")) return;
      atualizar(a=>({...a,secoes:[
        {titulo:"Indicadores CCT",itens:["Indicadores de produtividade e eficiência","Colhido/Equipamento/dia","Horas trabalhadas x horas disponíveis","Disponibilidade mecânica","Perdas visíveis","Índice de impureza vegetal"]},
        {titulo:"Indicadores de Consumo",itens:["Litros por hora (L/h)","Litros por tonelada (L/t)","Consumo de óleo hidráulico"]},
        {titulo:"Indicadores de Manutenção",itens:["Disponibilidade e confiabilidade","MTBF e MTTR","Tipo de manutenção: corretiva e preventiva","Custo preventivo e corretivo","Custo de pneu por hora","Motivos de perdas","Recapagem x pneu novo"]}
      ]}));
    }}>Usar exemplo de indicadores</button>
  </>;
}

function EditorTextosCapa({slide,abertura,atualizar}:{
  slide:SlidePersonalizado;abertura:ConteudoAbertura;atualizar:(fn:(a:ConteudoAbertura)=>ConteudoAbertura)=>void;
}) {
  const previa=useRef<HTMLDivElement>(null);
  const arrasto=useRef<{id:string;px:number;py:number;x:number;y:number}|null>(null);
  const textos=abertura.textos??[];
  function mudar(id:string,alteracoes:Partial<(typeof textos)[number]>) {
    atualizar(a=>({...a,textos:(a.textos??[]).map(t=>t.id===id?{...t,...alteracoes}:t)}));
  }
  return <>
    <div ref={previa} className="apresentacao-previa-capa">
      {abertura.imagem && <img src={abertura.imagem} alt="Imagem da capa"/>}
      {abertura.mostrarTexto!==false && <div className="apresentacao-titulo-previa">
        <strong>{slide.titulo}</strong><span>{abertura.subtitulo}</span>
      </div>}
      {textos.map(t=><div key={t.id} className="apresentacao-texto-previa"
        tabIndex={0} role="group" aria-label={"Mover texto: "+t.texto}
        title="Arraste para mover ou use as setas do teclado"
        style={{left:t.x+"%",top:t.y+"%",color:t.cor,fontSize:(t.tamanho/16)+"cqw",maxWidth:(98-t.x)+"%"}}
        onKeyDown={e=>{
          const passo=e.shiftKey?5:1;
          if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) return;
          e.preventDefault();
          mudar(t.id,{x:Math.max(0,Math.min(95,t.x+(e.key==="ArrowRight"?passo:e.key==="ArrowLeft"?-passo:0))),
            y:Math.max(0,Math.min(95,t.y+(e.key==="ArrowDown"?passo:e.key==="ArrowUp"?-passo:0)))});
        }}
        onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);arrasto.current={id:t.id,px:e.clientX,py:e.clientY,x:t.x,y:t.y};}}
        onPointerMove={e=>{
          const d=arrasto.current,r=previa.current?.getBoundingClientRect();
          if(!d||d.id!==t.id||!r) return;
          mudar(t.id,{x:Math.max(0,Math.min(95,d.x+(e.clientX-d.px)*100/r.width)),
            y:Math.max(0,Math.min(95,d.y+(e.clientY-d.py)*100/r.height))});
        }}
        onPointerUp={()=>{arrasto.current=null;}} onPointerCancel={()=>{arrasto.current=null;}}>
        {t.texto||"Texto"}
      </div>)}
    </div>
    <button className="btn" onClick={()=>atualizar(a=>({...a,textos:[...(a.textos??[]),
      {id:novoId(),texto:"Novo texto",x:8,y:15+Math.min(60,(a.textos?.length??0)*8),tamanho:48,cor:"#ffffff"}]}))}>+ Texto sobre a capa</button>
    {!!textos.length && <small>Arraste cada texto na prévia ou ajuste as posições X e Y abaixo.</small>}
    {textos.map(t=><div key={t.id} className="apresentacao-editor-texto">
      <label>Texto <textarea rows={2} value={t.texto} onChange={e=>mudar(t.id,{texto:e.target.value})}/></label>
      <label>Tamanho <input type="number" min={12} max={180} value={t.tamanho}
        onChange={e=>mudar(t.id,{tamanho:Math.max(12,Math.min(180,Number(e.target.value)||12))})}/></label>
      <label>Cor <input type="color" value={t.cor} onChange={e=>mudar(t.id,{cor:e.target.value})}/></label>
      <label>Posição X (%) <input type="number" min={0} max={95} value={Math.round(t.x)}
        onChange={e=>mudar(t.id,{x:Math.max(0,Math.min(95,Number(e.target.value)||0))})}/></label>
      <label>Posição Y (%) <input type="number" min={0} max={95} value={Math.round(t.y)}
        onChange={e=>mudar(t.id,{y:Math.max(0,Math.min(95,Number(e.target.value)||0))})}/></label>
      <button className="btn" onClick={()=>atualizar(a=>({...a,textos:(a.textos??[]).filter(v=>v.id!==t.id)}))}>Excluir texto</button>
    </div>)}
  </>;
}

function ApresentacaoTela({slides,pos,setPos,fechar}:{slides:SlidePersonalizado[];pos:number;setPos:(n:number)=>void;fechar:()=>void}) {
  const [src,setSrc]=useState("");
  useEffect(()=>{
    let ativo=true;
    if(slides[pos]) void renderizarSlide(slides[pos]!).then(c=>{if(ativo)setSrc(c.toDataURL());}).catch(()=>setSrc(""));
    return ()=>{ativo=false;};
  },[slides,pos]);
  return <div className="apresentacao-tela" role="dialog" aria-modal="true" aria-label="Apresentação">
    {src && <img src={src} alt={slides[pos]?.titulo??"Slide"}/>}
    <div><button className="btn" disabled={!pos} onClick={()=>setPos(pos-1)}>Anterior</button>
      <span>{pos+1} / {slides.length}</span>
      <button className="btn" disabled={pos>=slides.length-1} onClick={()=>setPos(pos+1)}>Próximo</button>
      <button className="btn" onClick={fechar}>Fechar</button></div>
  </div>;
}
