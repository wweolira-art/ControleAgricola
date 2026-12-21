export type DadosEconomiaPneus = {
  totais:{compra:number|null;reforma:number;economia:number|null};
  meses:{month:string;purchase:number|null;repair:number;saving:number|null}[];
};

export function renderizarEconomiaPneus(d:DadosEconomiaPneus) {
  const canvas=document.createElement("canvas");canvas.width=1600;canvas.height=780;
  const ctx=canvas.getContext("2d");if(!ctx) throw new Error("Não foi possível preparar o visual de economia.");
  const azul="#0c4f87",ouro="#c6ac00",verde="#277622",tinta="#12355c";
  const moeda=(n:number|null)=>n==null?"—":n.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const ret=(x:number,y:number,w:number,h:number,c:string)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
  const texto=(s:string,x:number,y:number,w:number,t:number,c=tinta,centro=false,peso=600)=>{
    ctx.fillStyle=c;ctx.font=`${peso} ${t}px Arial, sans-serif`;ctx.textAlign=centro?"center":"left";
    ctx.textBaseline="middle";ctx.fillText(s,centro?x+w/2:x,y,Math.max(1,w));
  };
  ret(0,0,1600,780,"#fff");
  const kpis=[{label:"Custo compra (reposição)",valor:d.totais.compra},{label:"Valor reforma",valor:d.totais.reforma},{label:"Economia",valor:d.totais.economia}];
  kpis.forEach((k,i)=>{
    const x=16+i*526;ret(x,12,510,114,"#d6e2ed");ret(x+1,13,508,112,"#f4f7fb");
    texto(k.label,x+10,42,490,20,tinta,true);texto(moeda(k.valor),x+10,86,490,30,i===2?verde:tinta,true,700);
  });
  [["Custo compra (pneu novo)",azul],["Valor da reforma",ouro],["Economia",verde]].forEach(([label,c],i)=>{
    const x=28+i*370;ret(x,154,18,18,c!);texto(label!,x+26,163,330,17);
  });
  const valores=d.meses.flatMap(m=>[m.purchase??0,m.repair,m.saving??0]);
  const max=Math.max(1,...valores),min=Math.min(0,...valores),top=210,base=694,altura=base-top;
  const y=(v:number)=>base-(v-min)/(max-min)*altura;
  for(let i=0;i<=5;i++) {
    const v=min+(max-min)*i/5,py=y(v);ret(110,py,1460,1,"#dbe5ef");
    texto(v.toLocaleString("pt-BR",{notation:"compact",maximumFractionDigits:1}),8,py,94,14,"#476072");
  }
  const passo=1460/Math.max(1,d.meses.length),bw=Math.min(52,passo*.25);
  d.meses.forEach((m,i)=>{
    const cx=110+passo*(i+.5);
    ([{v:m.purchase,c:azul,dx:-bw*1.3},{v:m.repair,c:ouro,dx:bw*.3}] as const).forEach(({v,c,dx})=>{
      if(v==null) return;
      const py=y(v),zero=y(0);ret(cx+dx,Math.min(py,zero),bw,Math.max(1,Math.abs(zero-py)),c);
      texto(moeda(v),cx+dx-bw*.65,py-13,bw*2.3,Math.min(15,passo*.15),c,true);
    });
    if(m.saving!=null) {
      const py=y(m.saving);ctx.fillStyle=verde;ctx.beginPath();ctx.arc(cx,py,4,0,Math.PI*2);ctx.fill();
      texto(moeda(m.saving),cx-passo/2,py+16,passo,Math.min(14,passo*.14),verde,true);
    }
    texto(m.month,cx-passo/2,729,passo,16,tinta,true);
  });
  if(!d.meses.length) texto("Sem dados no período.",100,440,1400,24,tinta,true);
  return canvas;
}
