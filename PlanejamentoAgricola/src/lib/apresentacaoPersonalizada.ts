import {createImageOnlyPptx,downloadPptx} from "./pptx-lite";

export type ControleVisual={tipo:"date"|"select";nome:string;valor:string;indice:number};
export type VisualSlide={id:string;titulo:string;imagem:string;filtros:string[];caminho:string;fonteId:string;controles?:ControleVisual[];versaoCaptura?:number;layoutAmplo?:boolean;contexto?:string};
export type TextoCapa={id:string;texto:string;x:number;y:number;tamanho:number;cor:string};
export type ImagemSlide={id:string;src:string;x:number;y:number;largura:number};
export type SecaoSubcapa={titulo:string;itens:string[]};
export type ConteudoAbertura={imagem?:string;subtitulo:string;descricao:string;campos:Array<{rotulo:string;valor:string}>;mostrarTexto?:boolean;textos?:TextoCapa[];secoes?:SecaoSubcapa[]};
export function secoesSubcapa(a:ConteudoAbertura):SecaoSubcapa[] {
  if(a.secoes) return a.secoes;
  const itens=[a.descricao,...a.campos.map(c=>[c.rotulo,c.valor].filter(Boolean).join(": "))].filter(Boolean);
  return [{titulo:a.subtitulo||"Informações",itens:itens.length?itens:[""]}];
}
export type SlidePersonalizado={id:string;titulo:string;visuais:VisualSlide[];tipo?:"capa"|"subcapa";abertura?:ConteudoAbertura;imagens?:ImagemSlide[]};
export type ApresentacaoSalva={slides:SlidePersonalizado[];id?:string;nome?:string};
export type ApresentacaoBiblioteca=ApresentacaoSalva & {id:string;nome:string;atualizadoEm:string};
export type BibliotecaApresentacoes=ApresentacaoBiblioteca[];
export const novoId=()=>globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);

function abrirBanco():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open("agro-apresentacoes",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("rascunhos");
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
export async function lerApresentacao(chave:string):Promise<ApresentacaoSalva|null> {
  const db=await abrirBanco();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("rascunhos","readonly");
    const req=tx.objectStore("rascunhos").get(chave);
    req.onsuccess=()=>resolve(req.result??null);
    req.onerror=()=>reject(req.error);
    tx.oncomplete=()=>db.close();
    tx.onabort=()=>{db.close();reject(tx.error);};
  });
}
export async function salvarApresentacao(chave:string,valor:ApresentacaoSalva) {
  const db=await abrirBanco();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction("rascunhos","readwrite");
    tx.objectStore("rascunhos").put(valor,chave);
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onerror=()=>{db.close();reject(tx.error);};
    tx.onabort=()=>{db.close();reject(tx.error);};
  });
}
export async function lerBibliotecaApresentacoes(chave:string):Promise<BibliotecaApresentacoes> {
  const db=await abrirBanco();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("rascunhos","readonly");
    const req=tx.objectStore("rascunhos").get(chave+":biblioteca");
    req.onsuccess=()=>resolve(Array.isArray(req.result)?req.result:[]);
    req.onerror=()=>reject(req.error);
    tx.oncomplete=()=>db.close();
    tx.onabort=()=>{db.close();reject(tx.error);};
  });
}
export async function salvarBibliotecaApresentacoes(chave:string,biblioteca:BibliotecaApresentacoes) {
  const db=await abrirBanco();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction("rascunhos","readwrite");
    tx.objectStore("rascunhos").put(biblioteca,chave+":biblioteca");
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onerror=()=>{db.close();reject(tx.error);};
    tx.onabort=()=>{db.close();reject(tx.error);};
  });
}
function imagem(src:string):Promise<HTMLImageElement> {
  return new Promise((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>resolve(img);
    img.onerror=()=>reject(new Error("Não foi possível abrir uma imagem do slide."));
    img.src=src;
  });
}
export async function prepararImagemCapa(file:File):Promise<string> {
  if(!["image/png","image/jpeg","image/webp"].includes(file.type)) throw new Error("Escolha uma imagem PNG, JPG ou WebP.");
  const url=URL.createObjectURL(file);
  try {
    const img=await imagem(url);
    const canvas=document.createElement("canvas");
    const escala=Math.min(1,1920/img.width,1080/img.height);
    canvas.width=Math.max(1,Math.round(img.width*escala));canvas.height=Math.max(1,Math.round(img.height*escala));
    const ctx=canvas.getContext("2d");
    if(!ctx) throw new Error("Não foi possível preparar a imagem.");
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL("image/png");
  } finally {URL.revokeObjectURL(url);}
}
function textoQuebrado(ctx:CanvasRenderingContext2D,texto:string,x:number,y:number,largura:number,linha:number,maxLinhas:number) {
  const palavras=texto.split(/\s+/);let atual="",n=0;
  for(const palavra of palavras) {
    const teste=atual?atual+" "+palavra:palavra;
    if(atual && ctx.measureText(teste).width>largura) {
      ctx.fillText(atual,x,y+n*linha,largura);n++;atual=palavra;
      if(n>=maxLinhas) return n;
    } else atual=teste;
  }
  if(atual && n<maxLinhas) {ctx.fillText(atual,x,y+n*linha,largura);n++;}
  return n;
}
async function renderizarAbertura(ctx:CanvasRenderingContext2D,slide:SlidePersonalizado) {
  const a=slide.abertura;
  ctx.textBaseline="top";
  ctx.fillStyle="#12385a";ctx.fillRect(0,0,1600,900);
  if(slide.tipo==="capa") {
    if(a?.imagem) {
      const img=await imagem(a.imagem),escala=Math.min(1600/img.width,900/img.height);
      ctx.drawImage(img,(1600-img.width*escala)/2,(900-img.height*escala)/2,img.width*escala,img.height*escala);
    }
    if(a?.mostrarTexto!==false) {
      const grad=ctx.createLinearGradient(0,350,0,900);
      grad.addColorStop(0,"rgba(10,30,48,0)");grad.addColorStop(1,"rgba(10,30,48,.94)");
      ctx.fillStyle=grad;ctx.fillRect(0,350,1600,550);
      ctx.fillStyle="#fff";ctx.font="bold 68px Arial";textoQuebrado(ctx,slide.titulo,80,560,1440,76,2);
      ctx.font="32px Arial";textoQuebrado(ctx,a?.subtitulo??"",80,738,1440,40,2);
    }
    for(const t of a?.textos??[]) {
      const x=t.x*16,y=t.y*9,largura=Math.max(20,1600-x-16);
      ctx.fillStyle=t.cor;ctx.font="bold "+t.tamanho+"px Arial";
      let linha=y;
      for(const paragrafo of t.texto.split("\n")) {
        const n=textoQuebrado(ctx,paragrafo,x,linha,largura,t.tamanho*1.2,Math.max(1,Math.floor((900-linha)/(t.tamanho*1.2))));
        linha+=Math.max(1,n)*t.tamanho*1.2;
      }
    }
    return;
  }
  if(slide.tipo==="subcapa") {
    ctx.fillStyle="#fafafa";ctx.fillRect(0,0,1600,900);
    ctx.fillStyle="#173d60";ctx.fillRect(0,0,1600,110);
    ctx.fillStyle="#fff";ctx.font="58px Arial";ctx.fillText(slide.titulo,52,20,1490);
    const secoes=secoesSubcapa(a??{subtitulo:"",descricao:"",campos:[]}).filter(s=>s.titulo.trim()||s.itens.some(i=>i.trim()));
    const quebrar=(texto:string,largura:number)=>{
      const linhas:string[]=[];let atual="";
      for(const palavra of texto.trim().split(/\s+/)) {
        const teste=atual?atual+" "+palavra:palavra;
        if(atual && ctx.measureText(teste).width>largura) {linhas.push(atual);atual=palavra;} else atual=teste;
      }
      if(atual) linhas.push(atual);
      return linhas;
    };
    let tamanho=27;
    const medir=()=>{
      const blocos:Array<{texto:string;negrito:boolean;recuo:number;espaco:number}>=[];
      for(const secao of secoes) {
        if(secao.titulo.trim()) {
          ctx.font="bold "+tamanho+"px Arial";
          for(const linha of quebrar(secao.titulo,1390)) blocos.push({texto:linha,negrito:true,recuo:0,espaco:0});
        }
        ctx.font=tamanho+"px Arial";
        for(const item of secao.itens.filter(i=>i.trim())) {
          const linhas=quebrar("•  "+item,1350);
          linhas.forEach((linha,i)=>blocos.push({texto:linha,negrito:false,recuo:i?38:18,espaco:0}));
        }
        blocos.push({texto:"",negrito:false,recuo:0,espaco:0.35});
      }
      return blocos;
    };
    let blocos=medir();
    while(tamanho>12 && blocos.reduce((n,b)=>n+(b.espaco||1)*tamanho*1.22,0)>740) {tamanho--;blocos=medir();}
    let y=145;
    ctx.fillStyle="#111";
    for(const b of blocos) {
      ctx.font=(b.negrito?"bold ":"")+tamanho+"px Arial";
      if(b.texto) ctx.fillText(b.texto,120+b.recuo,y,1390-b.recuo);
      y+=(b.espaco||1)*tamanho*1.22;
    }
    return;
  }
}
export const slideValido=(s:SlidePersonalizado)=>{
  if(s.imagens?.length) return true;
  if(s.tipo==="capa") {
    const a=s.abertura;
    return !!(a?.imagem || a?.textos?.some(t=>t.texto.trim()) ||
      (a?.mostrarTexto!==false && (s.titulo.trim() || a?.subtitulo.trim())));
  }
  if(s.tipo==="subcapa") return !!s.titulo.trim();
  return s.visuais.length>0;
};
export async function renderizarSlide(slide:SlidePersonalizado):Promise<HTMLCanvasElement> {
  const canvas=document.createElement("canvas");
  canvas.width=1600;canvas.height=900;
  const ctx=canvas.getContext("2d");
  if(!ctx) throw new Error("Canvas indisponível.");
  const desenharImagens=async()=>{
    for(const item of slide.imagens??[]) {
      const img=await imagem(item.src),x=item.x*16,y=item.y*9;
      const escala=Math.min(Math.max(1,item.largura*16)/img.width,(1600-x)/img.width,(900-y)/img.height);
      if(escala>0) ctx.drawImage(img,x,y,img.width*escala,img.height*escala);
    }
  };
  if(slide.tipo) {await renderizarAbertura(ctx,slide);await desenharImagens();return canvas;}
  ctx.fillStyle="#fff";ctx.fillRect(0,0,1600,900);
  ctx.fillStyle="#12385a";ctx.fillRect(0,0,1600,82);
  ctx.fillStyle="#fff";ctx.font="bold 34px Arial";ctx.textBaseline="middle";
  ctx.fillText(slide.titulo.trim()||"Apresentação",32,42,1500);
  const total=slide.visuais.length, colunas=total<=1?1:total<=4?2:Math.ceil(Math.sqrt(total));
  const linhas=Math.max(1,Math.ceil(total/colunas)), gap=20, margem=26;
  const largura=(1600-2*margem-gap*(colunas-1))/colunas;
  const inicioY=100;
  const altura=(880-inicioY-gap*(linhas-1))/linhas;
  const imagens=await Promise.all(slide.visuais.map(v=>imagem(v.imagem)));
  slide.visuais.forEach((v,i)=>{
    const x=margem+(i%colunas)*(largura+gap), y=inicioY+Math.floor(i/colunas)*(altura+gap);
    ctx.strokeStyle="#d1dde5";ctx.strokeRect(x,y,largura,altura);
    const img=imagens[i]!, rodape=v.layoutAmplo ? 0 : Math.min(44,altura*0.15), h=altura-rodape-12;
    const escala=Math.min((largura-16)/img.width,h/img.height);
    const w=img.width*escala, ih=img.height*escala;
    ctx.drawImage(img,x+(largura-w)/2,y+6+(h-ih)/2,w,ih);
    ctx.fillStyle="#476072";ctx.font=`${Math.min(19,Math.max(10,largura/48))}px Arial`;
    if(!v.layoutAmplo) ctx.fillText(v.filtros.join(" · "),x+8,y+altura-rodape/2,largura-16);
  });
  await desenharImagens();
  return canvas;
}
export async function exportarApresentacao(slides:SlidePersonalizado[]) {
  if(!slides.length || slides.some(s=>!slideValido(s))) throw new Error("Preencha a capa, a subcapa ou os visuais dos slides.");
  const imagens=[];
  for(const slide of slides) {
    const canvas=await renderizarSlide(slide);
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Falha ao gerar PNG.")),"image/png"));
    imagens.push({title:slide.titulo,png:new Uint8Array(await blob.arrayBuffer())});
  }
  downloadPptx(createImageOnlyPptx(imagens),"apresentacao-agricola.pptx");
}
