import {novoId,type SlidePersonalizado,type VisualSlide} from "./apresentacaoPersonalizada";

function atualizarVisual(v:VisualSlide):Promise<VisualSlide> {
  if(!v.controles?.some(c=>c.tipo==="date")) {
    return Promise.reject(new Error("O Dashboard salvo não contém o período. Use Atualizar visual para consultá-lo novamente."));
  }
  const url=new URL(v.caminho,window.location.origin);
  if(url.origin!==window.location.origin) return Promise.reject(new Error("Origem do Dashboard inválida."));
  url.searchParams.set("visual-picker","1");
  return new Promise((resolve,reject)=>{
    const frame=document.createElement("iframe"),pedido=novoId();
    frame.title="Atualização do Dashboard";
    Object.assign(frame.style,{position:"fixed",left:"-20000px",top:"0",width:"1440px",height:"900px",pointerEvents:"none"});
    let enviado=false;
    const limpar=()=>{clearTimeout(timer);window.removeEventListener("message",receber);frame.remove();};
    const receber=(e:MessageEvent)=>{
      if(e.origin!==window.location.origin || e.source!==frame.contentWindow) return;
      const d=e.data;
      if(d?.tipo==="visual-picker:catalogo" && !enviado && Array.isArray(d.itens) &&
        d.itens.some((i:{titulo:string})=>i.titulo===v.titulo)) {
        enviado=true;frame.contentWindow?.postMessage({tipo:"visual-picker:atualizar-qualidade",pedido,controles:v.controles},window.location.origin);
      }
      if(d?.pedido!==pedido) return;
      if(d.tipo==="visual-picker:qualidade-atualizada" && typeof d.imagem==="string" && d.imagem.startsWith("data:image/png")) {
        limpar();resolve({...v,imagem:d.imagem,versaoCaptura:2});
      } else if(d.tipo==="visual-picker:qualidade-erro") {
        limpar();reject(new Error(d.erro||"Falha ao atualizar o Dashboard."));
      }
    };
    const timer=window.setTimeout(()=>{limpar();reject(new Error("A atualização do Dashboard excedeu o tempo de espera."));},125000);
    window.addEventListener("message",receber);frame.src=url.toString();document.body.appendChild(frame);
  });
}

export async function atualizarDashboardsExportacao(slides:SlidePersonalizado[]) {
  const resultado:SlidePersonalizado[]=[];
  for(const slide of slides) {
    const visuais:VisualSlide[]=[];
    for(const v of slide.visuais) {
      visuais.push(v.titulo==="Dashboard — Perdas na colheita" && (v.versaoCaptura??0)<2
        ?await atualizarVisual(v):v);
    }
    resultado.push({...slide,visuais});
  }
  return resultado;
}
