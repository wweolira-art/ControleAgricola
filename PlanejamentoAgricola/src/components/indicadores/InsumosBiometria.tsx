import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { atividade, dose, resumoInsumos, unidade, type Produto } from "../../lib/insumosBiometria";

type Props = { itens: Produto[]; aviso: string; fazenda: (r: Produto) => string };
type Barra = ReturnType<typeof resumoInsumos>[number]["unidades"][number]["barras"][number];
const data = (dia: string) => dia.split("-").reverse().join("/");
const area = (ha: number | null) => ha && ha > 0 ? ha.toLocaleString("pt-BR", {maximumFractionDigits: 3}) + " ha" : "Área indisponível";
const valor = (n: number | null, medida: string) => n == null ? "—" : n.toLocaleString("pt-BR", {maximumFractionDigits: 6}) + " " + medida;

function BarraProduto({barra, medida, max, fazenda}: {
  barra: Barra; medida: string; max: number; fazenda: Props["fazenda"];
}) {
  const {produto, registros, datas} = barra;
  const id = useId();
  const [pos, setPos] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!pos) return;
    const fechar = () => setPos(null);
    window.addEventListener("scroll", fechar, true);
    window.addEventListener("resize", fechar);
    return () => {
      window.removeEventListener("scroll", fechar, true);
      window.removeEventListener("resize", fechar);
    };
  }, [pos]);
  const acima = pos && pos.top > window.innerHeight / 2;
  return <div className="bio-ins-barra" tabIndex={0} aria-describedby={pos ? id : undefined}
    onMouseEnter={e => setPos(e.currentTarget.getBoundingClientRect())}
    onFocus={e => setPos(e.currentTarget.getBoundingClientRect())}
    onMouseLeave={() => setPos(null)} onBlur={() => setPos(null)}
    onKeyDown={e => { if (e.key === "Escape") setPos(null); }}>
    <div className="bio-ins-linha"><strong>{produto}</strong><b>{valor(barra.dose, medida)}</b></div>
    <div className="bio-ins-trilho"><div style={{width: (max ? 100 * Math.max(0, barra.dose ?? 0) / max : 0) + "%"}} /></div>
    <span>{area(barra.area)} · {data(datas[0])}{datas.length > 1 && " a " + data(datas[datas.length - 1]) + " (" + datas.length + " datas)"}</span>
    {pos && createPortal(<div className="bio-ins-dica" id={id} role="tooltip" style={{
      left: Math.max(8, Math.min(pos.left, window.innerWidth - 368)),
      ...(acima ? {bottom: window.innerHeight - pos.top + 4} : {top: pos.bottom + 4}),
    }}>
      <strong>{produto} · {valor(barra.dose, medida)}</strong>
      {registros.slice(0, 3).map((r,i) => <div key={i}>
        {fazenda(r)} · Talhão {r.TALHAO}<br/>
        {data(r.DIA)} · {r.OPERACAO}<br/>
        {valor(dose([r]), unidade(r))} · {area(r.HECTARES)}
      </div>)}
      {registros.length > 3 && <div>Consulte os {registros.length} registros na tabela.</div>}
    </div>, document.body)}
  </div>;
}

export function InsumosBiometria({itens, aviso, fazenda}: Props) {
  const [detalhes, setDetalhes] = useState(false);
  const grupos = resumoInsumos(itens);
  return <article className="bio-table-section bio-insumos">
    <div className="bio-ins-linha">
      <h3>Aplicação de insumos</h3>
      {!!itens.length && <button type="button" aria-expanded={detalhes} onClick={() => setDetalhes(!detalhes)}>
        {detalhes ? "Voltar aos gráficos" : "Ver registros (" + itens.length + ")"}
      </button>}
    </div>
    {aviso ? <p role="status">{aviso}</p> : <>
      <div className="bio-ins-cards">
        {grupos.map(({nome, unidades, quantidade, area: ha}) => {
          const produtos = quantidade + (quantidade === 1 ? " produto" : " produtos");
          return <div key={nome}>
            <strong>{nome}</strong>
            <b>{!quantidade ? "—" : unidades.length === 1 ? valor(unidades[0].somaDoses, unidades[0].medida) : produtos}</b>
            <span>{quantidade ? (unidades.length === 1 ? produtos + " · " : "") + area(ha) : "Sem aplicações"}</span>
          </div>;
        })}
      </div>
      {!!itens.length && <small>As barras mostram a dose média de cada produto, ponderada pela área aplicada. Os cards somam essas doses quando a unidade é a mesma. A área acumulada conta cada apontamento uma vez.</small>}
      {!!itens.length && (detalhes ? <div className="bio-op-scroll">
        <table aria-label="Registros de aplicação de insumos"><thead><tr>
          {["Atividade","Produto","Fazenda","Talhão","Data","Operação","Dose","Área aplicada"].map(t => <th key={t}>{t}</th>)}
        </tr></thead><tbody>{itens.map((r,i) => <tr key={i}>
          <td>{atividade(r)}</td><td>{r.PRODUTO}</td><td>{fazenda(r)}</td><td>{r.TALHAO}</td>
          <td>{data(r.DIA)}</td><td>{r.OPERACAO}</td><td>{valor(dose([r]), unidade(r))}</td><td>{area(r.HECTARES)}</td>
        </tr>)}</tbody></table>
      </div> : <div className="bio-ins-graficos">
        {grupos.filter(g => g.quantidade).map(g => <section key={g.nome}>
          <h4>{g.nome}</h4>
          <div className="bio-ins-lista">{g.unidades.map(u => <div key={u.medida}>
            <div className="bio-ins-unidade">Dose por hectare · {u.medida}</div>
            {u.barras.map(b => <BarraProduto key={b.id} barra={b} fazenda={fazenda} medida={u.medida} max={u.max}/>)}
          </div>)}</div>
        </section>)}
      </div>)}
    </>}
  </article>;
}
