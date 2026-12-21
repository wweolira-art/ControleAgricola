import {useEffect} from "react";
import {capturarVisualApresentacao} from "../../lib/copy-visual";
import type {ControleVisual} from "../../lib/apresentacaoPersonalizada";

export const visualPickerAtivo=typeof window!=="undefined" && window.self!==window.top &&
  new URLSearchParams(window.location.search).has("visual-picker");
const seletor="[data-presentation-visual], [data-copy-root], .bio-table-section, section.panel, article.panel, .chart-card, .chart-panel, [class*='-chart-card'], [class*='-chart-panel']";
const ids=new WeakMap<HTMLElement,string>();
let proximo=0;
function catalogar() {
  const main=document.querySelector(".main");
  if(!main) return [];
  const candidatos=[...main.querySelectorAll<HTMLElement>(seletor)].filter(el=>{
    const r=el.getBoundingClientRect();
    const inteiro=el.closest("[data-presentation-whole]");
    if(inteiro && inteiro!==el) return false;
    return r.width>40 && r.height>30 && (el.hasAttribute("data-presentation-visual") || !!el.querySelector("table,canvas,svg[role=img],svg.recharts-surface,[role=img]")) &&
      !el.closest("[data-picker-ui]");
  });
  const escolhidos=candidatos.filter(el=>{
    if(el.hasAttribute("data-presentation-visual") || el.hasAttribute("data-copy-root")) return true;
    return !candidatos.some(outro=>outro!==el && el.contains(outro));
  });
  return escolhidos.map(el=>{
    let id=ids.get(el);
    if(!id) {id=String(++proximo);ids.set(el,id);}
    const titulo=(el.dataset.presentationVisual||el.dataset.copyTitle||el.querySelector("h2,h3,h4,th")?.textContent||"Visual")
      .replace(/\s+/g," ").trim().slice(0,120);
    return {id,titulo,el};
  });
}
function controlesAtuais() {
  const main=document.querySelector(".main");
  return [...(main?.querySelectorAll<HTMLInputElement|HTMLSelectElement>("input[type=date],select")??[])]
    .filter(el=>el.getBoundingClientRect().width>0 && !el.closest("[data-picker-ui]"))
    .slice(0,30).map((el,indice)=>{
      const label=el.labels?.[0]?.cloneNode(true) as HTMLElement|undefined;
      label?.querySelectorAll("input,select,button").forEach(n=>n.remove());
      const nome=label?.textContent?.replace(/\s+/g," ").trim()||el.getAttribute("aria-label")||"Filtro";
      const valor=el instanceof HTMLSelectElement ? el.selectedOptions[0]?.textContent?.trim()??el.value : el.value;
      const controle:ControleVisual={tipo:el instanceof HTMLSelectElement?"select":"date",nome,valor:el.value,indice};
      return {el,controle,texto:nome+": "+valor};
    });
}
async function restaurarControles(controles:ControleVisual[]):Promise<boolean> {
  const aplicar=()=>{
    const atuais=controlesAtuais();
    const pares=controles.map(c=>({c,atual:atuais.find(a=>a.controle.indice===c.indice && a.controle.nome===c.nome && a.controle.tipo===c.tipo)}));
    if(pares.some(p=>!p.atual || (p.atual.el instanceof HTMLSelectElement &&
      ![...p.atual.el.options].some(o=>o.value===p.c.valor)))) return false;
    for(const {c,atual} of pares) {
      const el=atual!.el;
      const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,"value")?.set?.call(el,c.valor);
      el.dispatchEvent(new Event("input",{bubbles:true}));
      el.dispatchEvent(new Event("change",{bubbles:true}));
    }
    return true;
  };
  for(let tentativa=0;tentativa<30;tentativa++) {
    if(aplicar()) return true;
    await new Promise(resolve=>window.setTimeout(resolve,500));
  }
  return false;
}
async function aguardarQualidade(condicao:()=>boolean) {
  for(let i=0;i<120;i++) {
    if(condicao()) return;
    await new Promise(resolve=>window.setTimeout(resolve,500));
  }
  throw new Error("A consulta do Dashboard não respondeu.");
}
export function VisualPickerBridge() {
  useEffect(()=>{
    if(!visualPickerAtivo) return;
    document.body.classList.add("visual-picker-mode");
    let assinatura="";
    const publicar=()=>{
      const itens=catalogar().map(({id,titulo})=>({id,titulo}));
      const nova=JSON.stringify(itens);
      if(nova!==assinatura) {
        assinatura=nova;
        window.parent.postMessage({tipo:"visual-picker:catalogo",itens},window.location.origin);
      }
    };
    const receber=async (ev:MessageEvent)=>{
      if(ev.origin!==window.location.origin || ev.source!==window.parent) return;
      if(ev.data?.tipo==="visual-picker:restaurar" && Array.isArray(ev.data.controles)) {
        if(!await restaurarControles(ev.data.controles)) window.parent.postMessage({tipo:"visual-picker:restauracao-falhou"},window.location.origin);
        return;
      }
      if(ev.data?.tipo==="visual-picker:atualizar-qualidade" && Array.isArray(ev.data.controles)) {
        const pedido=ev.data.pedido;
        try {
          if(!await restaurarControles(ev.data.controles)) throw new Error("Não foi possível restaurar os filtros salvos.");
          await new Promise(resolve=>window.setTimeout(resolve,300));
          const botao=[...document.querySelectorAll<HTMLButtonElement>(".indicadores-periodo-filter button")]
            .find(b=>/consultar/i.test(b.textContent??""));
          const revisao=()=>Number(document.querySelector<HTMLElement>("[data-presentation-revisao-qualidade]")?.dataset.presentationRevisaoQualidade??0);
          if(!botao || botao.disabled) throw new Error("Consulta do Dashboard indisponível.");
          const anterior=revisao();botao.click();
          await aguardarQualidade(()=>revisao()>anterior);
          await new Promise(resolve=>window.setTimeout(resolve,500));
          const item=catalogar().find(x=>x.titulo==="Dashboard — Perdas na colheita");
          if(!item) throw new Error("Dashboard indisponível após a consulta.");
          window.parent.postMessage({tipo:"visual-picker:qualidade-atualizada",pedido,
            imagem:capturarVisualApresentacao(item.el)},window.location.origin);
        } catch(e) {
          window.parent.postMessage({tipo:"visual-picker:qualidade-erro",pedido,
            erro:e instanceof Error?e.message:"Falha ao atualizar o Dashboard."},window.location.origin);
        }
        return;
      }
      if(ev.data?.tipo!=="visual-picker:capturar") return;
      const item=catalogar().find(x=>x.id===ev.data.id);
      try {
        if(!item) throw new Error("O visual mudou. Selecione-o novamente.");
        const imagem=capturarVisualApresentacao(item.el);
        const declarados=item.el.closest<HTMLElement>("[data-presentation-filters]")?.dataset.presentationFilters;
        const controles=controlesAtuais();
        let filtros=controles.map(c=>c.texto);
        if(declarados) {try {const parsed=JSON.parse(declarados);if(Array.isArray(parsed)) filtros=parsed.map(String);} catch {/* mantém filtros da tela */}}
        window.parent.postMessage({tipo:"visual-picker:imagem",pedido:ev.data.pedido,titulo:item.titulo,
          imagem,layoutAmplo:!!item.el.dataset.consumoExportacao,filtros,filtrosDeclarados:!!declarados,controles:controles.map(c=>c.controle),caminho:window.location.pathname},window.location.origin);
      } catch(e) {
        window.parent.postMessage({tipo:"visual-picker:erro",pedido:ev.data.pedido,
          erro:e instanceof Error?e.message:"Falha ao capturar visual."},window.location.origin);
      }
    };
    publicar();
    const timer=window.setInterval(publicar,1000);
    window.addEventListener("message",receber);
    return ()=>{clearInterval(timer);window.removeEventListener("message",receber);document.body.classList.remove("visual-picker-mode");};
  },[]);
  return visualPickerAtivo ? <div data-picker-ui className="visual-picker-hint">
    Ajuste os filtros e consulte o relatório. Os visuais disponíveis aparecem no catálogo da apresentação.
  </div> : null;
}
