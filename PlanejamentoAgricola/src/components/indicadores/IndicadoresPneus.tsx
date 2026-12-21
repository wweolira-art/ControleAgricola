import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../../api";
import {
  pneuDescarteLookbackFrom,
  pneusAverage,
  pneusComparativoSemanal,
  pneusCost,
  pneusCostPerDistance,
  pneusCustoReposicao,
  pneusDeliveryDays,
  pneusDurabilidadeMedia,
  pneusEconomiaReforma,
  pneusInPeriod,
  pneusSum,
  type PneuConserto,
  type PneuPreco,
  type PneusPrecosData,
  type PneusData,
  type PneusView,
  type PneuItem,
  type PneuPrecoReferencia,
} from "../../lib/pneus";
import { ConsultaProgressBar } from "../ConsultaProgressBar";
import { useReportAutoRefresh } from "./useReportAutoRefresh";
import "./pneus.css";

ChartJS.register(CategoryScale, LinearScale, BarElement, BarController, Tooltip, Legend, ChartDataLabels);

type View = "descarte" | "estoque" | "detalhes" | "reforma" | "detalheReforma" | "precos";
const views: [View, string][] = [
  ["descarte", "Descarte de pneus"],
  ["estoque", "Estoque e equipamento"],
  ["detalhes", "Detalhamento de descartes"],
  ["reforma", "Ressoldadora"],
  ["detalheReforma", "Detalhamento ressoladora"],
  ["precos", "Preços dos pneus"],
];
type RepairStatus = "" | "aguardando" | "entregue" | "recusado";
type RepairDetailRow = PneuConserto & { tire?: PneuItem };
const custoReposicaoConserto = (conserto: PneuConserto, pneu: PneuItem | undefined) =>
  conserto.custoReposicao ?? pneusCustoReposicao(pneu);
const fmt = (n: number | null, digits = 1) => n == null ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: digits });
const money = (n: number | null) => n == null ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const date = (s: string | null) => s ? s.split("-").reverse().join("/") : "—";
const monthPeriod = (month: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const [, year, mon] = match;
  const lastDay = new Date(Number(year), Number(mon), 0).getDate();
  return `01/${mon}/${year} a ${String(lastDay).padStart(2, "0")}/${mon}/${year}`;
};
const options = (items: PneuItem[], key: keyof PneuItem) => [...new Set(items.map((p) => String(p[key] ?? "")).filter(Boolean))].sort((a,b) => a.localeCompare(b,"pt-BR",{numeric:true}));
function groups<T>(items: T[], key: (p: T) => string): [string, T[]][] {
  const map = new Map<string,T[]>();
  for (const item of items) { const label = key(item); map.set(label, [...(map.get(label) ?? []), item]); }
  return [...map.entries()];
}
type Bar = { label: string; value: number | null; count?: number };
const LOGO_NAVY = "#0c2a4d";
const VIDA_COLORS = ["#0c2a4d", "#3b82f6", "#22c55e", "#f59e0b", "#8b5cf6", "#14b8a6", "#ef4444"];
const SAFRA_WEEK_COLORS = ["#2563eb", "#86efac", "#22c55e", "#ef4444", "#f59e0b", "#8b5cf6"];

function corDaVida(label: string, index: number) {
  const n = Number((label.match(/(\d+)/) ?? [])[1]);
  if (Number.isFinite(n) && n > 0) return VIDA_COLORS[(n - 1) % VIDA_COLORS.length];
  return VIDA_COLORS[index % VIDA_COLORS.length];
}

function Bars({ data, color = LOGO_NAVY, format = fmt, horizontal = false }: { data: Bar[]; color?: string; format?: (n:number|null)=>string; horizontal?: boolean }) {
  if (!data.length) return <Empty />;
  const max = Math.max(...data.map((p) => p.value ?? 0), 1);
  if (horizontal) return <div className="tp-horizontal">{data.map((p) => <div key={p.label} title={`${p.label}: ${format(p.value)}`}><span>{p.label}</span><div><i style={{ width: `${Math.max(0,(p.value??0)/max)*100}%`, background: color }} /><b>{format(p.value)}</b></div></div>)}</div>;
  return <div className="tp-bars">{data.map((p) => <div className="tp-bar-col" key={p.label} title={`${p.label}: ${format(p.value)}${p.count != null ? ` · ${p.count} pneus` : ""}`}>
    <div className="tp-bar-track"><div className="tp-bar" style={{ height: `${Math.max(0,(p.value??0)/max)*78}%`, background: color }}><strong>{format(p.value)}</strong>{p.count != null && <small>{p.count}</small>}</div></div><span>{p.label}</span>
  </div>)}</div>;
}
function Empty() { return <div className="tp-empty">Nenhum registro para os filtros selecionados.</div>; }
function SavingsChart({ data }: { data: {month:string; purchase:number|null; repair:number; saving:number|null}[] }) {
  if (!data.length) return <Empty />;
  const width = Math.max(800, data.length * 270);
  const step = (width - 90) / data.length;
  const max = Math.max(1, ...data.flatMap((p) => [p.purchase ?? 0, p.repair, p.saving ?? 0]));
  const min = Math.min(0, ...data.map((p) => p.saving ?? 0));
  const axis = 220;
  const scale = 168;
  const y = (n: number) => axis - ((n - min) / (max - min)) * scale;
  const nudge = (target: number, others: number[]) => {
    let next = Math.max(14, Math.min(axis - 4, target));
    for (let k = 0; k < 8; k += 1) {
      const hit = others.find((other) => Math.abs(next - other) < 15);
      if (hit == null) break;
      next = Math.max(14, hit - 15);
    }
    return next;
  };
  return <div className="tp-savings-chart"><svg viewBox={`0 0 ${width} 285`} role="img" aria-label="Comparação mensal do custo de compra do pneu, valor da reforma e economia">
    <line x1="28" x2={width - 18} y1={y(0)} y2={y(0)} stroke="#9bafbe"/>
    {data.map((p, i) => {
      const x = 48 + step * (i + 0.5);
      const buyTop = p.purchase == null ? y(0) : y(p.purchase);
      const repairTop = y(p.repair);
      const repairInside = p.repair > 0 && y(0) - repairTop >= 24;
      const purchaseY = p.purchase == null ? null : nudge(buyTop - 8, []);
      const repairY = p.repair > 0 ? (repairInside ? repairTop + 14 : nudge(repairTop - 8, [])) : null;
      const savingY = p.saving ? nudge(y(p.saving) - 4, repairInside || repairY == null ? [] : [repairY]) : null;
      return <g key={p.month}>
        <title>{p.month}: custo compra {money(p.purchase)}, reforma {money(p.repair)}, economia {money(p.saving)}</title>
        {p.purchase != null && <rect x={x - 70} y={buyTop} width="44" height={Math.max(0, y(0) - buyTop)} fill="#0c4f87"/>}
        {p.repair > 0 && <rect x={x + 26} y={repairTop} width="44" height={Math.max(0, y(0) - repairTop)} fill="#c6ac00"/>}
        {p.saving ? <>
          <line x1={x} x2={x} y1={y(0)} y2={y(p.saving)} stroke="#53b535"/>
          <circle cx={x} cy={y(p.saving)} r="3" fill="#53b535"/>
          <line x1={x + 4} x2={x + 74} y1={y(p.saving)} y2={savingY} stroke="#53b535" strokeWidth="0.9"/>
          <text className="tp-savings-halo" x={x + 76} y={savingY} textAnchor="start" fill="#277622">{money(p.saving)}</text>
        </> : null}
        {purchaseY != null && <text className="tp-savings-halo" x={x - 48} y={purchaseY} textAnchor="middle" fill="#0c4f87">{money(p.purchase)}</text>}
        {repairY != null && <text className={repairInside ? undefined : "tp-savings-halo"} x={x + 48} y={repairY} textAnchor="middle" fill={repairInside ? "#3d3200" : "#6b5a00"}>{money(p.repair)}</text>}
        <text x={x} y="272" textAnchor="middle">{p.month}</text>
      </g>;
    })}
  </svg></div>;
}
type EconomiaPneusVisual = {
  totais:{compra:number|null;reforma:number;economia:number|null};
  meses:{month:string;purchase:number|null;repair:number;saving:number|null}[];
};
function Panel({ title, children, className = "", exportacao }: { title: string; children: ReactNode; className?: string;exportacao?:EconomiaPneusVisual }) {
  return <section className={`tp-panel ${className}`}
    data-presentation-whole={exportacao ? true : undefined} data-presentation-visual={exportacao ? title : undefined}
    data-pneus-economia={exportacao ? JSON.stringify(exportacao) : undefined}><h3>{title}</h3>{children}</section>;
}
function TpChart({ className, title, children }: { className?: string; title: string; children: ReactNode }) {
  return <section className={className} aria-label={title}>{children}</section>;
}
function Kpi({ value, label, hint }: { value: string; label: string; hint?: string }) {
  return <div className="tp-kpi" title={hint}><strong>{value}</strong><span>{label}</span></div>;
}

type PneuPrecoForm = Omit<PneuPreco, "id">;
const emptyPrecoForm: PneuPrecoForm = { codMedida: 0, dataInicial: "", dataFinal: null, preco: 0 };

function PneuPrecosView({ onChanged }: { onChanged: () => void }) {
  const [payload, setPayload] = useState<PneusPrecosData | null>(null);
  const [form, setForm] = useState<PneuPrecoForm>(emptyPrecoForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try { setPayload(await api.pneusPrecos()); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const descricao = useMemo(
    () => new Map((payload?.medidas ?? []).map((item) => [item.codMedida, item.descricao])),
    [payload?.medidas],
  );
  const cancel = () => { setEditingId(null); setForm(emptyPrecoForm); setError(null); };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (editingId == null) await api.criarPneuPreco(form);
      else await api.atualizarPneuPreco(editingId, form);
      cancel();
      await load();
      onChanged();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };
  const edit = (item: PneuPreco) => {
    setEditingId(item.id);
    setForm({ codMedida: item.codMedida, dataInicial: item.dataInicial, dataFinal: item.dataFinal, preco: item.preco });
  };
  const remove = async (item: PneuPreco) => {
    if (!window.confirm(`Remover o preço de ${descricao.get(item.codMedida) ?? item.codMedida} deste período?`)) return;
    setError(null);
    try { await api.excluirPneuPreco(item.id); await load(); onChanged(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const invalid = !form.codMedida || !form.dataInicial || (form.dataFinal != null && form.dataFinal < form.dataInicial) || form.preco < 0;
  const referencia = payload?.referenciaLocal;
  return <>
    {referencia && <Panel title={`Tabela local de referência — ${referencia.referenceMonth}`}>
      <p className="tp-note"><strong>Vigência da tabela: {monthPeriod(referencia.referenceMonth)}.</strong> Valores unitários em {referencia.currency}, recebidos localmente. {referencia.notes}</p>
      <div className="tp-table-scroll"><table className="tp-table"><thead><tr><th>Medida</th><th>Marca</th><th>Modelo</th><th>Preço unitário</th><th>Loja</th></tr></thead><tbody>
        {referencia.prices.map((item: PneuPrecoReferencia, index) => <tr key={`${item.size}-${item.brand}-${item.model}-${index}`}><td>{item.size}</td><td>{item.brand}</td><td>{item.model}</td><td>{money(item.unitPrice)}</td><td>{item.store}</td></tr>)}
      </tbody></table></div>
    </Panel>}
    <Panel title={editingId == null ? "Novo preço de pneu" : "Alterar preço de pneu"}>
      <div className="tp-price-form">
        <label>Medida<select value={form.codMedida || ""} onChange={(e) => setForm((prev) => ({ ...prev, codMedida: Number(e.target.value) }))}>
          <option value="">Selecione</option>
          {(payload?.medidas ?? []).map((item) => <option key={item.codMedida} value={item.codMedida}>{item.codMedida} — {item.descricao}</option>)}
        </select></label>
        <label>Data inicial<input type="date" value={form.dataInicial} onChange={(e) => setForm((prev) => ({ ...prev, dataInicial: e.target.value }))}/></label>
        <label>Data final (opcional)<input type="date" value={form.dataFinal ?? ""} onChange={(e) => setForm((prev) => ({ ...prev, dataFinal: e.target.value || null }))}/><small>Em branco = vigente até a data da consulta.</small></label>
        <label>Preço (R$)<input type="number" min="0" step="0.01" value={form.preco} onChange={(e) => setForm((prev) => ({ ...prev, preco: Number(e.target.value) }))}/></label>
        <div className="tp-price-actions"><button type="button" className="tp-apply" disabled={invalid || saving} onClick={() => void save()}>{saving ? "Salvando…" : editingId == null ? "Cadastrar preço" : "Salvar alteração"}</button>{editingId != null && <button type="button" className="tp-clear" onClick={cancel}>Cancelar</button>}</div>
      </div>
      {error && <div role="alert" className="tp-alert">{error}</div>}
    </Panel>
    <Panel title="Preços cadastrados">
      {loading ? <p className="tp-wait">Carregando preços e medidas…</p> : <div className="tp-table-scroll"><table className="tp-table"><thead><tr><th>cod_medida</th><th>Medida</th><th>Vigência</th><th>Preço</th><th>Ações</th></tr></thead><tbody>
        {(payload?.precos ?? []).map((item) => <tr key={item.id}><td>{item.codMedida}</td><td>{descricao.get(item.codMedida) ?? "—"}</td><td>{date(item.dataInicial)} até {item.dataFinal ? date(item.dataFinal) : "Atual"}</td><td>{money(item.preco)}</td><td><div className="tp-price-row-actions"><button type="button" className="tp-clear" onClick={() => edit(item)}>Alterar</button><button type="button" className="tp-price-delete" onClick={() => void remove(item)}>Excluir</button></div></td></tr>)}
      </tbody></table>{!payload?.precos.length && <Empty />}</div>}
    </Panel>
  </>;
}
function Select({ label, value, onChange, choices }: { label: string; value: string; onChange: (v:string)=>void; choices:string[] }) {
  return <label className="tp-select">{label}<select value={value} onChange={(e)=>onChange(e.target.value)}><option value="">Todos</option>{choices.map((s)=><option key={s}>{s}</option>)}</select></label>;
}
function Checks({ title, values, selected, onChange }: { title:string; values:string[]; selected:string[]; onChange:(v:string[])=>void }) {
  return <fieldset className="tp-checks"><legend>{title}</legend><div>{values.map((v)=><label key={v} title={v}><input type="checkbox" checked={selected.includes(v)} onChange={()=>onChange(selected.includes(v)?selected.filter((s)=>s!==v):[...selected,v])} />{v}</label>)}</div></fieldset>;
}
function DescarteSemanalChart({ items, dataRef }: { items: PneuItem[]; dataRef: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [safrasSelecionadas, setSafrasSelecionadas] = useState<string[] | null>(null);
  const chart = useMemo(() => pneusComparativoSemanal(items, dataRef), [items, dataRef]);
  const codigosSafras = useMemo(() => chart.safras.map((safra) => safra.codigo), [chart.safras]);
  const safrasVisiveis = safrasSelecionadas ?? codigosSafras;
  const series = useMemo(
    () => [
      ...chart.safras.filter((s) => s.acumulado && safrasVisiveis.includes(s.codigo)),
      ...chart.safras.filter((s) => !s.acumulado && safrasVisiveis.includes(s.codigo)),
    ],
    [chart.safras, safrasVisiveis],
  );
  const semanasVisiveis = chart.semanas.filter((_, index) =>
    series.some((safra) => (safra.valores[index] ?? 0) > 0),
  );
  const intervaloSemana = (codigoSafra: string | undefined, semana: number) => {
    const anoRaw = Number(codigoSafra?.split("/")[0]);
    if (!Number.isFinite(anoRaw)) return "";
    const anoInicio = anoRaw >= 90 ? 1900 + anoRaw : 2000 + anoRaw;
    const inicio = new Date(Date.UTC(anoInicio, 8, 1 + (semana - 1) * 7));
    const fimSafra = new Date(Date.UTC(anoInicio + 1, 7, 31));
    const fimSemana = new Date(Math.min(inicio.getTime() + 6 * 86_400_000, fimSafra.getTime()));
    const formato = (valor: Date) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(valor);
    return `${formato(inicio)}–${formato(fimSemana)}`;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !semanasVisiveis.length) return;
    ChartJS.getChart(canvas)?.destroy();
    const indicesSemanas = semanasVisiveis.map((semana) => chart.semanas.indexOf(semana));
    const maiorValor = Math.max(0, ...series.flatMap((safra) => indicesSemanas.map((index) => safra.valores[index] ?? 0)));
    const instance = new ChartJS(canvas, {
      type: "bar",
      data: {
        labels: semanasVisiveis.map((semana) => String(semana)),
        datasets: series.map((safra, index) => ({
          label: safra.label,
          data: indicesSemanas.map((semanaIndex) => safra.valores[semanaIndex] ?? 0),
          backgroundColor: SAFRA_WEEK_COLORS[index % SAFRA_WEEK_COLORS.length],
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "right", labels: { boxWidth: 12, font: { size: 11 }, color: "#0c2a4d" } },
          tooltip: {
            callbacks: {
              title: (items) => {
                const item = items[0];
                if (!item) return "";
                const semana = semanasVisiveis[item.dataIndex];
                const safra = series[item.datasetIndex];
                return `${safra?.acumulado ? "Acumulado atual" : `Safra ${safra?.codigo}`} · Semana ${semana} (${intervaloSemana(safra?.codigo, semana)})`;
              },
            },
          },
          datalabels: {
            anchor: "end",
            align: "end",
            clip: false,
            color: "#0c2a4d",
            font: { weight: "bold", size: 10 },
            formatter: (v: number) => (v > 0 ? String(v) : ""),
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, minRotation: 0, padding: 2, color: "#0c2a4d", font: { size: 8 } } },
          y: { beginAtZero: true, max: maiorValor + 1, ticks: { precision: 0, color: "#0c2a4d" }, grid: { color: "#e2e8f0" } },
        },
      },
    });
    return () => instance.destroy();
  }, [chart.semanas, semanasVisiveis, series]);

  if (!chart.semanas.length) return <Empty />;
  return (
    <div className="tp-week-chart">
      <h4>Comparativo Semanal de Descartes de pneus</h4>
      <div className="tp-week-chart-filter" aria-label="Safras exibidas no comparativo">
        <strong>Safras exibidas</strong>
        <div>
          {chart.safras.map((safra) => (
            <label key={safra.codigo}>
              <input
                type="checkbox"
                checked={safrasVisiveis.includes(safra.codigo)}
                onChange={() => setSafrasSelecionadas((atual) => {
                  const selecionadas = atual ?? codigosSafras;
                  return selecionadas.includes(safra.codigo)
                    ? selecionadas.filter((codigo) => codigo !== safra.codigo)
                    : [...selecionadas, safra.codigo];
                })}
              />
              {safra.acumulado ? "Acumulado atual" : `Safra ${safra.codigo}`}
            </label>
          ))}
          <button type="button" onClick={() => setSafrasSelecionadas(codigosSafras)}>Todas</button>
          <button type="button" onClick={() => setSafrasSelecionadas([])}>Limpar</button>
        </div>
      </div>
      <div className="tp-week-chart-body">
        {series.length && semanasVisiveis.length ? <canvas ref={canvasRef} /> : <p className="tp-empty">Selecione safras com descartes para exibir o comparativo.</p>}
      </div>
    </div>
  );
}

function LifePie({ items }: { items: PneuItem[] }) {
  const values = groups(items,(p)=>`${p.vida}ª vida`).sort((a,b)=>a[0].localeCompare(b[0],undefined,{numeric:true}));
  const colors = values.map(([label], i) => corDaVida(label, i));
  let start = 0;
  const gradient = values.map(([,ps],i)=>{ const end=start+ps.length/items.length*100; const stop=`${colors[i]} ${start}% ${end}%`; start=end; return stop; }).join(",");
  return items.length ? <div className="tp-life"><div role="img" aria-label={values.map(([s,p])=>`${s}: ${p.length}`).join(", ")} className="tp-pie" style={{background:`conic-gradient(${gradient})`}} /><div>{values.map(([s,p],i)=><span key={s}><i style={{background:colors[i]}} />{s} · {p.length} ({fmt(p.length/items.length*100)}%)</span>)}</div></div> : <Empty />;
}
function RepairDetailTable({ items }: { items: RepairDetailRow[] }) {
  return <div className="tp-table-scroll"><table className="tp-table"><thead><tr>
    <th>Ressoladora</th><th>Nº fogo</th><th>Medida</th><th>Marca</th><th>Categoria</th>
    <th>Data envio</th><th>Data retorno</th><th>Recusado</th><th>Tempo entrega</th><th>Equipamento</th><th title="Custo estimado de reposição do pneu, igual ao utilizado no comparativo de economia. Usa o valor de aquisição quando não há custo médio por medida.">Valor de compra</th><th>Valor reforma</th>
  </tr></thead><tbody>{items.map((c,i)=><tr key={`${c.pneuId}-${c.inicio ?? i}`} className={c.recusado?"is-rejected":""}>
    <td title={c.fornecedor}>{c.fornecedor}</td><td>{c.tire?.numero ?? "—"}</td><td>{c.tire?.medida ?? "—"}</td><td>{c.tire?.marca ?? "—"}</td><td>{c.tire?.categoria ?? "—"}</td>
    <td>{date(c.inicio)}</td><td>{date(c.fim)}</td><td>{c.recusado?"RECUSADO":""}</td><td>{fmt(pneusDeliveryDays(c.inicio,c.fim),0)}</td>
    <td>{c.tire?.equipamento || "—"}</td><td>{money(custoReposicaoConserto(c, c.tire))}</td><td>{money(c.recusado?0:c.valor)}</td>
  </tr>)}</tbody></table>{!items.length && <Empty />}</div>;
}
function TireTable({ items, stock = false, mounted = false, selected, onSelect }: { items:PneuItem[]; stock?:boolean; mounted?:boolean; selected?:number; onSelect?:(id:number)=>void }) {
  return <div className="tp-table-scroll"><table className="tp-table"><thead><tr>
    {!stock && !mounted && <><th>Data descarte</th><th>Frota</th></>}
    <th>Pneu / Nº fogo</th><th>Medida</th>{mounted && <th>Data colocação</th>}
    {!stock && !mounted && <><th>Motivo</th><th>Causa</th></>}
    <th>Tipo</th><th>Categoria</th><th>Marca</th>{!stock && <><th>Vida final</th><th>Sulco (mm)</th></>}
    <th>KM/HRS rodado</th>{!stock && !mounted && <><th>Custo total</th><th>R$/KM/HRS</th></>}{mounted && <th>Posição</th>}
  </tr></thead><tbody>{items.map((p)=><tr key={p.id} className={`${p.emReforma?"is-repair":""} ${selected===p.id?"is-selected":""}`} onClick={()=>onSelect?.(p.id)}>
    {!stock && !mounted && <><td>{date(p.descarte)}</td><td>{p.equipamento || "—"}</td></>}
    <td>{onSelect ? <button type="button" onClick={()=>onSelect(p.id)}>{p.numero}</button> : p.numero}</td><td>{p.medida}</td>{mounted && <td>{date(p.colocado)}</td>}
    {!stock && !mounted && <><td>{p.motivo}</td><td>{p.causa}</td></>}
    <td>{p.tipo}</td><td>{p.categoria}</td><td>{p.marca}</td>{!stock && <><td>{p.vida}</td><td title={`Última medição: ${date(p.medicao)}`}>{fmt(p.sulco)}</td></>}
    <td>{fmt(p.rodado,2)}</td>{!stock && !mounted && <><td>{money(p.custo)}</td><td>{money(pneusCostPerDistance([p]))}</td></>}{mounted && <td>{p.posicaoDescricao}</td>}
  </tr>)}</tbody></table>{!items.length && <Empty />}</div>;
}
function BrandDurabilityTable({ rows }: { rows: { marca:string; pneus:number; vidas:number; reformas:number; descartes:number; durabilidade:number|null; custoKm:number|null }[] }) {
  return <div className="tp-table-scroll tp-brand-table"><table className="tp-table"><thead><tr><th>Marca</th><th>Pneus considerados</th><th>Vidas</th><th>Reformas</th><th>Descartes</th><th>KM/HRS por vida</th><th>R$/km</th></tr></thead><tbody>{rows.map((row)=><tr key={row.marca}><td>{row.marca}</td><td>{fmt(row.pneus,0)}</td><td>{fmt(row.vidas,0)}</td><td>{fmt(row.reformas,0)}</td><td>{fmt(row.descartes,0)}</td><td>{fmt(row.durabilidade,0)}</td><td>{money(row.custoKm)}</td></tr>)}</tbody></table>{!rows.length && <Empty />}</div>;
}
function Equipment({ items, selected, onSelect }: {items:PneuItem[]; selected?:number; onSelect:(id:number)=>void}) {
  const axles = [...new Set(items.map((p)=>p.eixo || "?"))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  return <div className="tp-equipment"><span className="tp-side">Lado esquerdo</span>{!items.length ? <Empty /> : <div className="tp-chassis">{axles.map((axle)=><div className="tp-axle" key={axle}><span>Eixo {axle}</span>{["E","D"].map((side)=><div className={`tp-wheels tp-wheels-${side}`} key={side}>{items.filter((p)=>(p.eixo||"?")===axle && (p.posicao.includes("D")?"D":"E")===side).sort((a,b)=>a.posicao.localeCompare(b.posicao)).map((p)=><button key={p.id} type="button" className={`tp-tire ${selected===p.id?"is-selected":""}`} title={`${p.posicaoDescricao} · Sulco ${fmt(p.sulco)} mm`} onClick={()=>onSelect(p.id)}><span>{p.numero}</span></button>)}</div>)}</div>)}</div>}<span className="tp-side tp-side-bottom">Lado direito</span></div>;
}
type PneuFilters = {
  from: string; to: string;
  categories: string[]; causes: string[]; reasons: string[]; types: string[];
  equipment: string; size: string; tire: string; brand: string;
  repairKind: string; supplier: string; repairTipo: string; repairStatus: RepairStatus;
};
function emptyPneuFilters(from: string, to: string): PneuFilters {
  return {
    from, to, categories: [], causes: [], reasons: [], types: [],
    equipment: "", size: "", tire: "", brand: "",
    repairKind: "", supplier: "", repairTipo: "", repairStatus: "",
  };
}

export function IndicadoresPneus() {
  const today = new Date();
  const year = today.getMonth()>=8?today.getFullYear():today.getFullYear()-1;
  const defaultFrom = `${year}-09-01`;
  const defaultTo = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
  const [view,setView]=useState<View>("descarte");
  const [draft,setDraft]=useState(()=>emptyPneuFilters(defaultFrom, defaultTo));
  const [applied,setApplied]=useState<PneuFilters|null>(null);
  const [viewerEquipment,setViewerEquipment]=useState("");
  const [selected,setSelected]=useState<number>();
  const [data,setData]=useState<PneusData|null>(null), [loading,setLoading]=useState(false), [error,setError]=useState<string|null>(null);
  const [loadedView,setLoadedView]=useState<PneusView|null>(null);
  const requestId = useRef(0);
  const load=useCallback(async(nextView: PneusView, filters: PneuFilters)=>{
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api.indicadoresPneus({
        view: nextView,
        from: nextView==="estoque" ? undefined : nextView==="descarte" || nextView==="detalhes" ? pneuDescarteLookbackFrom(filters.to) : filters.from,
        to: nextView==="estoque" ? undefined : filters.to,
      });
      if (id !== requestId.current) return;
      setData(result);
      setLoadedView(nextView);
    } catch(e){
      if (id !== requestId.current) return;
      setError(e instanceof Error?e.message:String(e));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  },[]);
  useEffect(() => {
    void load("descarte", emptyPneuFilters(defaultFrom, defaultTo));
  }, [defaultFrom, defaultTo, load]);
  useReportAutoRefresh(() => { if (view !== "precos" && applied && loadedView===view && data) return load(view, applied); });
  const sameFamily = (a: PneusView | null, b: PneusView) => {
    if (!a) return false;
    const discard = new Set<PneusView>(["descarte","detalhes"]);
    const repair = new Set<PneusView>(["reforma","detalheReforma"]);
    return a===b || (discard.has(a) && discard.has(b)) || (repair.has(a) && repair.has(b));
  };
  const consulted = view !== "precos" && applied != null && data != null && sameFamily(loadedView, view);
  const { from, to, categories, causes, reasons, types, equipment, size, tire, brand, repairKind, supplier, repairTipo, repairStatus } = applied ?? draft;
  const pending = !consulted || JSON.stringify(draft) !== JSON.stringify(applied);
  const all=data?.pneus??[];
  const filtered=useMemo(()=>{
    if (!applied) return [];
    return all.filter((p)=>(!categories.length||categories.includes(p.categoria))&&(!types.length||types.includes(p.tipoEquipamento))&&(!size||p.medida===size)&&(!brand||p.marca===brand)&&(!tire||p.numero===tire)&&(view==="estoque"||!equipment||p.equipamento===equipment));
  },[applied,all,categories,types,size,brand,tire,equipment,view]);
  const discarded=filtered.filter((p)=>pneusInPeriod(p.descarte,from,to)&&(!causes.length||causes.includes(p.causa))&&(!reasons.length||reasons.includes(p.motivo))).sort((a,b)=>(b.descarte??"").localeCompare(a.descarte??""));
  const discardedComparativo=filtered.filter((p)=>Boolean(p.descarte)&&(!causes.length||causes.includes(p.causa))&&(!reasons.length||reasons.includes(p.motivo)));
  const stock=filtered.filter((p)=>!p.descarte&&!p.montado);
  const mounted=filtered.filter((p)=>!p.descarte&&p.montado&&(!viewerEquipment||p.equipamento===viewerEquipment));
  const equipmentShown=viewerEquipment||mounted[0]?.equipamento||"";
  const equipmentTires=mounted.filter((p)=>p.equipamento===equipmentShown);
  const filteredIds=useMemo(()=>new Set(filtered.map((p)=>p.id)),[filtered]);
  const tireById=useMemo(()=>new Map(all.map((p)=>[p.id,p])),[all]);
  const repairs=useMemo(()=>{
    if (!applied) return [];
    return (data?.consertos??[]).filter((c)=>filteredIds.has(c.pneuId)&&pneusInPeriod(c.inicio,from,to)&&(!repairKind||(repairKind==="reforma"?c.reforma:!c.reforma))&&(!supplier||c.fornecedor===supplier));
  },[applied,data?.consertos,filteredIds,from,to,repairKind,supplier]);
  const repairDetails=useMemo(()=>{
    if (!applied) return [];
    const byId=new Map(all.map((p)=>[p.id,p]));
    return (data?.consertos??[]).map((c)=>({...c,tire:byId.get(c.pneuId)})).filter((c)=>{
      const t=c.tire;
      if(!t) return false;
      if(tire&&t.numero!==tire) return false;
      if(equipment&&t.equipamento!==equipment) return false;
      if(categories.length&&!categories.includes(t.categoria)) return false;
      if(repairTipo&&c.tipo!==repairTipo) return false;
      if(repairStatus==="recusado"&&!c.recusado) return false;
      if(repairStatus==="aguardando"&&(c.fim||c.recusado)) return false;
      if(repairStatus==="entregue"&&(!c.fim||c.recusado)) return false;
      if(!pneusInPeriod(c.inicio,from,to)) return false;
      return true;
    }).sort((a,b)=>(b.inicio??"").localeCompare(a.inicio??""));
  },[applied,data?.consertos,all,tire,equipment,categories,repairTipo,repairStatus,from,to]);
  const repairTipoChoices=useMemo(()=>[...new Set((data?.consertos??[]).map((c)=>c.tipo))].sort((a,b)=>a.localeCompare(b,"pt-BR")),[data?.consertos]);
  const delivered=repairs.filter((c)=>c.fim&&!c.recusado);
  const repairMonths=groups(delivered,(c)=>c.fim!.slice(0,7)).sort((a,b)=>a[0].localeCompare(b[0]));
  const savings=repairMonths.map(([month,cs])=>{
    const eligible=cs.filter((c)=>c.reforma);
    const calc=pneusEconomiaReforma(eligible.map((c)=>({
      custoReposicao: custoReposicaoConserto(c, tireById.get(c.pneuId)),
      valorReforma: c.valor,
    })));
    return {month,purchase:calc.compra,repair:calc.reforma,saving:calc.economia};
  });
  const savingsTotals=useMemo(()=>{
    const eligible=delivered.filter((c)=>c.reforma);
    return pneusEconomiaReforma(eligible.map((c)=>({
      custoReposicao: custoReposicaoConserto(c, tireById.get(c.pneuId)),
      valorReforma: c.valor,
    })));
  },[delivered,tireById]);
  const durabilityTires=useMemo(()=>{
    const byId=new Map(all.map((p)=>[p.id,p]));
    const ids=new Set(repairs.map((c)=>c.pneuId));
    return [...ids]
      .map((id)=>byId.get(id))
      .filter((p): p is PneuItem => Boolean(p) && p.rodado != null && p.vida > 0);
  },[all,repairs]);
  const durabilityByBrand=useMemo(()=>groups(durabilityTires,(p)=>p.marca||"Sem marca")
    .map(([label,ps])=>({label,value:pneusDurabilidadeMedia(ps),count:ps.length}))
    .filter((row)=>row.value!=null)
    .sort((a,b)=>(b.value??0)-(a.value??0)),[durabilityTires]);
  const durabilityBrandRows=useMemo(()=>{
    const repairBrandCounts=new Map<string,number>();
    for(const c of repairs) {
      if(!c.reforma||c.recusado) continue;
      const brand=tireById.get(c.pneuId)?.marca||"Sem marca";
      repairBrandCounts.set(brand,(repairBrandCounts.get(brand)??0)+1);
    }
    const discardBrandCounts=new Map<string,number>();
    if (data?.descartesPorMarca?.length) {
      for (const row of data.descartesPorMarca) discardBrandCounts.set(row.marca, row.quantidade);
    } else {
      for(const p of discarded) {
        const brand=p.marca||"Sem marca";
        discardBrandCounts.set(brand,(discardBrandCounts.get(brand)??0)+1);
      }
    }
    return groups(durabilityTires,(p)=>p.marca||"Sem marca")
      .map(([marca,ps])=>({
        marca,
        pneus: ps.length,
        vidas: pneusSum(ps.map((p)=>p.vida)),
        reformas: repairBrandCounts.get(marca)??0,
        descartes: discardBrandCounts.get(marca)??0,
        durabilidade: pneusDurabilidadeMedia(ps),
        custoKm: pneusCostPerDistance(ps),
      }))
      .sort((a,b)=>(b.durabilidade??0)-(a.durabilidade??0)||a.marca.localeCompare(b.marca,"pt-BR"));
  },[data?.descartesPorMarca,discarded,durabilityTires,repairs,tireById]);
  function patchDraft<K extends keyof PneuFilters>(key: K, value: PneuFilters[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }
  function applyFilters() {
    if (view === "precos") return;
    if (view!=="estoque" && draft.from > draft.to) return;
    const next = { ...draft };
    setApplied(next);
    void load(view, next);
  }
  function clear() {
    setDraft(emptyPneuFilters(draft.from, draft.to));
    setApplied(null);
    setData(null);
    setLoadedView(null);
    setViewerEquipment("");
    setSelected(undefined);
  }
  const invalidatePrices = useCallback(() => {
    setApplied(null);
    setData(null);
    setLoadedView(null);
  }, []);
  const dates=<div className="tp-dates"><label>De<input aria-label="Data inicial" type="date" value={draft.from} onChange={(e)=>patchDraft("from", e.target.value)} /></label><label>Até<input aria-label="Data final" type="date" value={draft.to} onChange={(e)=>patchDraft("to", e.target.value)} /></label></div>;
  const filterActions=<div className="tp-filter-actions"><button type="button" className={`tp-apply${pending?" is-pending":""}`} onClick={applyFilters} disabled={draft.from>draft.to}>Filtrar</button><button type="button" className="tp-clear" onClick={clear}>Limpar filtros</button></div>;
  const discardTheme = view === "descarte" || view === "detalhes";
  const logoTheme = discardTheme || view === "precos";
  return <div className={`tp-root${discardTheme ? " tp-root--descarte" : ""}`} data-presentation-pneus-scope>
    <nav className="tp-tabs" aria-label="Relatórios de pneus">{views.map(([id,label])=><button type="button" key={id} aria-pressed={view===id} className={`${view===id?"active":""}${id==="descarte"||id==="detalhes"?" tp-tab-logo":""}`} onClick={()=>setView(id)}>{label}</button>)}</nav>
    <ConsultaProgressBar active={loading} label="Consultando controle de pneus…" className="consulta-progress--compact" />
    {error && <div role="alert" className="tp-alert">Não foi possível atualizar: {error}{data&&". Os dados anteriores continuam exibidos."}</div>}
    {draft.from>draft.to && view!=="estoque" && <div role="alert" className="tp-alert">A data inicial deve ser anterior à data final.</div>}
    <div className={`tp-dashboard tp-view-${view}${logoTheme ? " tp-theme-logo" : ""}`}>
      {(view==="descarte"||view==="reforma") && <aside className="tp-sidebar">{view==="descarte" ? <div className="tp-sidebar-logo-wrap"><img src="/elejota-agro-logo.png" alt="Elejota Agro" className="tp-sidebar-logo" /></div> : <div className="tp-sidebar-mark">◉</div>}<h4>Período {view==="reforma"?"conserto":"sucateamento"}</h4>{dates}
        <Checks title="Categoria" values={options(all,"categoria")} selected={draft.categories} onChange={(v)=>patchDraft("categories", v)}/>
        {view==="descarte"&&<><Checks title="Causa" values={options(all.filter((p)=>p.descarte),"causa")} selected={draft.causes} onChange={(v)=>patchDraft("causes", v)}/><Checks title="Motivo" values={options(all.filter((p)=>p.descarte),"motivo")} selected={draft.reasons} onChange={(v)=>patchDraft("reasons", v)}/></>}
        <Checks title="Tipo de equipamento" values={options(all,"tipoEquipamento")} selected={draft.types} onChange={(v)=>patchDraft("types", v)}/>
        {filterActions}
      </aside>}
      <main className="tp-content"><header className="tp-heading"><div><h2>{view==="reforma"||view==="detalheReforma"?"RESSOLDADORA":"CONTROLE DE PNEUS"}</h2><span>{views.find(([id])=>id===view)?.[1]}</span></div><small>{view==="precos"?"Preços locais por medida e vigência":consulted && data?`Atualizado em ${new Date(data.atualizadoEm).toLocaleString("pt-BR")}`:loading?"Consultando Oracle…":"Defina os filtros e clique em Filtrar"}</small></header>
      {view === "precos" && <PneuPrecosView onChanged={invalidatePrices} />}
      {view !== "precos" && !consulted && !loading && <p className="tp-wait">Defina os filtros e clique em Filtrar. Só esta aba é consultada.</p>}
      {consulted && view==="descarte"&&<>
        <div data-presentation-whole data-presentation-visual="Controle de pneus — Descartes" data-pneus-exportacao={JSON.stringify({
          kpis:[
            {label:"Custo total estimado",value:money(pneusCost(discarded))},
            {label:"Vida média",value:fmt(pneusAverage(discarded.map(p=>p.vida)))},
            {label:"Sulco médio (mm)",value:fmt(pneusAverage(discarded.map(p=>p.sulco)))},
            {label:"Quantidade",value:fmt(discarded.length,0)},
            {label:"R$/KM-HRS",value:money(pneusCostPerDistance(discarded))},
          ],
          medidas:groups(discarded,p=>p.medida).map(([label,ps])=>({label,value:pneusCost(ps),count:ps.length})).sort((a,b)=>(b.value??0)-(a.value??0)),
          motivos:groups(discarded,p=>p.motivo).map(([label,ps])=>({label,value:ps.length})).sort((a,b)=>b.value-a.value),
          sulcos:[{label:"≤ 2 mm",value:discarded.filter(p=>p.sulco!=null&&p.sulco<=2).length},{label:"> 2 e < 7 mm",value:discarded.filter(p=>p.sulco!=null&&p.sulco>2&&p.sulco<7).length},{label:"≥ 7 mm",value:discarded.filter(p=>p.sulco!=null&&p.sulco>=7).length},{label:"Sem medição",value:discarded.filter(p=>p.sulco==null).length}],
          vidas:groups(discarded,p=>`${p.vida}ª vida`).map(([label,ps])=>({label,value:ps.length})).sort((a,b)=>a.label.localeCompare(b.label,"pt-BR",{numeric:true})),
        })}>
        <Panel title="Descarte por medida e custo estimado"><div className="tp-kpis"><Kpi value={money(pneusCost(discarded))} label="Custo total estimado" hint="Usa o preço cadastrado para a medida na data do sucateamento. Sem preço vigente, usa o custo médio do Oracle."/><Kpi value={fmt(pneusAverage(discarded.map((p)=>p.vida)))} label="Vida média"/><Kpi value={fmt(pneusAverage(discarded.map((p)=>p.sulco)))} label="Sulco médio (mm)"/><Kpi value={fmt(discarded.length,0)} label="Quantidade"/><Kpi value={money(pneusCostPerDistance(discarded))} label="R$/KM-HRS"/></div>
          <TpChart className="tp-chart" title="Descarte por medida">
            <Bars data={groups(discarded,(p)=>p.medida).map(([label,ps])=>({label,value:pneusCost(ps),count:ps.length})).sort((a,b)=>(b.value??0)-(a.value??0))} format={money}/>
          </TpChart>
        </Panel>
        <Panel title="Motivos de descartes, sulco e vida"><div className="tp-reasons">
          <TpChart className="tp-chart" title="Motivos de descarte">
            <Bars horizontal data={groups(discarded,(p)=>p.motivo).map(([label,ps])=>({label,value:ps.length})).sort((a,b)=>b.value-a.value)}/>
          </TpChart>
          <TpChart className="tp-chart" title="Sulco de descarte">
            <Bars data={[{label:"≤ 2 mm",value:discarded.filter((p)=>p.sulco!=null&&p.sulco<=2).length},{label:"> 2 e < 7 mm",value:discarded.filter((p)=>p.sulco!=null&&p.sulco>2&&p.sulco<7).length},{label:"≥ 7 mm",value:discarded.filter((p)=>p.sulco!=null&&p.sulco>=7).length},{label:"Sem medição",value:discarded.filter((p)=>p.sulco==null).length}]} />
          </TpChart>
          <TpChart className="tp-chart" title="Vida do pneu">
            <LifePie items={discarded}/>
          </TpChart>
        </div></Panel>
        </div>
        <div data-presentation-whole data-presentation-visual="Comparativo Semanal de Descartes de pneus" data-pneus-semanal>
        <Panel title="Comparativo Semanal de Descartes de pneus">
          <TpChart className="tp-chart" title="Comparativo Semanal de Descartes de pneus">
            <DescarteSemanalChart items={discardedComparativo} dataRef={to} />
          </TpChart>
        </Panel>
        </div>
      </>}
      {view==="detalhes"&&<><div className="tp-filterbar"><div className="tp-date-filter">Data sucateamento{dates}</div><Select label="Pneu" choices={options(all,"numero")} value={draft.tire} onChange={(v)=>patchDraft("tire", v)}/><Select label="Medida pneu" choices={options(all,"medida")} value={draft.size} onChange={(v)=>patchDraft("size", v)}/><Select label="Equipamento" choices={options(all,"equipamento")} value={draft.equipment} onChange={(v)=>patchDraft("equipment", v)}/><Select label="Tipo de equipamento" choices={options(all,"tipoEquipamento")} value={draft.types[0]??""} onChange={(v)=>patchDraft("types", v?[v]:[])}/>{filterActions}</div>{consulted&&<Panel title={`Pneus descartados · ${discarded.length} registros`} className="tp-dark"><TireTable items={discarded}/></Panel>}</>}
      {view==="estoque"&&<><div className="tp-filterbar"><Select label="Categoria" choices={options(all,"categoria")} value={draft.categories[0]??""} onChange={(v)=>patchDraft("categories", v?[v]:[])}/><Select label="Medida" choices={options(all,"medida")} value={draft.size} onChange={(v)=>patchDraft("size", v)}/><Select label="Marca" choices={options(all.filter((p)=>!p.descarte),"marca")} value={draft.brand} onChange={(v)=>patchDraft("brand", v)}/>{filterActions}<small>Posição atual · não utiliza filtro de período</small></div>{consulted&&<div className="tp-stock-layout"><Panel title="Pneu em estoque" className="tp-dark"><TireTable items={stock} stock/><div className="tp-stock-bottom"><div><Kpi value={fmt(stock.filter((p)=>!p.emReforma).length,0)} label="Em estoque"/><Kpi value={fmt(stock.filter((p)=>p.emReforma).length,0)} label="Pneus em reforma"/></div><div className="tp-table-scroll"><table className="tp-table"><thead><tr><th>Medida</th><th>Quantidade</th></tr></thead><tbody>{groups(stock.filter((p)=>!p.emReforma),(p)=>p.medida).sort((a,b)=>b[1].length-a[1].length).map(([s,ps])=><tr key={s}><td>{s}</td><td>{ps.length}</td></tr>)}</tbody></table></div></div><small className="tp-stock-legend">■ Pneus em reforma</small></Panel><div className="tp-stock-right"><Panel title="Equipamento" className="tp-dark"><div className="tp-equipment-select"><Select label="Equipamento" choices={options(all.filter((p)=>!p.descarte&&p.montado),"equipamento")} value={equipmentShown} onChange={(v)=>{setViewerEquipment(v);setSelected(undefined);}}/></div><Equipment items={equipmentTires} selected={selected} onSelect={setSelected}/></Panel><Panel title="Pneus montados no equipamento" className="tp-dark"><TireTable items={equipmentTires} mounted selected={selected} onSelect={setSelected}/></Panel></div></div>}</>}
      {consulted && view==="reforma"&&<><Panel title="Pneus enviados à ressoldadora"><div className="tp-repair-top"><Select label="Filtro" choices={["reforma","conserto"]} value={draft.repairKind} onChange={(v)=>patchDraft("repairKind", v)}/><Select label="Fornecedor" choices={[...new Set((data?.consertos??[]).map((c)=>c.fornecedor))].sort()} value={draft.supplier} onChange={(v)=>patchDraft("supplier", v)}/><div className="tp-kpis"><Kpi value="—" label="Aguard. orçamento" hint="Status de orçamento não informado nas consultas fornecidas."/><Kpi value={fmt(repairs.filter((c)=>!c.fim&&!c.recusado).length,0)} label="Aguard. entrega"/><Kpi value={fmt(delivered.length,0)} label="Total entregue"/></div></div><div className="tp-legend"><i/> Entregue · por mês de conclusão</div><Bars color="#0c4f87" data={repairMonths.map(([label,cs])=>({label,value:cs.length}))}/></Panel><Panel title="Economia na reforma de pneus" exportacao={{totais:savingsTotals,meses:savings}}><div className="tp-kpis"><Kpi value={money(savingsTotals.compra)} label="Custo compra (reposição)" hint="Mesmo custo estimado da aba Descarte: média família 32 por medida. Compara o que custaria comprar pneu novo."/><Kpi value={money(savingsTotals.reforma)} label="Valor reforma"/><Kpi value={money(savingsTotals.economia)} label="Economia" hint="Custo de compra − valor da reforma. Positivo = reformar saiu mais barato que comprar."/></div><div className="tp-legend"><i/> Custo compra (pneu novo) <i className="yellow"/> Valor reforma <i className="green"/> Economia</div><SavingsChart data={savings}/></Panel><Panel title="Durabilidade de pneus por marca"><div className="tp-kpis"><Kpi value={fmt(pneusDurabilidadeMedia(durabilityTires),0)} label="Durabilidade média" hint="Σ KM/HRS rodado ÷ Σ vidas dos pneus enviados no período."/><Kpi value={fmt(durabilityTires.length,0)} label="Pneus considerados"/><Kpi value={fmt(durabilityByBrand.length,0)} label="Marcas"/></div><div className="tp-legend"><i/> KM/HRS por vida · marca</div><Bars color="#128ef3" format={(n)=>fmt(n,0)} data={durabilityByBrand}/><BrandDurabilityTable rows={durabilityBrandRows}/></Panel></>}
      {view==="detalheReforma"&&<><div className="tp-filterbar"><div className="tp-date-filter">Data envio{dates}</div><Select label="Pneu" choices={options(all,"numero")} value={draft.tire} onChange={(v)=>patchDraft("tire", v)}/><Select label="Equipamento" choices={options(all,"equipamento")} value={draft.equipment} onChange={(v)=>patchDraft("equipment", v)}/><Select label="Categoria" choices={options(all,"categoria")} value={draft.categories[0]??""} onChange={(v)=>patchDraft("categories", v?[v]:[])}/><Select label="Tipo conserto" choices={repairTipoChoices} value={draft.repairTipo} onChange={(v)=>patchDraft("repairTipo", v)}/><label className="tp-select">Situação<select value={draft.repairStatus} onChange={(e)=>patchDraft("repairStatus", e.target.value as RepairStatus)}><option value="">Todos</option><option value="aguardando">Aguardando entrega</option><option value="entregue">Entregue</option><option value="recusado">Recusado</option></select></label>{filterActions}</div>{consulted&&<Panel title={`Detalhamento ressoladora · ${repairDetails.length} registros`} className="tp-dark"><RepairDetailTable items={repairDetails}/></Panel>}</>}
      {consulted&&data&&((view==="descarte"||view==="detalhes")&&discarded.some((p)=>p.custo==null)||(view==="reforma"&&delivered.some((c)=>c.reforma&&custoReposicaoConserto(c,tireById.get(c.pneuId))==null)))&&<p className="tp-note">{view==="reforma"?"Economia aparece como “—” quando não existe preço vigente nem custo de reposição no Oracle para o pneu reformado.":"O custo total estimado soma os pneus com preço vigente ou custo encontrado no Oracle; pneus sem preço ficam fora do valor."} Aguardando orçamento depende de uma regra ainda não informada.</p>}
      <details className="tp-method"><summary>Critérios dos indicadores</summary><p>Exclui motivo de sucata 17. Vida = vida inicial (ou 1) + reformas concluídas e não recusadas. Rodado = KM/HRS total do cadastro. Sulco de descarte = última retirada; em uso = média da última medição, ou sulco de colocação. Estoque = não sucateado e sem montagem aberta. Reforma = conserto aberto e não recusado. O preço cadastrado no SQLite prevalece quando a medida e a data do evento estão dentro da vigência; sem preço vigente, utiliza o custo médio do Oracle. No descarte considera a data de sucateamento; na ressoldadora considera a data de envio. Comparativo semanal = quantidade de descartes por semana da safra (semana 1 = 01 a 07/set, última semana termina em agosto) e por safra (safra atual como acumulado até o momento, mais as 3 safras anteriores). Economia na reforma = custo de compra/reposição − valor das reformas concluídas. Durabilidade por marca = Σ KM/HRS rodado ÷ Σ vidas dos pneus enviados à ressoldadora no período (únicos). Período da ressoldadora filtra a data de envio; o gráfico agrupa as entregas por conclusão.</p></details>
      </main>
    </div>
  </div>;
}
