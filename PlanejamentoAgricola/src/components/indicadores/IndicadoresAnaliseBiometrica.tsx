import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { OperacoesBiometria } from "./OperacoesBiometria";
import { flushSync } from "react-dom";
import {
  ArcElement,
  PieController,
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
  type ChartConfiguration,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { api, type AnaliseBiometricaData, type AnaliseBiometricaPonto, type AnaliseBiometricaRegistro, type IndicadoresMapaFazendasData } from "../../api";
import { ConsultaProgressBar } from "../ConsultaProgressBar";
import { useReportAutoRefresh } from "./useReportAutoRefresh";
import { periodoBiometria } from "../../lib/periodo-biometria";
import { useApp } from "../../store";
import { canEditBiometria } from "../../lib/permissions";
import { MapaBiometria, chaveBiometria } from "./MapaBiometria";

ChartJS.register(ArcElement, PieController, CategoryScale, LinearScale, BarElement, BarController, LineController, LineElement, PointElement, Tooltip, Legend, ChartDataLabels);

type SortKey = keyof Pick<
  AnaliseBiometricaPonto,
  "fazenda" | "talhao" | "data" | "ponto" | "variedade" | "tamanhoCana" | "canaPorMetro" | "tamanhoEntrenos" | "pesoPorCana" | "diametro" | "tch"
>;
type TalhaoChartMode = "maiores" | "menores" | "todos";
type FiltroIrrigacao = "" | "irrigada" | "sem-registro";
type BiometriaFiltrosSalvos = {
  folha?: string;
  fazendasSelecionadas?: string[];
  talhao?: string;
  variedade?: string;
  inicio?: string;
  fim?: string;
  busca?: string;
  visualizacao?: "dashboard" | "analitico";
  irrigacao?: FiltroIrrigacao;
};
const BIOMETRIA_FILTERS_STORAGE_KEY = "indicadores.analiseBiometrica.filtros.v1";
const idadeLabel = (v: string) => v === "sem" ? "Sem estágio definido" : v;

function carregarFiltrosBiometria(): BiometriaFiltrosSalvos {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(BIOMETRIA_FILTERS_STORAGE_KEY) ?? "{}") as BiometriaFiltrosSalvos;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
type BioEditDraft = {
  data: string; fazenda: string; talhao: string; ponto: string; variedade: string;
  tamanhoCana: string; canaPorMetro: string; tamanhoEntrenos: string; pesoPorCana: string; diametro: string; tch: string;
};

function fmt(n: number | null | undefined, digits = 2) {
  if (n == null || !Number.isFinite(n)) return "-";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtInt(n: number) {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
}

function dateLabel(iso: string) {
  const [year, month, day] = iso.split("-");
  return year && month && day ? `${day}/${month}/${year}` : iso || "-";
}

function editNumber(value: number | null | undefined) {
  return value == null || !Number.isFinite(value) ? "" : String(value);
}

function draftFromPoint(row: AnaliseBiometricaPonto): BioEditDraft {
  return {
    data: row.data, fazenda: row.fazenda, talhao: row.talhao, ponto: row.ponto === "Sem ponto" ? "" : row.ponto,
    variedade: row.variedade ?? "", tamanhoCana: editNumber(row.tamanhoCana), canaPorMetro: editNumber(row.canaPorMetro),
    tamanhoEntrenos: editNumber(row.tamanhoEntrenos), pesoPorCana: editNumber(row.pesoPorCana), diametro: editNumber(row.diametro), tch: editNumber(row.tch),
  };
}

function avg(values: Array<number | null | undefined>) {
  const nums = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function uniqueCount(values: string[]) {
  return new Set(values.filter(Boolean)).size;
}

function classificarTch(tch: number | null | undefined) {
  if (tch == null || !Number.isFinite(tch)) return { label: "Sem TCH", tone: "empty" };
  if (tch >= 95) return { label: "Alta produtividade", tone: "high" };
  if (tch >= 80) return { label: "Produtividade média", tone: "mid" };
  return { label: "Atenção produtiva", tone: "low" };
}

function groupAvg(rows: AnaliseBiometricaRegistro[], key: "fazenda" | "talhao") {
  const map = new Map<string, { label: string; values: number[] }>();
  for (const row of rows) {
    if (row.tch == null) continue;
    const rawLabel = row[key];
    const label = key === "fazenda" ? row.fazendaLabel : rawLabel;
    const item = map.get(rawLabel) ?? { label, values: [] };
    item.values.push(row.tch);
    map.set(rawLabel, item);
  }
  return [...map.entries()]
    .map(([, item]) => ({ label: item.label, value: avg(item.values) ?? 0 }))
    .sort((a, b) => b.value - a.value);
}

function fazendaWeightedRows(rows: AnaliseBiometricaRegistro[]) {
  const talhoes = new Map<
    string,
    {
      fazenda: string;
      label: string;
      talhao: string;
      areaHa: number | null;
      values: number[];
    }
  >();
  for (const row of rows) {
    if (row.tch == null) continue;
    const key = `${row.fazenda}|${row.talhao}`;
    const item =
      talhoes.get(key) ??
      {
        fazenda: row.fazenda,
        label: row.fazendaLabel,
        talhao: row.talhao,
        areaHa: row.areaHa,
        values: [],
      };
    item.values.push(row.tch);
    if (!(item.areaHa != null && item.areaHa > 0) && row.areaHa != null && row.areaHa > 0) item.areaHa = row.areaHa;
    talhoes.set(key, item);
  }

  const fazendas = new Map<string, { label: string; weighted: number; area: number; fallback: number[]; talhoes: number }>();
  for (const talhao of talhoes.values()) {
    const tch = avg(talhao.values);
    if (tch == null) continue;
    const bucket = fazendas.get(talhao.fazenda) ?? { label: talhao.label, weighted: 0, area: 0, fallback: [], talhoes: 0 };
    const area = talhao.areaHa ?? null;
    if (area != null && area > 0) {
      bucket.weighted += tch * area;
      bucket.area += area;
    } else {
      bucket.fallback.push(tch);
    }
    bucket.talhoes += 1;
    fazendas.set(talhao.fazenda, bucket);
  }

  return [...fazendas.values()]
    .map((row) => ({
      label: row.label,
      value: row.area > 0 ? row.weighted / row.area : avg(row.fallback) ?? 0,
      areaHa: row.area > 0 ? row.area : null,
      talhoes: row.talhoes,
      ponderada: row.area > 0,
    }))
    .sort((a, b) => b.value - a.value);
}

function weightedTch(rows: AnaliseBiometricaRegistro[]) {
  const fazendas = fazendaWeightedRows(rows);
  const ponderadas = fazendas.filter((row) => row.areaHa != null && row.areaHa > 0);
  if (!ponderadas.length) return avg(rows.map((row) => row.tch));
  const areaTotal = ponderadas.reduce((sum, row) => sum + (row.areaHa ?? 0), 0);
  return areaTotal > 0
    ? ponderadas.reduce((sum, row) => sum + row.value * (row.areaHa ?? 0), 0) / areaTotal
    : avg(rows.map((row) => row.tch));
}

function talhaoChartRows(rows: AnaliseBiometricaRegistro[], fazendasSelecionadas: string[], mode: TalhaoChartMode) {
  const map = new Map<
    string,
    {
      fazenda: string;
      fazendaNome: string;
      talhao: string;
      areaHa: number | null;
      values: number[];
      datas: string[];
    }
  >();
  for (const row of rows) {
    if (row.tch == null) continue;
    const key = `${row.fazenda}|${row.talhao}`;
    const item =
      map.get(key) ??
      {
        fazenda: row.fazendaLabel,
        fazendaNome: row.fazendaNome || row.fazenda,
        talhao: row.talhao,
        areaHa: row.areaHa,
        values: [],
        datas: [],
      };
    item.values.push(row.tch);
    if (row.data) item.datas.push(row.data);
    if (!(item.areaHa != null && item.areaHa > 0) && row.areaHa != null && row.areaHa > 0) item.areaHa = row.areaHa;
    map.set(key, item);
  }
  const sorted = [...map.values()]
    .map((item) => {
      const datas = [...new Set(item.datas)].sort((a, b) => a.localeCompare(b));
      return {
        fazenda: item.fazenda,
        fazendaNome: item.fazendaNome,
        talhao: item.talhao,
        areaHa: item.areaHa,
        label: fazendasSelecionadas.length === 1 ? item.talhao : `${item.fazendaNome} • ${item.talhao}`,
        value: avg(item.values) ?? 0,
        dataAnalise:
          datas.length === 0
            ? null
            : datas.length === 1
              ? dateLabel(datas[0])
              : `${dateLabel(datas[0])} a ${dateLabel(datas[datas.length - 1])}`,
      };
    })
    .sort((a, b) => b.value - a.value);
  if (mode === "menores") return sorted.slice().reverse().slice(0, 10);
  if (mode === "todos") return sorted;
  return sorted.slice(0, 10);
}

function useChart(canvasRef: RefObject<HTMLCanvasElement | null>, config: ChartConfiguration | null) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !config) return;
    ChartJS.getChart(canvas)?.destroy();
    const chart = new ChartJS(canvas, config);
    return () => chart.destroy();
  }, [canvasRef, config]);
}

function InfoButton({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="bio-info-wrap">
      <button
        type="button"
        className="bio-info-btn no-print"
        aria-label="Entender cálculo do visual"
        title="Entender cálculo do visual"
        onClick={() => setOpen((current) => !current)}
      >
        !
      </button>
      {open ? (
        <span className="bio-info-popover" role="note">
          {text}
        </span>
      ) : null}
    </span>
  );
}

function ChartCard({ title, info, children, className = "" }: { title: string; info?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`bio-chart-card ${className}`.trim()}>
      <h3>
        {title}
        {info ? <InfoButton text={info} /> : null}
      </h3>
      {children}
    </section>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bio-kpi">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}

export function IndicadoresAnaliseBiometrica() {
  const { authUser, safra } = useApp();
  const [filtrosSalvos] = useState(carregarFiltrosBiometria);
  const [data, setData] = useState<AnaliseBiometricaData | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fazendasSelecionadas, setFazendasSelecionadas] = useState<string[]>(() => filtrosSalvos.fazendasSelecionadas ?? []);
  const [farmDropdownOpen, setFarmDropdownOpen] = useState(false);
  const [talhao, setTalhao] = useState(() => filtrosSalvos.talhao ?? "");
  const [variedade, setVariedade] = useState(() => filtrosSalvos.variedade ?? "");
  const [campo, setCampo] = useState("");
  const [idade, setIdade] = useState(() => filtrosSalvos.folha ?? "");
  const [irrigacaoFiltro,setIrrigacaoFiltro] = useState<FiltroIrrigacao>(() =>
    filtrosSalvos.irrigacao === "irrigada" || filtrosSalvos.irrigacao === "sem-registro" ? filtrosSalvos.irrigacao : "");
  const [statusIrrigacao,setStatusIrrigacao] = useState<{chave:string;talhoes:Set<string>|null;erro:boolean}>({
    chave:"",talhoes:null,erro:false,
  });
  const [idades, setIdades] = useState<Map<string,string> | null>(null);
  const [erroIdade, setErroIdade] = useState(false);
  useEffect(() => {
    let ativo = true;
    setIdades(null);
    setErroIdade(false);
    if (!safra?.code) return;
    api.idadesBiometria(safra.code).then(rows => {
      if (ativo) setIdades(new Map(rows.map(r => [chaveBiometria(r.fazenda,r.talhao), r.folha])));
    }).catch(() => {
      if (ativo) { setErroIdade(true); setIdade(""); }
    });
    return () => { ativo = false; };
  }, [safra?.code]);
  const opcoesIdade = useMemo(() => {
    if (!idades) return [];
    const valores = new Set((data?.registros ?? [])
      .filter(r => (!fazendasSelecionadas.length || fazendasSelecionadas.includes(r.fazenda)) && (!talhao || r.talhao === talhao))
      .map(r => idades.get(chaveBiometria(r.fazenda,r.talhao)) ?? "sem"));
    return [...valores].sort((a,b) => a.localeCompare(b,"pt-BR",{numeric:true}));
  }, [idades,data,fazendasSelecionadas,talhao]);
  useEffect(() => {
    if (idades && data && idade && !opcoesIdade.includes(idade)) setIdade("");
  }, [idades,data,idade,opcoesIdade]);
  const atendeIdade = useCallback((r: {fazenda:string; talhao:string}) =>
    !idade || !idades || (idades.get(chaveBiometria(r.fazenda,r.talhao)) ?? "sem") === idade, [idades,idade]);
  const [mapaGeojson, setMapaGeojson] = useState<IndicadoresMapaFazendasData["geojson"] | null>(null);
  const [mapaError, setMapaError] = useState("");
  const [camposError, setCamposError] = useState("");
  const [camposPorTalhao, setCamposPorTalhao] = useState<Map<string, Set<string>>>(new Map());
  const [camposCarregados, setCamposCarregados] = useState(false);
  useEffect(() => {
    let active = true;
    setMapaGeojson(null); setMapaError(""); setCampo("");
    api.indicadoresMapaFazendas({ safraCode: safra?.code }).then((result) => { if (active) setMapaGeojson(result.geojson); }).catch(() => { if (active) setMapaError("Não foi possível carregar os campos do Oracle e o mapa."); });
    return () => { active = false; };
  }, [safra?.code]);
  const camposDisponiveis = useMemo(() => [...new Set((data?.lancamentos ?? []).filter((row) => !fazendasSelecionadas.length || fazendasSelecionadas.includes(row.fazenda)).flatMap((row) => [...(camposPorTalhao.get(chaveBiometria(row.fazenda, "")) ?? [])]))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })), [data, fazendasSelecionadas, camposPorTalhao]);
  useEffect(() => { if (campo && camposCarregados && data && !camposDisponiveis.includes(campo)) setCampo(""); }, [campo, camposCarregados, data, camposDisponiveis]);
  const [periodoInicial] = useState(() => periodoBiometria());
  const [inicio, setInicio] = useState(() => filtrosSalvos.inicio || periodoInicial.inicio);
  const [fim, setFim] = useState(() => filtrosSalvos.fim || periodoInicial.fim);
  const chaveIrrigacao = [safra?.code ?? "",inicio,fim,data?.atualizadoEm ?? ""].join("|");
  useEffect(() => {
    if (!irrigacaoFiltro || !safra?.code || !inicio || !fim || inicio>fim) return;
    let ativo=true;
    const chave=chaveIrrigacao;
    api.operacoesBiometria<{FAZENDA:number;TALHAO:number}>("irrigacao-status",inicio,fim,safra.code)
      .then(rows => {
        if (ativo) setStatusIrrigacao({chave,erro:false,talhoes:new Set(rows.map(r=>chaveBiometria(r.FAZENDA,r.TALHAO)))});
      }).catch(() => {
        if (ativo) setStatusIrrigacao({chave,erro:true,talhoes:null});
      });
    return () => { ativo=false; };
  }, [irrigacaoFiltro,safra?.code,inicio,fim,chaveIrrigacao]);
  const statusAtual=statusIrrigacao.chave===chaveIrrigacao ? statusIrrigacao : null;
  const atendeIrrigacao=useCallback((row:{fazenda:string;talhao:string})=>{
    if (!irrigacaoFiltro) return true;
    if (!statusAtual?.talhoes) return false;
    const irrigada=statusAtual.talhoes.has(chaveBiometria(row.fazenda,row.talhao));
    return irrigacaoFiltro==="irrigada" ? irrigada : !irrigada;
  },[irrigacaoFiltro,statusAtual]);
  useEffect(() => {
    let active = true;
    setCamposCarregados(false); setCamposError(""); setCamposPorTalhao(new Map()); setCampo("");
    if (!fim) { setCamposError("Informe uma data final válida para consultar os campos."); return () => { active = false; }; }
    api.indicadoresBiometriaCampos(fim).then((rows) => {
      if (!active) return;
      const map = new Map<string, Set<string>>();
      for (const row of rows) { const key = chaveBiometria(row.fazenda, ""); const values = map.get(key) ?? new Set<string>(); values.add(row.campo); map.set(key, values); }
      setCamposPorTalhao(map); setCamposCarregados(true);
    }).catch((error) => { if (active) setCamposError(error instanceof Error ? error.message : "Não foi possível consultar os campos no Oracle."); });
    return () => { active = false; };
  }, [fim]);
  const [busca, setBusca] = useState(() => filtrosSalvos.busca ?? "");
  const [sortKey, setSortKey] = useState<SortKey>("tch");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [talhaoMode, setTalhaoMode] = useState<TalhaoChartMode>("maiores");
  const [visualizacao, setVisualizacao] = useState<"dashboard" | "analitico">(() => filtrosSalvos.visualizacao === "analitico" ? "analitico" : "dashboard");
  const relatorioRef = useRef<HTMLElement>(null);
  const [imprimindo, setImprimindo] = useState(false);
  const [editingPoint, setEditingPoint] = useState<AnaliseBiometricaPonto | null>(null);
  const [editDraft, setEditDraft] = useState<BioEditDraft | null>(null);
  const [savingPoint, setSavingPoint] = useState(false);
  const [deletingPointId, setDeletingPointId] = useState<string | null>(null);
  const podeEditar = canEditBiometria(authUser?.permissions);

  useEffect(() => {
    try {
      sessionStorage.setItem(BIOMETRIA_FILTERS_STORAGE_KEY, JSON.stringify({
        fazendasSelecionadas, talhao, variedade, folha: idade, inicio, fim, busca, visualizacao, irrigacao:irrigacaoFiltro,
      } satisfies BiometriaFiltrosSalvos));
    } catch {
      // O relatório continua funcionando mesmo quando o navegador bloqueia o armazenamento da sessão.
    }
  }, [fazendasSelecionadas, talhao, variedade, idade, inicio, fim, busca, visualizacao,irrigacaoFiltro]);

  useEffect(() => {
    const preparar = () => flushSync(() => setImprimindo(true));
    const restaurar = () => setImprimindo(false);
    window.addEventListener("beforeprint", preparar);
    window.addEventListener("afterprint", restaurar);
    return () => {
      window.removeEventListener("beforeprint", preparar);
      window.removeEventListener("afterprint", restaurar);
    };
  }, []);

  function imprimirRelatorio(somenteAnalitico = false) {
    const relatorio = relatorioRef.current;
    if (!relatorio) return;
    if (somenteAnalitico) relatorio.setAttribute("data-print-analitico", "true");
    // Atualiza a tabela antes de o navegador criar a prévia de impressão.
    flushSync(() => setImprimindo(true));
    try {
      window.print();
    } finally {
      relatorio.removeAttribute("data-print-analitico");
      setImprimindo(false);
    }
  }

  const fazendaRef = useRef<HTMLCanvasElement>(null);
  const talhaoRef = useRef<HTMLCanvasElement>(null);
  const variedadesRef = useRef<HTMLCanvasElement>(null);
  const faixasTchRef = useRef<HTMLCanvasElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const result = await api.indicadoresAnaliseBiometrica(inicio, fim);
      setData(result);
    } catch (e) {
      setData(null);
      setErr(e instanceof Error ? e.message : "Não foi possível consultar a análise biométrica.");
    } finally {
      setLoading(false);
    }
  }, [inicio, fim]);

  useEffect(() => {
    void load();
  }, [load]);

  useReportAutoRefresh(() => {
    if (!loading) return load();
  });

  const talhoesDisponiveis = useMemo(() => {
    const rows = data?.lancamentos ?? [];
    return [...new Set(rows.filter((row) => !fazendasSelecionadas.length || fazendasSelecionadas.includes(row.fazenda)).map((row) => row.talhao))]
      .filter(Boolean)
      .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b, "pt-BR"));
  }, [data, fazendasSelecionadas]);

  const variedadesDisponiveis = useMemo(() => {
    const rows = data?.lancamentos ?? [];
    return [...new Set(rows
      .filter((row) => !fazendasSelecionadas.length || fazendasSelecionadas.includes(row.fazenda))
      .filter((row) => !talhao || row.talhao === talhao)
      .filter((row) => !inicio || row.data >= inicio)
      .filter((row) => !fim || row.data <= fim)
      .map((row) => String(row.variedade ?? "").trim())
      .filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, "pt-BR", { sensitivity: "base", numeric: true }));
  }, [data, fazendasSelecionadas, talhao, inicio, fim]);

  useEffect(() => {
    if (data && variedade && !variedadesDisponiveis.includes(variedade)) setVariedade("");
  }, [data, variedade, variedadesDisponiveis]);

  const filtered = useMemo(() => {
    const needle = busca.trim().toLowerCase();
    return (data?.registros ?? []).filter((row) => {
      if (!atendeIrrigacao(row)) return false;
      if (!atendeIdade(row)) return false;
      if (fazendasSelecionadas.length && !fazendasSelecionadas.includes(row.fazenda)) return false;
      if (campo && !camposPorTalhao.get(chaveBiometria(row.fazenda, ""))?.has(campo)) return false;
      if (talhao && row.talhao !== talhao) return false;
      if (variedade && String(row.variedade ?? "").trim() !== variedade) return false;
      if (inicio && row.data < inicio) return false;
      if (fim && row.data > fim) return false;
      if (!needle) return true;
      return [row.fazenda, row.fazendaNome, row.fazendaLabel, row.talhao, row.variedade, row.dataLabel].some((value) => String(value ?? "").toLowerCase().includes(needle));
    });
  }, [data, fazendasSelecionadas, talhao, variedade, inicio, fim, busca, campo, camposPorTalhao, atendeIdade,atendeIrrigacao]);

  const sortedRows = useMemo(() => {
    const needle = busca.trim().toLowerCase();
    const rows = (data?.pontos ?? []).filter((row) => {
      if (!atendeIrrigacao(row)) return false;
      if (!atendeIdade(row)) return false;
      if (fazendasSelecionadas.length && !fazendasSelecionadas.includes(row.fazenda)) return false;
      if (campo && !camposPorTalhao.get(chaveBiometria(row.fazenda, ""))?.has(campo)) return false;
      if (talhao && row.talhao !== talhao) return false;
      if (variedade && String(row.variedade ?? "").trim() !== variedade) return false;
      if (inicio && row.data < inicio) return false;
      if (fim && row.data > fim) return false;
      if (!needle) return true;
      return [row.fazenda, row.fazendaNome, row.fazendaLabel, row.talhao, row.ponto, row.pontoDescricao, row.variedade, row.dataLabel].some((value) =>
        String(value ?? "").toLowerCase().includes(needle),
      );
    });
    rows.sort((a, b) => {
      if (imprimindo) {
        const comparar = (av: string, bv: string) => av.localeCompare(bv, "pt-BR", { sensitivity: "base", numeric: true });
        return comparar(a.fazendaNome || a.fazendaLabel, b.fazendaNome || b.fazendaLabel)
          || comparar(a.fazenda, b.fazenda)
          || comparar(a.talhao, b.talhao)
          || comparar(a.data, b.data)
          || comparar(a.ponto, b.ponto);
      }
      const av = a[sortKey];
      const bv = b[sortKey];
      const dir = sortDir === "asc" ? 1 : -1;
      if (typeof av === "number" || typeof bv === "number") return (((av as number | null) ?? -Infinity) - ((bv as number | null) ?? -Infinity)) * dir;
      return String(av ?? "").localeCompare(String(bv ?? ""), "pt-BR", { numeric: true }) * dir;
    });
    return rows;
  }, [data?.pontos, fazendasSelecionadas, talhao, variedade, inicio, fim, busca, sortKey, sortDir, imprimindo, campo, camposPorTalhao, atendeIdade,atendeIrrigacao]);

  const selectedTalhao = useMemo(() => {
    if (!filtered.length) return null;
    const rows = talhao ? filtered.filter((row) => row.talhao === talhao) : filtered;
    if (!rows.length) return null;
    return {
      fazenda: fazendasSelecionadas.length === 1 ? fazendasSelecionadas[0] : rows[0].fazenda,
      fazendaLabel: fazendasSelecionadas.length === 1 ? (rows[0].fazendaLabel ?? fazendasSelecionadas[0]) : (rows[0].fazendaLabel ?? rows[0].fazenda),
      talhao: talhao || rows[0].talhao,
      tamanhoCana: avg(rows.map((row) => row.tamanhoCana)),
      canaPorMetro: avg(rows.map((row) => row.canaPorMetro)),
      tamanhoEntrenos: avg(rows.map((row) => row.tamanhoEntrenos)),
      pesoPorCana: avg(rows.map((row) => row.pesoPorCana)),
      diametro: avg(rows.map((row) => row.diametro)),
      tch: avg(rows.map((row) => row.tch)),
    };
  }, [filtered, fazendasSelecionadas, talhao]);

  const kpis = useMemo(
    () => ({
      tch: weightedTch(filtered),
      fazendas: uniqueCount(filtered.map((row) => row.fazenda)),
      talhoes: uniqueCount(filtered.map((row) => `${row.fazenda}-${row.talhao}`)),
    }),
    [filtered],
  );

  const indicadores = useMemo(
    () => {
      const diametroMedio = avg(filtered.map((row) => row.diametro));
      return [
        ["Tamanho médio da cana", `${fmt(avg(filtered.map((row) => row.tamanhoCana)))} m`],
        ["Cana por metro", fmt(avg(filtered.map((row) => row.canaPorMetro)))],
        ["Tamanho médio dos entrenós", `${fmt(avg(filtered.map((row) => row.tamanhoEntrenos)))} cm`],
        ["Peso médio por cana", `${fmt(avg(filtered.map((row) => row.pesoPorCana)))} kg`],
        ["Diâmetro médio", `${fmt(diametroMedio == null ? null : diametroMedio * 10)} mm`],
        ["TCH estimado", fmt(kpis.tch)],
      ];
    },
    [filtered, kpis.tch],
  );

  const fazendaConfig = useMemo<ChartConfiguration | null>(() => {
    const rows = fazendaWeightedRows(filtered);
    if (!rows.length) return null;
    return {
      type: "bar",
      data: { labels: rows.map((row) => row.label), datasets: [{ label: "TCH médio", data: rows.map((row) => row.value), backgroundColor: "#2f8f56", borderRadius: 6 }] },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            titleFont: { size: 13, weight: "bold" },
            bodyFont: { size: 12 },
            callbacks: {
              label: (item) => {
                const row = rows[item.dataIndex];
                if (!row) return `TCH: ${fmt(Number(item.raw), 1)} t/ha`;
                return [
                  `TCH: ${fmt(row.value, 1)} t/ha`,
                  row.areaHa != null ? `Área ponderada: ${fmt(row.areaHa, 2)} ha` : "Sem área: média simples",
                  `Talhões: ${row.talhoes}`,
                ];
              },
            },
          },
          datalabels: {
            anchor: "end",
            align: "left",
            clamp: true,
            formatter: (v) => `${fmt(Number(v), 1)} t/ha`,
            color: "#fff",
            textShadowColor: "rgba(0,0,0,.45)",
            textShadowBlur: 3,
            font: { weight: "bold", size: 12 },
          },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: "rgba(32,54,42,.12)" }, ticks: { color: "#405447", font: { size: 12 } } },
          y: { grid: { display: false }, ticks: { color: "#20362a", font: { size: 12, weight: "bold" } } },
        },
      },
    };
  }, [filtered]);

  const talhaoConfig = useMemo<ChartConfiguration | null>(() => {
    const rows = talhaoChartRows(filtered, fazendasSelecionadas, talhaoMode);
    if (!rows.length) return null;
    return {
      type: "bar",
      data: { labels: rows.map((row) => row.label), datasets: [{ label: "TCH médio", data: rows.map((row) => row.value), backgroundColor: rows.map((row) => row.value >= 95 ? "#23834d" : row.value >= 80 ? "#d59b22" : "#c94b37"), borderRadius: 6 }] },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            titleFont: { size: 13, weight: "bold" },
            bodyFont: { size: 12 },
            callbacks: {
              title: (items) => {
                const index = items[0]?.dataIndex ?? 0;
                return rows[index]?.label ?? "";
              },
              label: (item) => {
                const row = rows[item.dataIndex];
                if (!row) return "";
                return [`Fazenda: ${row.fazenda}`, `Talhão: ${row.talhao}`, `Área: ${row.areaHa != null && row.areaHa > 0 ? `${fmt(row.areaHa, 2)} ha` : "Sem área cadastrada"}`, `TCH: ${fmt(row.value, 1)} t/ha`, row.dataAnalise ? `Data da análise: ${row.dataAnalise}` : ""].filter(Boolean);
              },
            },
          },
          datalabels: {
            labels: {
              tch: {
                anchor: "end",
                align: "right",
                formatter: (v) => `${fmt(Number(v), 1)} t/ha`,
                color: "#1c2e24",
                font: { weight: "bold", size: 12 },
              },
              area: {
                anchor: "start",
                align: "right",
                clamp: true,
                formatter: (_v, context) => {
                  const area = rows[context.dataIndex]?.areaHa;
                  return area != null && area > 0 ? `${fmt(area, 2)} ha` : "Sem área";
                },
                color: "#fff",
                textShadowColor: "rgba(0,0,0,.45)",
                textShadowBlur: 3,
                font: { weight: "bold", size: 12 },
              },
            },
          },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: "rgba(32,54,42,.12)" }, ticks: { color: "#405447", font: { size: 12 } } },
          y: {
            grid: { display: false },
            ticks: { autoSkip: false, color: "#20362a", padding: 6, font: { size: 12, weight: "bold" } },
            title: { display: true, text: "Talhões", color: "#234130", font: { weight: "bold", size: 13 } },
          },
        },
      },
    };
  }, [filtered, fazendasSelecionadas, talhaoMode]);

  const evolucaoConfig = useMemo<ChartConfiguration | null>(() => {
    const map = new Map<string, number[]>();
    for (const row of filtered) {
      if (row.tch == null) continue;
      const values = map.get(row.data) ?? [];
      values.push(row.tch);
      map.set(row.data, values);
    }
    const rows = [...map.entries()].map(([label, values]) => ({ label, value: avg(values) ?? 0 })).sort((a, b) => a.label.localeCompare(b.label));
    if (!rows.length) return null;
    return {
      type: "line",
      data: { labels: rows.map((row) => dateLabel(row.label)), datasets: [{ label: "TCH estimado", data: rows.map((row) => row.value), borderColor: "#1f6f46", backgroundColor: "rgba(47,143,86,.16)", pointBackgroundColor: "#1f6f46", pointRadius: 4, tension: 0.32, fill: true }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, datalabels: { display: false } }, scales: { y: { beginAtZero: true, grid: { color: "rgba(32,54,42,.12)" } }, x: { grid: { display: false } } } },
    };
  }, [filtered]);

  const variedadesConfig = useMemo<ChartConfiguration | null>(() => {
    const grupos = new Map<string, Map<string, { valores: number[]; area: number | null }>>();
    for (const row of filtered) {
      const variedade = row.variedade?.trim().toUpperCase();
      if (!variedade || row.tch == null || !Number.isFinite(row.tch)) continue;
      const talhoes = grupos.get(variedade) ?? new Map<string, { valores: number[]; area: number | null }>();
      const chave = `${row.fazenda}|${row.talhao}`;
      const talhao = talhoes.get(chave) ?? { valores: [], area: null };
      talhao.valores.push(row.tch);
      if (!(talhao.area != null && talhao.area > 0) && row.areaHa != null && Number.isFinite(row.areaHa) && row.areaHa > 0) talhao.area = row.areaHa;
      talhoes.set(chave, talhao);
      grupos.set(variedade, talhoes);
    }
    const rows = [...grupos].map(([label, talhoes]) => {
      const itens = [...talhoes.values()].map((item) => ({ ...item, tch: avg(item.valores) ?? 0 }));
      const comArea = itens.filter((item) => item.area != null && item.area > 0);
      const area = comArea.reduce((sum, item) => sum + (item.area ?? 0), 0);
      return {
        label,
        value: area > 0 ? comArea.reduce((sum, item) => sum + item.tch * (item.area ?? 0), 0) / area : avg(itens.map((item) => item.tch)) ?? 0,
        quantidade: itens.reduce((sum, item) => sum + item.valores.length, 0),
        area,
        semArea: itens.length - comArea.length,
      };
    }).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
    if (!rows.length) return null;
    return {
      type: "bar",
      data: {
        labels: rows.map((row) => row.label),
        datasets: [{ label: "TCH médio (t/ha)", data: rows.map((row) => row.value), backgroundColor: "#348b82", borderRadius: 6 }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { right: 70 } },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (item) => {
            const row = rows[item.dataIndex];
            return [`TCH médio: ${fmt(row.value, 1)} t/ha`, `Análises com TCH: ${fmtInt(row.quantidade)}`, row.area > 0 ? `Área ponderada: ${fmt(row.area, 2)} ha` : "Sem área: média simples dos talhões", ...(row.area > 0 && row.semArea ? [`Talhões sem área excluídos: ${fmtInt(row.semArea)}`] : [])];
          } } },
          datalabels: { anchor: "end", align: "right", formatter: (v) => `${fmt(Number(v), 1)} t/ha`, color: "#234130", font: { weight: "bold" } },
        },
        scales: {
          x: { beginAtZero: true, title: { display: true, text: "TCH médio (t/ha)" }, grid: { color: "rgba(32,54,42,.12)" } },
          y: { grid: { display: false }, ticks: { autoSkip: false } },
        },
      },
    };
  }, [filtered]);

  const faixasTchConfig = useMemo<ChartConfiguration | null>(() => {
    const fazendas = fazendaWeightedRows(filtered).filter((row) => Number.isFinite(row.value) && row.value >= 0);
    if (!fazendas.length) return null;
    const limites = [50, 60, 70, 80, 90, 100, Infinity];
    const labels = ["0–50", "51–60", "61–70", "71–80", "81–90", "91–100", "Acima de 100"];
    const quantidades = limites.map(() => 0);
    for (const fazenda of fazendas) {
      quantidades[limites.findIndex((limite) => fazenda.value <= limite)] += 1;
    }
    const total = fazendas.length;
    return {
      type: "pie",
      data: {
        labels,
        datasets: [{
          label: "Fazendas",
          data: quantidades,
          backgroundColor: ["#c94b37", "#db773b", "#e2a33b", "#d8c64a", "#8caf4d", "#348b56", "#348b82"],
          borderColor: "#fff",
          borderWidth: 2,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom" },
          tooltip: { callbacks: { label: (item) => {
            const quantidade = Number(item.raw);
            return `${item.label} t/ha: ${fmtInt(quantidade)} fazenda(s) (${fmt(quantidade / total * 100, 1)}%)`;
          } } },
          datalabels: {
            display: (context) => Number(context.dataset.data[context.dataIndex]) > 0,
            formatter: (value) => `${fmt(Number(value) / total * 100, 1)}%`,
            color: "#fff",
            textStrokeColor: "rgba(0,0,0,.5)",
            textStrokeWidth: 2,
            font: { weight: "bold" },
          },
        },
      },
    };
  }, [filtered]);

  useChart(faixasTchRef, faixasTchConfig);
  useChart(variedadesRef, variedadesConfig);
  useChart(fazendaRef, fazendaConfig);
  useChart(talhaoRef, talhaoConfig);

  function order(key: SortKey) {
    if (sortKey === key) setSortDir((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "fazenda" || key === "talhao" || key === "data" || key === "ponto" ? "asc" : "desc");
    }
  }

  async function salvarPonto() {
    if (!editingPoint || !editDraft) return;
    const numberValue = (value: string) => {
      const parsed = Number(value.replace(",", ".").trim());
      return value.trim() === "" || !Number.isFinite(parsed) ? null : parsed;
    };
    try {
      setSavingPoint(true);
      setErr(null);
      await api.indicadoresAnaliseBiometricaPontoSave({
        original: { data: editingPoint.data, fazenda: editingPoint.fazenda, talhao: editingPoint.talhao, ponto: editingPoint.ponto },
        ponto: { data: editDraft.data, fazenda: editDraft.fazenda, talhao: editDraft.talhao, ponto: editDraft.ponto || "Sem ponto", variedade: editDraft.variedade || null },
        valores: {
          tamanhoCana: numberValue(editDraft.tamanhoCana), canaPorMetro: numberValue(editDraft.canaPorMetro),
          tamanhoEntrenos: numberValue(editDraft.tamanhoEntrenos), pesoPorCana: numberValue(editDraft.pesoPorCana),
          diametro: numberValue(editDraft.diametro), tch: numberValue(editDraft.tch),
        },
      });
      setEditingPoint(null);
      setEditDraft(null);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Não foi possível alterar o ponto biométrico.");
    } finally {
      setSavingPoint(false);
    }
  }

  async function excluirPonto(row: AnaliseBiometricaPonto) {
    if (!window.confirm(`Excluir o ${row.pontoDescricao} de ${row.fazendaLabel}, talhão ${row.talhao}? Esta ação remove os lançamentos locais deste ponto.`)) return;
    try {
      setDeletingPointId(row.id);
      setErr(null);
      await api.indicadoresAnaliseBiometricaPontoDelete({ data: row.data, fazenda: row.fazenda, talhao: row.talhao, ponto: row.ponto });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Não foi possível excluir o ponto biométrico.");
    } finally {
      setDeletingPointId(null);
    }
  }

  const tchClass = classificarTch(selectedTalhao?.tch);

  return (
    <section ref={relatorioRef} className={`bio-root print-report-intro${visualizacao === "analitico" ? " bio-root--analitico" : ""}`}>
      <header className="bio-hero">
        <img className="bio-print-logo" src="/elejota-agro-logo.png" alt="Elejota Agro" />
        <div>
          <span>Análise biométrica</span>
          <h2>Relatório de Análise Biométrica de Cana-de-Açúcar</h2>
          <p>Produtividade estimada por fazenda e talhão, com leitura das características biométricas ligadas ao TCH.</p>
        </div>
        <div className="bio-hero-actions no-print">
          <button className="btn" type="button" onClick={() => void load()} disabled={loading}>
            {loading ? "Atualizando..." : "Atualizar"}
          </button>
          {data ? <button type="button" className="btn" onClick={() => imprimirRelatorio()}>Imprimir</button> : null}
        </div>
      </header>

      <nav className="bio-view-tabs no-print" aria-label="Visualização da análise biométrica">
        <button type="button" className={visualizacao === "dashboard" ? "is-active" : ""} aria-pressed={visualizacao === "dashboard"} onClick={() => setVisualizacao("dashboard")}>Dashboard</button>
        <button type="button" className={visualizacao === "analitico" ? "is-active" : ""} aria-pressed={visualizacao === "analitico"} onClick={() => setVisualizacao("analitico")}>Relatório analítico</button>
      </nav>

      <form className="bio-filters no-print" onSubmit={(e) => e.preventDefault()}>
        <label className="bio-farm-filter">Fazendas
          <button type="button" className="bio-farm-filter-trigger" aria-expanded={farmDropdownOpen} onClick={() => setFarmDropdownOpen((open) => !open)}>{fazendasSelecionadas.length ? `${fazendasSelecionadas.length} fazenda(s) selecionada(s)` : "Todas as fazendas"}<span aria-hidden="true">⌄</span></button>
          {farmDropdownOpen ? <div className="bio-farm-filter-menu">
            <div className="bio-farm-filter-actions"><button type="button" onClick={() => { setFazendasSelecionadas([]); setTalhao(""); }}>Todas</button><button type="button" onClick={() => { setFazendasSelecionadas(data?.fazendas.map((row) => row.codigo) ?? []); setTalhao(""); }}>Marcar todas</button></div>
            <div className="bio-farm-filter-options">{data?.fazendas.map((row) => <label key={row.codigo}><input type="checkbox" checked={fazendasSelecionadas.includes(row.codigo)} onChange={(event) => { setFazendasSelecionadas((current) => event.target.checked ? [...new Set([...current, row.codigo])] : current.filter((codigo) => codigo !== row.codigo)); setTalhao(""); }} />{row.label}</label>)}</div>
          </div> : null}
        </label>
        <label>Talhão<select value={talhao} onChange={(e) => setTalhao(e.target.value)}><option value="">Todos</option>{talhoesDisponiveis.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Variedade<select value={variedade} onChange={(e) => setVariedade(e.target.value)}><option value="">Todas</option>{variedadesDisponiveis.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Campo<select value={campo} onChange={(e) => setCampo(e.target.value)} disabled={!camposCarregados}><option value="">{camposError ? "Campos indisponíveis" : camposCarregados ? "Todos" : "Carregando…"}</option>{camposDisponiveis.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>Condição de irrigação
          <select value={irrigacaoFiltro} onChange={e=>setIrrigacaoFiltro(e.target.value as FiltroIrrigacao)}
            title="Classificação pelos apontamentos de irrigação no período e na safra selecionados">
            <option value="">Todas as áreas</option>
            <option value="irrigada">Áreas irrigadas</option>
            <option value="sem-registro">Áreas sem irrigação registrada</option>
          </select>
        </label>
        <label>Idade do canavial (folha)
          <select value={idade} onChange={e => setIdade(e.target.value)} disabled={!idades} title={`Estágio de colheita do talhão na safra ${safra?.code ?? ""}`}>
            <option value="">{erroIdade ? "Idades indisponíveis" : !safra?.code ? "Selecione a safra" : idades ? "Todas" : "Carregando…"}</option>
            {opcoesIdade.map(v => <option key={v} value={v}>{idadeLabel(v)}</option>)}
          </select>
        </label>
        <label>Data inicial<input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label>
        <label>Data final<input type="date" value={fim} onChange={(e) => setFim(e.target.value)} /></label>
        <label>Pesquisar<input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Fazenda, talhão, variedade..." /></label>
      </form>
      <ConsultaProgressBar active={loading} label="Consultando análise biométrica..." className="consulta-progress--compact" />
      {err ? <p className="lead bio-error">{err}</p> : null}
      {irrigacaoFiltro && (!safra?.code || !inicio || !fim || inicio>fim)
        ? <p role="status">Selecione uma safra e um período válido para filtrar a irrigação.</p>
        : irrigacaoFiltro && statusAtual?.erro
          ? <p role="alert" className="lead bio-error">Não foi possível consultar os apontamentos de irrigação.</p>
          : irrigacaoFiltro && !statusAtual?.talhoes ? <p role="status">Consultando irrigação…</p> : null}
      {mapaError ? <p className="lead bio-error">{mapaError}</p> : null}
      {camposError ? <p className="lead bio-error">Não foi possível carregar os campos do Oracle: {camposError}</p> : camposCarregados && !camposDisponiveis.length ? <p className="lead">Nenhum campo do Oracle corresponde às análises das fazendas selecionadas.</p> : null}

      {data ? (
        <>
          <div className="bio-dashboard-content">
          <OperacoesBiometria rows={filtered} inicio={inicio} fim={fim} revisao={data.atualizadoEm}
            kpisIniciais={<>
              <Kpi label="TCH médio estimado" value={fmt(kpis.tch)} hint="Ponderado por área: Σ(TCH do talhão × ha) ÷ Σ ha" />
              <Kpi label="Fazendas analisadas" value={fmtInt(kpis.fazendas)} />
              <Kpi label="Talhões analisados" value={fmtInt(kpis.talhoes)} />
            </>}>
          <div className="bio-grid">
            <ChartCard
              title="TCH por Fazenda"
              className="bio-fazenda-card"
              info="Calcula o TCH da fazenda por média ponderada pela área dos talhões: para cada talhão, TCH médio do talhão × área do talhão; depois soma os resultados e divide pela soma das áreas. Se a área do talhão não estiver disponível, usa média simples como fallback."
            >
              {fazendaConfig ? (
                <div className="bio-chart-scroll">
                  <div className="bio-fazenda-chart" style={{ height: Math.max(260, (fazendaConfig.data.labels?.length ?? 0) * 34 + 40) }}>
                    <canvas ref={fazendaRef} />
                  </div>
                </div>
              ) : <p className="lead">Sem dados de TCH.</p>}
            </ChartCard>
            <ChartCard
              title="TCH por Fazenda e Talhão"
              info="Mostra a média do TCH por combinação de fazenda e talhão, evitando misturar talhões com o mesmo número em fazendas diferentes. Com uma fazenda filtrada, o rótulo mostra somente o talhão."
            >
              <div className="bio-chart-mode no-print" aria-label="Modo do gráfico TCH por Fazenda e Talhão">
                {[
                  ["maiores", "Maiores TCH"],
                  ["menores", "Menores TCH"],
                  ["todos", "Todos"],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={talhaoMode === key ? "is-active" : ""}
                    onClick={() => setTalhaoMode(key as TalhaoChartMode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {talhaoConfig ? (
                <div className="bio-chart-scroll">
                  <div className="bio-talhao-chart" style={{ position: "relative", height: Math.max(340, (talhaoConfig.data.labels?.length ?? 0) * 36 + 80) }}>
                    <canvas ref={talhaoRef} />
                  </div>
                </div>
              ) : <p className="lead">Selecione uma fazenda ou consulte registros com TCH.</p>}
            </ChartCard>
            <ChartCard
              title="Mapa de TCH por talhão"
              info="Mostra os talhões com análises nos filtros selecionados. A cor representa a média do TCH das análises do talhão; passe o mouse para consultar o valor."
            >
              <MapaBiometria rows={filtered} geojson={mapaGeojson} error={mapaError} />
            </ChartCard>
            <ChartCard
              title="Comparativo das variedades"
              info="Compara o TCH médio de cada variedade ponderado pela área: calcula a média das análises de cada talhão e pondera pela área do talhão. Talhões sem área são excluídos quando há área disponível; se nenhum tiver área, usa a média simples dos talhões. Respeita os filtros da aba."
            >
              {variedadesConfig ? (
                <div className="bio-chart-scroll">
                  <div className="bio-variedades-chart" style={{ position: "relative", height: Math.max(280, (variedadesConfig.data.labels?.length ?? 0) * 36 + 60), flexShrink: 0 }}>
                    <canvas ref={variedadesRef} role="img" aria-label="Comparativo do TCH médio por variedade" />
                  </div>
                </div>
              ) : <p className="lead">Sem variedades com TCH no período e filtros selecionados.</p>}
            </ChartCard>
            <ChartCard
              title="Fazendas por faixa de TCH (%)"
              info="Cada fazenda é contada uma única vez, usando o mesmo TCH ponderado por área do gráfico TCH por Fazenda. Os percentuais consideram as fazendas com TCH válido nos filtros atuais. As faixas são contínuas: 0 a 50; acima de 50 até 60; acima de 60 até 70; e assim por diante, sem arredondar o TCH. Valores acima de 100 têm uma faixa própria. Passe o mouse para ver a quantidade de fazendas."
            >
              {faixasTchConfig ? <canvas ref={faixasTchRef} role="img" aria-label="Percentual de fazendas por faixa de TCH" /> : <p className="lead">Sem fazendas com TCH válido nos filtros selecionados.</p>}
            </ChartCard>
            <section className="bio-indicators">
              <h3>Indicadores biométricos</h3>
              <div>{indicadores.map(([label, value]) => <p key={label}><span>{label}</span><strong>{value}</strong></p>)}</div>
            </section>
          </div>

          {selectedTalhao ? (
            <section className="bio-talhao">
              <div className="bio-talhao-context">
                <span className="bio-talhao-eyebrow">Resumo do talhão selecionado</span>
                <p className="bio-talhao-title">
                  <strong>FAZENDA:</strong> {selectedTalhao.fazendaLabel}
                  <InfoButton text="Classificação do TCH estimado: TCH maior ou igual a 95 t/ha = Alta produtividade; TCH de 80 a 94,9 t/ha = Produtividade média; TCH menor que 80 t/ha = Atenção produtiva; sem valor de TCH = Sem TCH." />
                </p>
                <p><strong>TALHÃO:</strong> {selectedTalhao.talhao}</p>
                <p><strong>TCH ESTIMADO:</strong> {fmt(selectedTalhao.tch)}</p>
              </div>
              <div className="bio-talhao-card bio-talhao-status-card">
                <span>Classificação</span>
                <strong className={`bio-tch-badge is-${tchClass.tone}`}>{tchClass.label}</strong>
              </div>
              {[
                ["Tamanho da cana", `${fmt(selectedTalhao.tamanhoCana)} m`],
                ["Cana por metro", fmt(selectedTalhao.canaPorMetro)],
                ["Tamanho de entrenós", `${fmt(selectedTalhao.tamanhoEntrenos)} cm`],
                ["Peso por cana", `${fmt(selectedTalhao.pesoPorCana)} kg`],
                ["Diâmetro", `${fmt(selectedTalhao.diametro)} mm`],
              ].map(([label, value]) => (
                <div className="bio-talhao-card" key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </section>
          ) : null}
          </OperacoesBiometria>
          </div>

          <section className="bio-table-section" hidden={visualizacao !== "analitico"}>
            <div className="bio-table-head">
              <h3>Tabela detalhada — Relatório analítico</h3>
              <span>{fmtInt(sortedRows.length)} registro(s)</span>
              <button type="button" className="btn no-print" onClick={() => imprimirRelatorio(true)} disabled={loading || !sortedRows.length}>Imprimir relatório analítico</button>
            </div>
            <p className="bio-report-context">
              <strong>Período:</strong> {dateLabel(inicio)} a {dateLabel(fim)}
              {" · "}<strong>Fazendas:</strong> {fazendasSelecionadas.length ? data.fazendas.filter((item) => fazendasSelecionadas.includes(item.codigo)).map((item) => item.label).join(", ") : "Todas"}
              {" · "}<strong>Talhão:</strong> {talhao || "Todos"}
              {" · "}<strong>Variedade:</strong> {variedade || "Todas"}
              {idade && idades ? <> · <strong>Idade do canavial (folha):</strong> {idadeLabel(idade)} (safra {safra?.code})</> : null}
              {busca.trim() ? <> · <strong>Pesquisa:</strong> {busca.trim()}</> : null}
              {campo ? <> · <strong>Campo:</strong> {campo}</> : null}
              {irrigacaoFiltro ? <> · <strong>Irrigação:</strong> {irrigacaoFiltro==="irrigada"?"Áreas irrigadas":"Sem irrigação registrada"}</> : null}
            </p>
            <div className="table-wrap bio-table-wrap">
              <table className="data bio-table">
                <thead><tr>{[["fazenda","Fazenda"],["talhao","Talhão"],["data","Data"],["ponto","Ponto"],["variedade","Variedade"],["tamanhoCana","Altura"],["canaPorMetro","População"],["tamanhoEntrenos","Entrenós (cm)"],["pesoPorCana","Peso/cana (kg)"],["diametro","Diâmetro (cm)"],["tch","TCH"]].map(([key,label]) => <th key={key} className={key === "fazenda" || key === "variedade" ? "left" : "num"} aria-sort={(imprimindo ? "fazenda" : sortKey) === key ? (imprimindo || sortDir === "asc" ? "ascending" : "descending") : "none"}><button type="button" onClick={() => order(key as SortKey)}>{label}{(imprimindo ? "fazenda" : sortKey) === key ? (imprimindo || sortDir === "asc" ? " ↑" : " ↓") : ""}</button></th>)}<th>Espaçamento</th>{podeEditar ? <th className="no-print">Ações</th> : null}</tr></thead>
                <tbody>
                  {sortedRows.map((row) => (
                    <tr key={row.id}>
                      <td className="left">{row.fazendaLabel}</td>
                      <td className="num">{row.talhao}</td>
                      <td className="num">{dateLabel(row.data)}</td>
                      <td className="num">{row.pontoDescricao}</td>
                      <td className="left">{row.variedade || "-"}</td>
                      <td className="num">{fmt(row.tamanhoCana)}</td>
                      <td className="num">{fmt(row.canaPorMetro)}</td>
                      <td className="num">{fmt(row.tamanhoEntrenos)}</td>
                      <td className="num">{fmt(row.pesoPorCana)}</td>
                      <td className="num">{fmt(row.diametro)}</td>
                      <td className="num"><strong>{fmt(row.tch)}</strong></td>
                      <td title="Identificado pela comparação do TCH com os cálculos de linha simples e dupla">{row.espacamento === "simples" ? "Simples" : row.espacamento === "dupla" ? "Duplo" : row.espacamento === "divergente" ? "Divergente" : "Não identificado"}</td>
                      {podeEditar ? <td className="bio-edit-cell no-print"><button type="button" className="bio-edit-btn" title="Editar ponto biométrico" aria-label={`Editar ponto ${row.pontoDescricao}`} disabled={deletingPointId === row.id} onClick={() => { setEditingPoint(row); setEditDraft(draftFromPoint(row)); }}>✎</button><button type="button" className="bio-delete-btn" title="Excluir ponto biométrico" aria-label={`Excluir ponto ${row.pontoDescricao}`} disabled={deletingPointId === row.id} onClick={() => void excluirPonto(row)}>{deletingPointId === row.id ? "…" : "×"}</button></td> : null}
                    </tr>
                  ))}
                  {!sortedRows.length ? <tr><td colSpan={podeEditar ? 13 : 12}>Nenhum ponto de análise encontrado para os filtros selecionados.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </section>
          {editingPoint && editDraft ? <div className="bio-edit-backdrop no-print" role="presentation">
            <form className="bio-edit-dialog" onSubmit={(event) => { event.preventDefault(); void salvarPonto(); }}>
              <header><div><span>ANÁLISE BIOMÉTRICA</span><h3>Editar ponto</h3></div><button type="button" aria-label="Fechar" onClick={() => { if (!savingPoint) { setEditingPoint(null); setEditDraft(null); } }}>×</button></header>
              <p>As alterações são gravadas no banco local e recalculam o relatório analítico.</p>
              <div className="bio-edit-grid">
                {[["data", "Data", "date"], ["fazenda", "Código da fazenda", "text"], ["talhao", "Talhão", "text"], ["ponto", "Ponto", "text"], ["variedade", "Variedade", "text"], ["tamanhoCana", "Altura (m)", "number"], ["canaPorMetro", "População", "number"], ["tamanhoEntrenos", "Entrenós (cm)", "number"], ["pesoPorCana", "Peso/cana (kg)", "number"], ["diametro", "Diâmetro (cm)", "number"], ["tch", "TCH", "number"]].map(([key, label, type]) => <label key={key}>{label}<input type={type} step={type === "number" ? "any" : undefined} value={editDraft[key as keyof BioEditDraft]} onChange={(event) => setEditDraft((current) => current ? { ...current, [key]: event.target.value } : current)} /></label>)}
              </div>
              <footer><button type="button" className="btn" disabled={savingPoint} onClick={() => { setEditingPoint(null); setEditDraft(null); }}>Cancelar</button><button type="submit" className="btn primary" disabled={savingPoint}>{savingPoint ? "Salvando…" : "Salvar alterações"}</button></footer>
            </form>
          </div> : null}
        </>
      ) : null}
    </section>
  );
}
