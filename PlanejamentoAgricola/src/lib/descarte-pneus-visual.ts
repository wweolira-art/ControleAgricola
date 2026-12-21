type Serie = {label:string;value:number|null;count?:number};
export type DadosDescartePneus = {
  kpis:{label:string;value:string}[];medidas:Serie[];motivos:Serie[];sulcos:Serie[];vidas:Serie[];
};

export function renderizarDescartePneus(d:DadosDescartePneus) {
  const largura=1600, altura=Math.min(4000, Math.max(780, 525+d.motivos.length*22));
  const canvas=document.createElement("canvas");canvas.width=largura;canvas.height=altura;
  const ctx=canvas.getContext("2d");if(!ctx) throw new Error("Não foi possível preparar o visual de pneus.");
  const azul="#0c2a4d", fundo="#e8eef5";
  const ret=(x:number,y:number,w:number,h:number,cor:string)=>{ctx.fillStyle=cor;ctx.fillRect(x,y,w,h);};
  const texto=(s:string,x:number,y:number,w:number,t:number,cor=azul,centro=false,peso=600)=>{
    ctx.fillStyle=cor;ctx.font=`${peso} ${t}px Arial, sans-serif`;ctx.textAlign=centro?"center":"left";
    ctx.textBaseline="middle";ctx.fillText(s,centro?x+w/2:x,y,Math.max(1,w));
  };
  const numero=(n:number|null)=>n==null?"—":n.toLocaleString("pt-BR",{maximumFractionDigits:1});
  const moeda=(n:number|null)=>n==null?"—":n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const painel=(y:number,h:number,t:string)=>{
    ret(2,y,1596,h,azul);ret(4,y+44,1592,h-46,"#fff");texto(t,12,y+22,1576,18,"#fff",true,700);
  };
  ret(0,0,largura,altura,fundo);
  painel(2,370,"DESCARTE POR MEDIDA E CUSTO ESTIMADO");
  const kw=1568/Math.max(1,d.kpis.length);
  d.kpis.forEach((k,i)=>{
    const x=16+i*kw;ret(x,48,kw-5,72,"#dce6f0");ret(x+1,49,kw-7,69,"#fff");
    texto(k.value,x+6,76,kw-17,27,azul,true,700);texto(k.label,x+6,103,kw-17,15,azul,true);
  });
  const max=Math.max(1,...d.medidas.map(v=>v.value??0));
  const passo=Math.min(190,1550/Math.max(1,d.medidas.length));
  d.medidas.forEach((v,i)=>{
    const x=25+i*passo, h=(v.value??0)/max*150, bw=passo*.53;
    ret(x+(passo-bw)/2,302-h,bw,Math.max(1,h),azul);ret(x,302,passo-5,1,"#c5d4e3");
    texto(moeda(v.value),x,290-h,passo-5,15,azul,true,700);
    texto(`${v.count??""}`,x,314,passo-5,13,azul,true);texto(v.label,x,334,passo-5,13,azul,true);
  });
  const top=388, h=altura-top-2;painel(top,h,"MOTIVOS DE DESCARTES, SULCO E VIDA");
  const linhaH=Math.min(25,(h-70)/Math.max(1,d.motivos.length));
  const maxMot=Math.max(1,...d.motivos.map(v=>v.value??0));
  d.motivos.forEach((v,i)=>{
    const y=top+58+i*linhaH;
    texto(v.label,14,y+linhaH/2,310,13,azul,false);
    const bw=(v.value??0)/maxMot*210;ret(326,y+3,bw,Math.max(2,linhaH-6),azul);
    texto(numero(v.value),331+bw,y+linhaH/2,30,13);
  });
  const sulcoX=610, sulcoW=410, maxSulco=Math.max(1,...d.sulcos.map(v=>v.value??0));
  const base=altura-45, passoS=sulcoW/Math.max(1,d.sulcos.length);
  d.sulcos.forEach((v,i)=>{
    const x=sulcoX+i*passoS, bh=(v.value??0)/maxSulco*Math.min(155,h-90);
    ret(x+passoS*.25,base-bh,passoS*.5,Math.max(1,bh),azul);
    texto(numero(v.value),x,base-bh-12,passoS,15,azul,true);texto(v.label,x,base+18,passoS,13,azul,true);
  });
  const total=d.vidas.reduce((s,v)=>s+(v.value??0),0), cores=[azul,"#3b82f6","#22c55e","#f59e0b","#8b5cf6"];
  let ang=-Math.PI/2;const cx=1190,cy=top+(h+44)/2,raio=Math.min(105,(h-60)/2);
  if(total) d.vidas.forEach((v,i)=>{
    const fim=ang+(v.value??0)/total*Math.PI*2;ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,raio,ang,fim);ctx.closePath();
    ctx.fillStyle=cores[i%cores.length]!;ctx.fill();ang=fim;
    const y=cy+(i-(d.vidas.length-1)/2)*22;ret(1310,y-5,10,10,cores[i%cores.length]!);
    texto(`${v.label} · ${numero(v.value)} (${numero((v.value??0)/total*100)}%)`,1327,y,255,14);
  });
  return canvas;
}
