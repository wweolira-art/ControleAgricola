import {novoId,type VisualSlide} from "./apresentacaoPersonalizada";

/** Consulta novamente a origem em uma janela isolada, usando os filtros da captura. */
export function atualizarVisualSalvo(v:VisualSlide):Promise<VisualSlide> {
  if(!v.controles?.length) return Promise.reject(new Error("Este visual não tem filtros salvos. Adicione-o novamente uma vez."));
  if(v.layoutAmplo && !v.contexto) return Promise.reject(new Error("Esta comparação foi salva sem os períodos de origem. Adicione-a novamente uma vez."));
  const url=new URL(v.caminho,window.location.origin);
  if(url.origin!==window.location.origin) return Promise.reject(new Error("Origem do visual inválida."));
  url.searchParams.set("visual-picker","1");
  return new Promise((resolve,reject)=>{
    const frame=document.createElement("iframe"),pedido=novoId();
    frame.title="Atualização do visual";
    Object.assign(frame.style,{position:"fixed",left:"-20000px",top:"0",width:"1440px",height:"900px",pointerEvents:"none"});
    let enviado=false;
    const limpar=()=>{clearTimeout(timer);window.removeEventListener("message",receber);frame.remove();};
    const receber=(e:MessageEvent)=>{
      if(e.origin!==location.origin || e.source!==frame.contentWindow) return;
      const d=e.data;
      if(d?.tipo==="visual-picker:catalogo" && !enviado && Array.isArray(d.itens)) {
        enviado=true;
        frame.contentWindow?.postMessage({tipo:"visual-picker:atualizar",pedido,titulo:v.titulo,
          controles:v.controles,contexto:v.contexto},location.origin);
      }
      if(d?.pedido!==pedido) return;
      if(d.tipo==="visual-picker:atualizado" && typeof d.imagem==="string" && d.imagem.startsWith("data:image/png")) {
        limpar();resolve({...v,imagem:d.imagem,contexto:d.contexto??v.contexto,versaoCaptura:3});
      } else if(d.tipo==="visual-picker:atualizacao-erro") {
        limpar();reject(new Error(d.erro||"Falha ao atualizar visual."));
      }
    };
    const timer=window.setTimeout(()=>{limpar();reject(new Error("A origem não respondeu à atualização. O visual salvo foi preservado."));},130000);
    window.addEventListener("message",receber);frame.src=url.toString();document.body.appendChild(frame);
  });
}
