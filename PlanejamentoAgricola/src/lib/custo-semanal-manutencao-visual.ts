import type {GestaoManutencaoData} from "../api";
export type DadosCustoSemanal={inicio:string;fim:string;mesInicio:string;semana:GestaoManutencaoData["custo"];mes:GestaoManutencaoData["custo"]};
export function renderizarCustoSemanal(d:DadosCustoSemanal) {
  const canvas=document.createElement("canvas");canvas.width=1600;canvas.height=820;
  const c=canvas.getContext("2d");if(!c) throw new Error("Não foi possível preparar o comparativo.");
  const navy="#0c2a4d",blue="#074888",light="#4fb4fa",bg="#e2effb";
  const ret=(x:number,y:number,w:number,h:number,color:string)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  const txt=(v:string,x:number,y:number,w:number,size:number,color=navy,center=false,bold=true)=>{
    c.fillStyle=color;c.font=`${bold?700:400} ${size}px Arial`;c.textBaseline="middle";c.textAlign=center?"center":"left";
    c.fillText(v,center?x+w/2:x,y,Math.max(1,w));
  };
  const money=(v:number)=>v.toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
  const pct=(v:number)=>v.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+"%";
  ret(0,0,1600,820,"#fff");
  const mesNome=new Date(d.fim+"T12:00:00Z").toLocaleDateString("pt-BR",{month:"long",timeZone:"UTC"});
  const painel=(x:number,titulo:string,custo:GestaoManutencaoData["custo"])=>{
    const w=782;ret(x,6,w,806,"#a9bfd2");ret(x+1,7,w-2,804,"#fff");ret(x+1,7,w-2,60,blue);
    txt(titulo,x+14,37,w-28,26,"#fff",true);
    ret(x+18,80,w-36,110,bg);txt("Custo Total",x+22,103,w-44,20,navy,true);
    txt(custo.total ? money(custo.total):"R$ —",x+22,150,w-44,39,navy,true);
    const tipos=[{nome:"Corretiva",valor:custo.porTipo.corretiva,cor:blue},{nome:"Preventiva",valor:custo.porTipo.preventiva,cor:light}];
    tipos.forEach((t,i)=>{
      const tx=x+18+i*374;ret(tx,202,360,76,"#c7d7e6");ret(tx+1,203,358,74,"#fff");ret(tx+8,212,5,55,t.cor);
      txt(t.nome,tx+22,220,320,17);txt(custo.total?money(t.valor):"R$ —",tx+22,251,210,22);
      if(custo.total) txt(pct(t.valor/custo.total*100),tx+231,251,120,15,blue,true);
    });
    const cx=x+210,cy=404,r=108,ri=67;
    const partes=[...tipos.map(t=>({valor:Math.max(0,t.valor),cor:t.cor})),
      {valor:Math.max(0,custo.total-tipos.reduce((s,t)=>s+t.valor,0)),cor:"#aab8c7"}];
    const soma=partes.reduce((s,p)=>s+p.valor,0);let a=-Math.PI/2;
    for(const p of soma?partes:[{valor:1,cor:"#dce4ed"}]) {
      const fim=a+(p.valor/(soma||1))*Math.PI*2;c.beginPath();c.arc(cx,cy,r,a,fim);c.arc(cx,cy,ri,fim,a,true);c.closePath();c.fillStyle=p.cor;c.fill();a=fim;
    }
    txt(custo.total?money(custo.total):"—%",cx-ri+4,cy,2*ri-8,17,navy,true);
    tipos.forEach((t,i)=>{
      ret(x+370,354+i*60,23,23,t.cor);
      txt(`${t.nome}: ${custo.total?money(t.valor)+" ("+pct(t.valor/custo.total*100)+")":"—"}`,x+404,366+i*60,360,19);
    });
    ret(x+18,532,w-36,2,"#c6d7e6");ret(x+18,548,w-36,42,bg);
    txt("Top 5 Componentes",x+20,569,w-40,22,navy,true);
    const top=[...custo.porComponente].sort((a,b)=>b.valor-a.valor).slice(0,5),max=Math.max(1,...top.map(t=>t.valor));
    for(let i=0;i<5;i++) {
      const t=top[i],y=610+i*39;
      txt(t?.label||`Componente ${i+1}`,x+22,y+10,170,16);
      ret(x+197,y,350,19,"#e2e8ef");if(t) ret(x+197,y,350*t.valor/max,19,[blue,"#0877c8","#1599e8",light,"#89d3ff"][i]!);
      txt(t?money(t.valor):"R$ —",x+556,y+10,205,17,navy,false);
    }
  };
  painel(4,"Resultado da Semana",d.semana);
  painel(814,`Acumulado do Mês (${mesNome})`,d.mes);
  return canvas;
}
