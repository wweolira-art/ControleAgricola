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
    if(el.closest("[data-presentation-pneus-scope]") && !el.hasAttribute("data-pneus-semanal") && !el.hasAttribute("data-pneus-exportacao") && !el.hasAttribute("data-pneus-economia")) return false;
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
  return [...(main?.querySelectorAll<HTMLInputElement|HTMLSelectElement>("input[type=date],select,[data-lub-equipment-control]")??[])]
    .filter(el=>(el.hasAttribute("data-lub-equipment-control") || el.getBoundingClientRect().width>0) && !el.closest("[data-picker-ui], .consumo-comparar-filtros, [data-manutencao-filtro], [data-custo-semanal-filtro]"))
    .slice(0,30).map((el,indice)=>{
      const label=el.labels?.[0]?.cloneNode(true) as HTMLElement|undefined;
      label?.querySelectorAll("input,select,button").forEach(n=>n.remove());
      const nome=label?.textContent?.replace(/\s+/g," ").trim()||el.getAttribute("aria-label")||"Filtro";
      const valor=el instanceof HTMLSelectElement ? el.selectedOptions[0]?.textContent?.trim()??el.value : el.value;
      const controle:ControleVisual={tipo:el instanceof HTMLSelectElement || el.hasAttribute("data-lub-equipment-control")?"select":"date",nome,valor:el.value,indice};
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
const pausa=(ms:number)=>new Promise<void>(resolve=>window.setTimeout(resolve,ms));
function acompanharConsultas() {
  const original=window.fetch;
  const estado={iniciadas:0,pendentes:0,falhas:0};
  window.fetch=async (...args:Parameters<typeof fetch>)=>{
    estado.iniciadas++;estado.pendentes++;
    try {
      const resposta=await original.apply(window,args);
      if(!resposta.ok) estado.falhas++;
      return resposta;
    } catch(e) {estado.falhas++;throw e;}
    finally {estado.pendentes--;}
  };
  return {estado,restaurar:()=>{window.fetch=original;}};
}
function botaoConsultar() {
  const botoes=[...document.querySelectorAll<HTMLButtonElement>(".main button")].filter(b=>
    b.getBoundingClientRect().width>0 && !b.disabled && /^(consultar|pesquisar|aplicar filtros)$/i.test(b.textContent?.trim()??""));
  return botoes.find(b=>b.closest(".indicadores-periodo-filter"))??(botoes.length===1?botoes[0]:undefined);
}
export function VisualPickerBridge() {
  useEffect(()=>{
    if(!visualPickerAtivo) return;
    document.body.classList.add("visual-picker-mode");
    const consultas=acompanharConsultas();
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
      if(ev.data?.tipo==="visual-picker:atualizar") {
        const {pedido,titulo,controles,contexto}=ev.data;
        try {
          let tipoContexto="";
          try {tipoContexto=contexto?JSON.parse(contexto).tipo??"":"";} catch {/* contexto antigo de consumo */}
          const especial=tipoContexto==="manutencao" || tipoContexto==="custo-semanal";
          if(!especial && (!Array.isArray(controles) || !controles.length))
            throw new Error("O visual não possui filtros salvos. Adicione-o novamente uma vez.");
          const antes={...consultas.estado};
          const atuais=controlesAtuais();
          const mudou=Array.isArray(controles) && controles.some((c:ControleVisual)=>atuais.find(a=>a.controle.indice===c.indice)?.controle.valor!==c.valor);
          if(!especial && !await restaurarControles(controles)) throw new Error("Não foi possível restaurar os filtros salvos.");
          if(tipoContexto==="custo-semanal") {
            window.dispatchEvent(new Event("agro:abrir-custo-semanal"));
            for(let i=0;i<30 && !document.querySelector("[data-custo-semanal-filtro]");i++) await pausa(200);
            if(!document.querySelector("[data-custo-semanal-filtro]")) throw new Error("Relatório de custo indisponível.");
          }
          await pausa(400);
          const aguardarDados=async ()=>{
            for(let i=0;i<240;i++) {
              if(consultas.estado.iniciadas>antes.iniciadas && !consultas.estado.pendentes) {
                await pausa(700);
                if(!consultas.estado.pendentes) {
                  if(consultas.estado.falhas>antes.falhas) throw new Error("A consulta retornou erro. O visual salvo foi preservado.");
                  return;
                }
              }
              await pausa(500);
            }
            throw new Error("A consulta não terminou. O visual salvo foi preservado.");
          };
          const botao=botaoConsultar();
          if(especial) {
            // O painel consulta semana e safra com seus próprios filtros salvos.
          } else if(botao) {
            botao.click();
            await aguardarDados();
          } else if(mudou) {
            await aguardarDados();
          } else {
            throw new Error("A origem não possui uma consulta automática compatível. O visual salvo foi preservado.");
          }
          if(contexto) {
            await new Promise<void>((resolve,reject)=>{
              const timer=window.setTimeout(()=>reject(new Error("A origem não respondeu à atualização.")),120000);
              window.dispatchEvent(new CustomEvent(tipoContexto==="manutencao"?"agro:atualizar-manutencao":tipoContexto==="custo-semanal"?"agro:atualizar-custo-semanal":"agro:atualizar-consumo",{detail:{contexto,
                concluir:()=>{clearTimeout(timer);resolve();},
                falhar:(erro:string)=>{clearTimeout(timer);reject(new Error(erro));}}}));
            });
            // Aguarda a atualização do estado e a pintura dos gráficos após a consulta.
            await pausa(700);
          }
          if(consultas.estado.iniciadas===antes.iniciadas || consultas.estado.pendentes) throw new Error("A consulta não terminou. O visual salvo foi preservado.");
          if(consultas.estado.falhas>antes.falhas) throw new Error("A consulta retornou erro. O visual salvo foi preservado.");
          const encontrados=catalogar().filter(x=>x.titulo===titulo);
          if(encontrados.length!==1) throw new Error("Não foi possível identificar o visual atualizado na origem.");
          const item=encontrados[0]!;
          window.parent.postMessage({tipo:"visual-picker:atualizado",pedido,imagem:capturarVisualApresentacao(item.el),
            contexto:item.el.dataset.presentationContexto},window.location.origin);
        } catch(e) {
          window.parent.postMessage({tipo:"visual-picker:atualizacao-erro",pedido,
            erro:e instanceof Error?e.message:"Falha ao atualizar visual."},window.location.origin);
        }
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
          imagem,contexto:item.el.dataset.presentationContexto,layoutAmplo:!!(item.el.hasAttribute("data-custo-semanal")||item.el.hasAttribute("data-pneus-semanal")||item.el.hasAttribute("data-pneus-exportacao")||item.el.hasAttribute("data-pneus-economia")||item.el.hasAttribute("data-lubrificacao-dashboard")||item.el.dataset.consumoExportacao||item.el.dataset.manutencaoExportacao),filtros,filtrosDeclarados:!!declarados,controles:controles.map(c=>c.controle),caminho:window.location.pathname},window.location.origin);
      } catch(e) {
        window.parent.postMessage({tipo:"visual-picker:erro",pedido:ev.data.pedido,
          erro:e instanceof Error?e.message:"Falha ao capturar visual."},window.location.origin);
      }
    };
    publicar();
    const timer=window.setInterval(publicar,1000);
    window.addEventListener("message",receber);
    return ()=>{clearInterval(timer);consultas.restaurar();window.removeEventListener("message",receber);document.body.classList.remove("visual-picker-mode");};
  },[]);
  return visualPickerAtivo ? <div data-picker-ui className="visual-picker-hint">
    Ajuste os filtros e consulte o relatório. Os visuais disponíveis aparecem no catálogo da apresentação.
  </div> : null;
}
