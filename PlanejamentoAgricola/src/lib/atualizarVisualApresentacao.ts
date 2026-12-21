import {novoId,type VisualSlide} from "./apresentacaoPersonalizada";

/** Recupera capturas antigas feitas após navegar entre as subabas de colheita. */
export function prepararVisualConsumo(v:VisualSlide):VisualSlide {
  if(!/^(COLHEDEIRA DE CANA|TRATORES DE TRANSBORDOS|CAMINHÕES CANAVIEIROS)$/i.test(v.titulo)) return v;
  const base=v.caminho.match(/^(.*\/colheita-producao)(?:\/.*)?$/i)?.[1];
  if(!base) return v;
  const controles=v.controles??[];
  const inicio=controles.find(c=>c.tipo==="date" && /in[ií]cio da semana/i.test(c.nome));
  const fim=controles.find(c=>c.tipo==="date" && /fim da semana/i.test(c.nome));
  let contexto=v.contexto;
  if(!contexto && (!v.layoutAmplo || (inicio?.valor && fim?.valor))) {
    contexto=JSON.stringify({titulo:v.titulo,selecionados:[],
      semana:v.layoutAmplo?{inicio:inicio!.valor,fim:fim!.valor}:undefined});
  }
  const filtros=controles.filter(c=>!(/in[ií]cio da semana|fim da semana/i.test(c.nome)))
    .map((c,indice)=>({...c,indice}));
  return {...v,caminho:base+"/consumo-de-combustivel",controles:filtros,contexto};
}

/** Consulta novamente a origem em uma janela isolada, usando os filtros da captura. */
export function atualizarVisualSalvo(v:VisualSlide):Promise<VisualSlide> {
  v=prepararVisualConsumo(v);
  let manutencao=false;
  try {
    const tipo=JSON.parse(v.contexto??"{}").tipo;manutencao=tipo==="manutencao" || tipo==="custo-semanal";
    if(tipo==="custo-semanal") v={...v,titulo:"Relatório de Custo — Semana e Acumulado"};
  } catch {/* contexto antigo */}
  if(!v.controles?.length && !manutencao) return Promise.reject(new Error("Este visual não tem filtros salvos. Adicione-o novamente uma vez."));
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
