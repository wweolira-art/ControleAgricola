import type {GestaoManutencaoData} from "../api";

type SerieDisponibilidade=Pick<GestaoManutencaoData,"kpis"|"meses"|"semanas"|"meta">;
export type DadosVisualDisponibilidade={
  inicio:string;fim:string;inicioSafra:string;
  safra:SerieDisponibilidade;semana:SerieDisponibilidade;
};

const pct=(n:number|null|undefined)=>n==null || !Number.isFinite(n)?"—":n.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+"%";
const dia=(s:string)=>s.slice(8,10)+"/"+s.slice(5,7);
const valido=(n:number|null|undefined):n is number=>n!=null && Number.isFinite(n);

/** Desenho compartilhado pela tela, apresentação e exportação. */
export function renderizarDisponibilidadeManutencao(d:DadosVisualDisponibilidade):HTMLCanvasElement {
  const canvas=document.createElement("canvas");
  canvas.width=2400;canvas.height=1230;
  const c=canvas.getContext("2d");
  if(!c) throw new Error("Canvas indisponível.");
  c.scale(1.5,1.5);
  const azul="#0c3b64", forte="#075386", vermelho="#bc1717", borda="#b8c9d7";
  const texto=(s:string,x:number,y:number,t:number,cor=azul,peso=600,align:CanvasTextAlign="left",max?:number)=>{
    c.font=`${peso} ${t}px Arial, sans-serif`;c.fillStyle=cor;c.textAlign=align;c.textBaseline="middle";
    if(max) c.fillText(s,x,y,max);else c.fillText(s,x,y);
  };
  const caixa=(x:number,y:number,w:number,h:number,fundo="#fff",b=borda,r=9)=>{
    c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fundo;c.fill();c.strokeStyle=b;c.lineWidth=1.3;c.stroke();
  };
  const linha=(x:number,y:number,xx:number,yy:number,cor=borda)=>{
    c.beginPath();c.moveTo(x,y);c.lineTo(xx,yy);c.strokeStyle=cor;c.lineWidth=1.3;c.stroke();
  };
  c.fillStyle="#fff";c.fillRect(0,0,1600,820);
  const ano=Number(d.inicioSafra.slice(0,4));
  // O título principal é fornecido pelo slide.
  texto(`Safra ${ano}/${ano+1}  |  Semana: ${dia(d.inicio)} a ${dia(d.fim)}/${d.fim.slice(0,4)}`,20,25,23,"#465666",600);
  linha(16,48,1584,48,forte);
  const meta=d.safra.meta.disponibilidade;
  const disp=d.safra.kpis.disponibilidade, semanal=d.semana.kpis.disponibilidade;
  const bloco=(x:number,titulo:string,dispon:number|null|undefined,indisp:number|null|undefined)=>{
    caixa(x,67,772,177);
    caixa(x+205,60,362,37,azul,azul,7);texto(titulo,x+386,79,25,"#fff",700,"center");
    [dispon,indisp].forEach((v,i)=>{
      const xx=x+16+i*376, cor=i?vermelho:azul;
      caixa(xx,108,360,117);
      // Símbolos simples de disponibilidade e manutenção.
      texto(i?"⚒":"⚙",xx+48,168,53, i?"#c33c23":forte,700,"center");
      linha(xx+84,121,xx+84,211);
      texto(i?"Indisponibilidade":"Disponibilidade",xx+103,137,20,"#1c2936",700,"left",245);
      texto(pct(v),xx+103,180,42,cor,700,"left",245);
    });
  };
  bloco(16,"Acumulado da Safra",disp,d.safra.kpis.indisponibilidade);
  bloco(812,"Resultado Semanal",semanal,d.semana.kpis.indisponibilidade);
  const grafico=(x:number,y:number,w:number,h:number,titulo:string,serie:GestaoManutencaoData["meses"],semanal:boolean)=>{
    caixa(x,y,w,h);texto(titulo,x+16,y+24,24,azul,700,"left",w-32);
    const left=x+49,top=y+57,gw=w-66,gh=h-(semanal?111:95),bottom=top+gh;
    for(let i=0;i<=5;i++){
      const yy=bottom-gh*i/5;
      linha(left,yy,left+gw,yy,"#e0e6eb");texto(`${i*20}%`,left-6,yy,14,"#465666",500,"right");
    }
    const my=bottom-gh*Math.max(0,Math.min(100,meta))/100;
    c.save();c.setLineDash([7,5]);linha(left,my,left+gw,my,vermelho);c.restore();
    texto(`Meta: ${meta.toLocaleString("pt-BR")}%`,left+gw-2,my-12,15,vermelho,700,"right");
    if(!serie.length) {texto("Sem dados no período",left+gw/2,top+gh/2,18,"#667788",500,"center");return;}
    const passo=gw/serie.length;
    serie.forEach((p,i)=>{
      const v=p.disponibilidade,cx=left+passo*(i+.5),bw=Math.max(2,Math.min(passo*.75,100));
      if(valido(v)) {
        const bh=gh*Math.max(0,Math.min(100,v))/100;
        c.fillStyle=i===serie.length-1?"#008de0":forte;
        c.fillRect(cx-bw/2,bottom-bh,bw,bh);
        if(passo>=28) texto(pct(v),cx,bottom-bh-11,Math.min(16,passo*.27),"#172635",700,"center",passo-2);
      }
      if(semanal) {
        const inicio=p.key<d.inicioSafra?d.inicioSafra:p.key, fim=new Date(p.key+"T12:00:00Z");fim.setUTCDate(fim.getUTCDate()+6);
        const fimCalculado=fim.toISOString().slice(0,10),fimIso=fimCalculado>d.fim?d.fim:fimCalculado;
        texto(dia(inicio),cx,bottom+15,Math.min(13,passo*.29),"#354657",600,"center");
        texto(dia(fimIso),cx,bottom+30,Math.min(13,passo*.29),"#354657",600,"center");
      } else texto(p.label.toUpperCase(),cx,bottom+19,17,"#354657",700,"center",passo-2);
    });
  };
  grafico(16,265,650,327,"Evolução Mensal – Disponibilidade",d.safra.meses,false);
  grafico(680,265,904,327,"Evolução Semanal – Disponibilidade",d.safra.semanas,true);
  caixa(16,612,1568,188);
  const dif=(a:number|null|undefined,b:number|null|undefined)=>valido(a)&&valido(b)?a-b:null;
  const pontos=(n:number|null)=>n==null?"—":(n>0?"+":"")+n.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+" p.p.";
  const meses=d.safra.meses.filter(m=>valido(m.disponibilidade));
  const setembro=meses.find(m=>m.key===d.inicioSafra.slice(0,7));
  const valores=[
    ["Semana x Acumulado",dif(semanal,disp)],
    ["Distância da Meta Semanal",dif(semanal,meta)],
    ["Evolução desde Setembro",setembro?dif(meses.at(-1)?.disponibilidade,setembro.disponibilidade):null],
  ] as const;
  valores.forEach(([label,v],i)=>{
    const x=32+i*517;
    if(i) linha(x-10,635,x-10,775);
    texto(label,x+249,660,22,azul,700,"center",490);
    caixa(x+54,692,392,59,v!=null&&v<0?"#fbdada":"#d9f3e2",v!=null&&v<0?"#fbdada":"#d9f3e2");
    texto(pontos(v),x+250,722,34,v!=null&&v<0?vermelho:"#146332",700,"center");
  });
  return canvas;
}
