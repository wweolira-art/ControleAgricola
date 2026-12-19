import {useState} from "react";
import type {DiaBalanco, TalhaoBalanco} from "../../lib/balancoTalhoes";

const n=(v:number|null)=>v==null?"—":v.toLocaleString("pt-BR",{maximumFractionDigits:2});
const dt=(v:string|null)=>v?v.split("-").reverse().join("/"):"—";
const resumo=(t:TalhaoBalanco)=>({
  Fazenda:t.fazenda,Talhão:t.talhao,"Área total (ha)":t.area,"Área irrigada acumulada (ha)":t.areaIrrigada,
  "Início do ciclo":t.inicioCiclo,"Idade final (dias)":t.idade,"Fase final":t.fase,"Kc final":t.kc,
  "Chuva observada (mm)":t.chuvaObservada,"Chuva estimada (mm)":t.chuvaEstimada,
  "Volume (m³)":t.volume,"Lâmina aplicada (mm)":t.laminaAplicada,"Lâmina equivalente (mm)":t.irrigacao,
  "ETo (mm)":t.eto,"ETc (mm)":t.etc,"Aporte (mm)":t.aporte,"Saldo (mm)":t.saldo,
  "Atendimento (%)":t.atendimento,"Cobertura chuva observada (%)":t.cobertura,Qualidade:t.qualidade.join("; ")||"Completa",
});
const diario=(t:TalhaoBalanco,d:DiaBalanco)=>({
  Fazenda:t.fazenda,Talhão:t.talhao,Data:d.dia,"Área total (ha)":t.area,"Início do ciclo":d.inicioCiclo,
  "Idade (dias)":d.idade,Fase:d.fase,Kc:d.kc,"Chuva observada (mm)":d.chuvaObservada,
  "Chuva estimada (mm)":d.chuvaEstimada,"Origem chuva":d.origemChuva,
  "Área irrigada (ha)":d.areaIrrigada,"Volume (m³)":d.volume,"Lâmina aplicada (mm)":d.laminaAplicada,
  "Lâmina equivalente (mm)":d.irrigacao,"Estado irrigação":d.estadoIrrigacao,
  "ETo (mm)":d.eto,"ETc (mm)":d.etc,"Aporte (mm)":d.aporte,"Saldo (mm)":d.saldo,
  "Saldo acumulado (mm)":d.acumulado,"Atendimento (%)":d.atendimento,Faltas:d.faltas.join("; "),
});
function LinhaTalhao({t}:{t:TalhaoBalanco}) {
  const [aberto,setAberto]=useState(false);
  return <>
    <tr><td><button type="button" aria-expanded={aberto} onClick={()=>setAberto(!aberto)}>{aberto?"▾":"▸"} {t.fazenda} / {t.talhao}</button></td>
      {[t.area,t.areaIrrigada].map((v,i)=><td key={i}>{n(v)}</td>)}
      <td>{dt(t.inicioCiclo)}</td><td>{n(t.idade)} · {t.fase??"—"} · {n(t.kc)}</td>
      {[t.chuvaObservada,t.chuvaEstimada,t.volume,t.laminaAplicada,t.irrigacao,t.eto,t.etc,t.aporte,t.saldo,t.atendimento].map((v,i)=><td key={i}>{n(v)}</td>)}
      <td>{n(t.cobertura)}% · {t.qualidade.join("; ")||"Completa"}</td></tr>
    {aberto && <tr><td colSpan={16}><div style={{overflow:"auto",maxHeight:360}}>
      <table><thead><tr>{Object.keys(diario(t,t.dias[0])).slice(2).map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{t.dias.map(d=><tr key={d.dia}>{Object.values(diario(t,d)).slice(2).map((v,i)=><td key={i}>{typeof v==="number"?n(v):v??"—"}</td>)}</tr>)}</tbody>
      </table></div></td></tr>}
  </>;
}
export function AuditoriaBalanco({talhoes}:{talhoes:TalhaoBalanco[]}) {
  const [erro,setErro]=useState("");
  async function exportar() {
    try {
      const x=await import("xlsx");
      const livro=x.utils.book_new();
      x.utils.book_append_sheet(livro,x.utils.json_to_sheet(talhoes.map(resumo)),"Talhões");
      const linhas=talhoes.flatMap(t=>t.dias.map(d=>diario(t,d)));
      // Excel limita cada planilha a 1.048.576 linhas, incluindo o cabeçalho.
      for(let i=0;i<linhas.length;i+=1000000)
        x.utils.book_append_sheet(livro,x.utils.json_to_sheet(linhas.slice(i,i+1000000)),"Diário "+(Math.floor(i/1000000)+1));
      x.writeFile(livro,"balanco-hidrico-talhoes.xlsx");
      setErro("");
    } catch {setErro("Não foi possível exportar o Excel.");}
  }
  return <section className="bio-balanco-auditoria"><h4>Auditoria por talhão</h4>
    <button type="button" onClick={exportar} disabled={!talhoes.some(t=>t.dias.length)}>Exportar Excel</button>
    {erro && <p role="alert">{erro}</p>}
    <div style={{overflow:"auto",maxHeight:480}}><table>
      <thead><tr>{["Fazenda / talhão","Área (ha)","Irrigada acumulada (ha)","Início do ciclo","Idade / fase / Kc",
        "Chuva obs. (mm)","Chuva est. (mm)","Volume (m³)","Lâm. aplicada (mm)","Lâm. equiv. (mm)",
        "ETo (mm)","ETc (mm)","Aporte (mm)","Saldo (mm)","Atend. (%)","Qualidade"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{talhoes.filter(t=>t.dias.length>0).map(t=><LinhaTalhao key={t.chave} t={t}/>)}</tbody>
    </table></div>
    <small>Abra um talhão para consultar os cálculos diários. A área irrigada acumulada inclui reaplicações. A fase e o Kc do resumo são os do último dia.</small>
  </section>;
}
