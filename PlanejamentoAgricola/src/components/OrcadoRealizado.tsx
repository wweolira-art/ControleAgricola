import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ConsultaProgressBar } from "./ConsultaProgressBar";
import { api, type CompareRow, type DashboardData, type OrcadoRealizadoData } from "../api";
import { formatBRL, formatNum, formatQty } from "../lib/format";
import {
  aggregateCompare,
  buildCompareActivityByCategory,
  hasCompareAmount,
  usedAssociatedActivities,
  usedCostCenters,
} from "../lib/reportAggregate";
import { centerMatchesNegocios, negocioOptions } from "../lib/costCenterGroups";
import { costPlanningTab, useApp } from "../store";
import { ReportFilter } from "./SubprocessFilter";
import { CustoDashboard } from "./CustoDashboard";
import { ConsultaRateio } from "./custo/ConsultaRateio";
import { CustoColheitaPanel } from "./custo/CustoColheitaPanel";
import { EstagioProducaoPanel } from "./custo/EstagioProducaoPanel";
import { PrintButton } from "./PrintButton";
import { custoPorTonelada, moagemRealizadaPorCentros, toneladasNoPeriodo } from "../lib/custo-tonelada";
import { imprimirPlanejamentoCusto } from "../lib/imprimir-planejamento-custo";

type MainTab = "comparativo" | "custo" | "estagio" | "colheita" | "consultaRateio";

type View = "costCenter" | "category" | "activity" | "costObject" | "safra";
type Metric = "comparativo" | "orcado" | "realizado" | "variacao" | "resumo";

const VIEWS: { id: View; label: string }[] = [
  { id: "costCenter", label: "Centro de custo" },
  { id: "category", label: "Categoria" },
  { id: "activity", label: "Atividade" },
  { id: "costObject", label: "Objeto de custo" },
  { id: "safra", label: "Safra" },
];

const METRICS: { id: Metric; label: string }[] = [
  { id: "comparativo", label: "Comparativo" },
  { id: "orcado", label: "Orçado" },
  { id: "realizado", label: "Realizado" },
  { id: "variacao", label: "Variação" },
  { id: "resumo", label: "Resumo" },
];

const MAIN_TABS: { id: MainTab; label: string }[] = [
  { id: "comparativo", label: "Comparativo orçado x realizado" },
  { id: "custo", label: "Rateio de custo" },
  { id: "estagio", label: "Estágio de produção" },
  { id: "colheita", label: "Custo colheita" },
  { id: "consultaRateio", label: "Consulta rateio" },
];

function safraAnomesRange(code: string, label: string) {
  const match = code.match(/^(\d{2})\//);
  const yy = match ? Number(match[1]) : 25;
  const startYear = yy >= 70 ? 1900 + yy : 2000 + yy;
  return {
    from: startYear * 100 + 9,
    to: (startYear + 1) * 100 + 8,
    label,
  };
}

const varClass = (n: number) => (n > 0 ? "var-over" : n < 0 ? "var-under" : "");

function VarIcon({ delta }: { delta: number }) {
  if (delta > 0) {
    return (
      <span className="var-icon var-over" title="Acima do orçado" aria-label="Acima do orçado">
        ▲
      </span>
    );
  }
  if (delta < 0) {
    return (
      <span className="var-icon var-under" title="Abaixo do orçado" aria-label="Abaixo do orçado">
        ▼
      </span>
    );
  }
  return null;
}

function CmpAmount({ delta, children }: { delta: number; children: ReactNode }) {
  return (
    <span className="var-value">
      <VarIcon delta={delta} />
      {children}
    </span>
  );
}

const formatPct = (orcado: number, realizado: number) => {
  if (!orcado) return "—";
  return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(
    ((realizado - orcado) / Math.abs(orcado)) * 100,
  ) + "%";
};

const formatRate = (amount: number, qty: number) => {
  if (!(qty > 0) || !amount) return "—";
  return formatBRL(amount / qty);
};

const formatNonZeroNum = (n: number) => (Math.abs(n) > 0.004 ? formatNum(n) : "—");
const formatNonZeroBRL = (n: number) => (Math.abs(n) > 0.004 ? formatBRL(n) : "—");

function toggleKey(list: string[], key: string) {
  return list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
}

function cellValue(row: CompareRow, index: number, metric: Metric) {
  if (metric === "orcado") return row.orcado[index] ?? 0;
  if (metric === "realizado") return row.realizado[index] ?? 0;
  return row.variacao[index] ?? 0;
}

function isAnnualOrcado(row: Pick<CompareRow, "orcadoAnnualOnly">) {
  return Boolean(row.orcadoAnnualOnly);
}

function totalsFromRows(rows: CompareRow[], months: string[]) {
  const orcado = months.map((_, i) => rows.reduce((sum, row) => sum + (row.orcado[i] ?? 0), 0));
  const realizado = months.map((_, i) => rows.reduce((sum, row) => sum + (row.realizado[i] ?? 0), 0));
  const variacao = orcado.map((value, i) => (realizado[i] ?? 0) - value);
  const totalOrcado = rows.reduce((sum, row) => sum + row.orcadoTotal, 0);
  const totalRealizado = rows.reduce((sum, row) => sum + row.realizadoTotal, 0);
  return {
    totals: { orcado, realizado, variacao },
    totalOrcado,
    totalRealizado,
    totalVariacao: totalRealizado - totalOrcado,
  };
}

/** Soma grupos de gasto de vários centros, preservando a hierarquia categoria → empenho. */
function mergeCompareRows(rows: CompareRow[]): CompareRow[] {
  const merged = new Map<string, CompareRow>();
  for (const row of rows) {
    const current = merged.get(row.key) ?? {
      ...row,
      orcado: Array.from({ length: row.orcado.length }, () => 0),
      realizado: Array.from({ length: row.realizado.length }, () => 0),
      variacao: Array.from({ length: row.variacao.length }, () => 0),
      orcadoTotal: 0,
      realizadoTotal: 0,
      variacaoTotal: 0,
      sources: [],
    };
    current.orcado = current.orcado.map((value, index) => value + (row.orcado[index] ?? 0));
    current.realizado = current.realizado.map((value, index) => value + (row.realizado[index] ?? 0));
    current.variacao = current.orcado.map((value, index) => (current.realizado[index] ?? 0) - value);
    current.orcadoTotal = current.orcado.reduce((sum, value) => sum + value, 0);
    current.realizadoTotal = current.realizado.reduce((sum, value) => sum + value, 0);
    current.variacaoTotal = current.realizadoTotal - current.orcadoTotal;
    current.sources = mergeCompareRows([...(current.sources ?? []), ...(row.sources ?? [])]);
    merged.set(row.key, current);
  }
  return [...merged.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

function hasVisibleCompareValue(row: CompareRow) {
  const visible = (value: number | null | undefined) => Number.isFinite(value) && Math.abs(Number(value)) >= 0.5;
  return (
    visible(row.orcadoTotal) ||
    visible(row.realizadoTotal) ||
    (row.orcado ?? []).some(visible) ||
    (row.realizado ?? []).some(visible)
  );
}

function SummaryCells({
  row,
  unitsOrcado,
  unitsRealizado,
  tons,
}: {
  row: Pick<CompareRow, "orcadoTotal" | "realizadoTotal" | "origin" | "tons">;
  unitsOrcado: number;
  unitsRealizado: number;
  tons: number;
}) {
  const rowTons = row.tons != null ? row.tons : tons;
  if (row.origin) {
    return (
      <>
        <td>—</td>
        <td>{formatBRL(row.realizadoTotal)}</td>
        <td>—</td>
        <td>{formatRate(row.realizadoTotal, unitsRealizado)}</td>
        <td>—</td>
        <td>{formatRate(row.realizadoTotal, rowTons)}</td>
      </>
    );
  }
  return (
    <>
      <td className="num orcado-col">{formatBRL(row.orcadoTotal)}</td>
      <td>
        <CmpAmount delta={row.realizadoTotal - row.orcadoTotal}>{formatBRL(row.realizadoTotal)}</CmpAmount>
      </td>
      <td className="num orcado-col">{formatRate(row.orcadoTotal, unitsOrcado)}</td>
      <td>{formatRate(row.realizadoTotal, unitsRealizado)}</td>
      <td className="num orcado-col">{formatRate(row.orcadoTotal, rowTons)}</td>
      <td>{formatRate(row.realizadoTotal, rowTons)}</td>
    </>
  );
}

function CompareCells({
  row,
  months,
  monthIndexes,
  metric,
}: {
  row: CompareRow;
  months: string[];
  monthIndexes?: number[];
  metric: Metric;
}) {
  const indexes = monthIndexes ?? months.map((_, index) => index);
  const totalOrcado = monthIndexes ? indexes.reduce((sum, index) => sum + (row.orcado[index] ?? 0), 0) : row.orcadoTotal;
  const totalRealizado = monthIndexes ? indexes.reduce((sum, index) => sum + (row.realizado[index] ?? 0), 0) : row.realizadoTotal;
  const totalVariacao = totalRealizado - totalOrcado;
  const origin = Boolean(row.origin);
  const annualOnly = isAnnualOrcado(row);
  const hideMonthlyOrcado = origin || annualOnly;
  if (metric === "comparativo") {
    return (
      <>
        {indexes.map((i) => (
          <Fragment key={i}>
            <td className="num orcado-col">{hideMonthlyOrcado ? "—" : formatNum(row.orcado[i] ?? 0)}</td>
            <td className="num realizado-col">
              {origin || annualOnly ? (
                formatNum(row.realizado[i] ?? 0)
              ) : (
                <CmpAmount delta={(row.realizado[i] ?? 0) - (row.orcado[i] ?? 0)}>
                  {formatNum(row.realizado[i] ?? 0)}
                </CmpAmount>
              )}
            </td>
          </Fragment>
        ))}
        <td className="num orcado-col">{origin ? "—" : formatBRL(totalOrcado)}</td>
        <td className="num realizado-col">
          {origin ? formatBRL(totalRealizado) : (
            <CmpAmount delta={totalVariacao}>{formatBRL(totalRealizado)}</CmpAmount>
          )}
        </td>
        <td className={`num ${origin ? "" : varClass(totalVariacao)}`}>
          {origin ? "—" : <CmpAmount delta={totalVariacao}>{formatBRL(totalVariacao)}</CmpAmount>}
        </td>
        <td className={`num ${origin ? "" : varClass(totalVariacao)}`}>
          {origin ? "—" : (
            <CmpAmount delta={totalVariacao}>{formatPct(totalOrcado, totalRealizado)}</CmpAmount>
          )}
        </td>
      </>
    );
  }

  return (
    <>
      {indexes.map((i) => (
        <td
          key={i}
          className={[
            metric === "orcado" ? "num orcado-col" : "",
            !origin && !annualOnly && metric === "variacao" ? varClass(row.variacao[i] ?? 0) : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {(origin && metric !== "realizado") || (annualOnly && metric !== "realizado")
            ? "—"
            : metric === "variacao"
              ? (
                <CmpAmount delta={row.variacao[i] ?? 0}>{formatNum(cellValue(row, i, metric))}</CmpAmount>
              )
              : metric === "realizado"
                ? origin || annualOnly
                  ? formatNum(cellValue(row, i, metric))
                  : (
                    <CmpAmount delta={(row.realizado[i] ?? 0) - (row.orcado[i] ?? 0)}>
                      {formatNum(cellValue(row, i, metric))}
                    </CmpAmount>
                  )
                : formatNum(cellValue(row, i, metric))}
        </td>
      ))}
      <td
        className={[
          metric === "orcado" ? "num orcado-col" : "",
          !origin && metric === "variacao" ? varClass(totalVariacao) : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {origin && metric !== "realizado"
          ? "—"
          : metric === "orcado"
            ? formatBRL(totalOrcado)
            : metric === "realizado"
              ? origin
                ? formatBRL(totalRealizado)
                : <CmpAmount delta={totalVariacao}>{formatBRL(totalRealizado)}</CmpAmount>
              : <CmpAmount delta={totalVariacao}>{formatBRL(totalVariacao)}</CmpAmount>}
      </td>
    </>
  );
}

function CompareTotalsCells({
  totals,
  totalOrcado,
  totalRealizado,
  totalVariacao,
  months,
  monthIndexes,
  metric,
  hideMonthlyOrcado = false,
}: {
  totals: { orcado: number[]; realizado: number[]; variacao: number[] };
  totalOrcado: number;
  totalRealizado: number;
  totalVariacao: number;
  months: string[];
  monthIndexes?: number[];
  metric: Metric;
  hideMonthlyOrcado?: boolean;
}) {
  const indexes = monthIndexes ?? months.map((_, index) => index);
  const scopedOrcado = monthIndexes ? indexes.reduce((sum, index) => sum + (totals.orcado[index] ?? 0), 0) : totalOrcado;
  const scopedRealizado = monthIndexes ? indexes.reduce((sum, index) => sum + (totals.realizado[index] ?? 0), 0) : totalRealizado;
  const scopedVariacao = scopedRealizado - scopedOrcado;
  if (metric === "comparativo") {
    return (
      <>
        {indexes.map((i) => (
          <Fragment key={i}>
            <td className="num orcado-col">
              {hideMonthlyOrcado ? "—" : formatNonZeroNum(totals.orcado[i] ?? 0)}
            </td>
            <td className="num realizado-col">
              {hideMonthlyOrcado ? (
                formatNonZeroNum(totals.realizado[i] ?? 0)
              ) : (
                <CmpAmount delta={(totals.realizado[i] ?? 0) - (totals.orcado[i] ?? 0)}>
                  {formatNonZeroNum(totals.realizado[i] ?? 0)}
                </CmpAmount>
              )}
            </td>
          </Fragment>
        ))}
        <td className="num orcado-col">{formatNonZeroBRL(scopedOrcado)}</td>
        <td className="num realizado-col">
          <CmpAmount delta={scopedVariacao}>{formatNonZeroBRL(scopedRealizado)}</CmpAmount>
        </td>
        <td className={`num ${varClass(scopedVariacao)}`}>
          <CmpAmount delta={scopedVariacao}>{formatBRL(scopedVariacao)}</CmpAmount>
        </td>
        <td className={`num ${varClass(scopedVariacao)}`}>
          <CmpAmount delta={scopedVariacao}>{formatPct(scopedOrcado, scopedRealizado)}</CmpAmount>
        </td>
      </>
    );
  }

  return (
    <>
      {indexes.map((i) => (
        <td
          key={i}
          className={[
            metric === "orcado" ? "num orcado-col" : "",
            metric === "variacao" && !hideMonthlyOrcado ? varClass(totals.variacao[i] ?? 0) : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {hideMonthlyOrcado && metric !== "realizado" ? (
            "—"
          ) : metric === "variacao" ? (
            <CmpAmount delta={totals.variacao[i] ?? 0}>{formatNum(totals.variacao[i] ?? 0)}</CmpAmount>
          ) : metric === "realizado" ? (
            hideMonthlyOrcado ? (
              formatNonZeroNum(totals.realizado[i] ?? 0)
            ) : (
              <CmpAmount delta={(totals.realizado[i] ?? 0) - (totals.orcado[i] ?? 0)}>
                {formatNonZeroNum(totals.realizado[i] ?? 0)}
              </CmpAmount>
            )
          ) : (
            formatNonZeroNum(totals.orcado[i] ?? 0)
          )}
        </td>
      ))}
      <td
        className={[
          metric === "orcado" ? "num orcado-col" : "",
          metric === "variacao" ? varClass(scopedVariacao) : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {metric === "orcado" ? (
          formatNonZeroBRL(scopedOrcado)
        ) : metric === "realizado" ? (
          <CmpAmount delta={scopedVariacao}>{formatNonZeroBRL(scopedRealizado)}</CmpAmount>
        ) : (
          <CmpAmount delta={scopedVariacao}>{formatBRL(scopedVariacao)}</CmpAmount>
        )}
      </td>
    </>
  );
}

function moagemFromKpis(kpis: DashboardData["kpis"] | null) {
  if (!kpis) return 0;
  const mecanizada = kpis.subprocesses?.find((row) => row.key === "tons")?.qty?.value ?? kpis.moagem;
  const manual = kpis.subprocesses?.find((row) => row.key === "tonsManual")?.qty?.value ?? kpis.moagemManual;
  return (mecanizada || 0) + (manual || 0);
}

function unitsFromKpis(kpis: DashboardData["kpis"] | null) {
  if (!kpis) return 0;
  return (kpis.areaVerao || 0) + (kpis.areaInverno || 0);
}

function PageShell({ embedded, children }: { embedded?: boolean; children: ReactNode }) {
  return embedded ? <>{children}</> : <div className="page">{children}</div>;
}

function fmtDashAmount(n: number) {
  return Math.round(n || 0).toLocaleString("pt-BR");
}

function descricaoEmpenho(label: string) {
  return label.replace(/^[^-]+\s-\s/, "");
}

function matchesFilterSearch(value: string, search: string) {
  const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return !search.trim() || normalize(value).includes(normalize(search));
}

function centroComAreaAutomatica(center: string) {
  const name = center.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return ["preparo de solo", "plantio", "tratos de cana soca", "corte de semente", "corte de mudas", "colheita de mudas manual"].includes(name);
}

const ordemCentrosCusto = [
  ["corte de semente", "corte de mudas", "colheita de mudas", "colheita de mudas manual"],
  ["preparo de solo", "preparo solo"],
  ["plantio"],
  ["tratos de cana planta", "tratos cana planta", "tratos culturais cana planta"],
  ["tratos de cana soca", "tratos cana soca", "tratos culturais cana soca"],
  ["colheita de cana mecanizada", "colheita mecanizada"],
  ["colheita de cana manual", "colheita manual"],
  ["pré colheita"], ["sistemas de irrigação e fertirrigação"], ["mecanização agrícola"],
  ["oficina agrícola", "oficina"], ["transporte agrícola"], ["controle geral agrícola"],
  ["parceiros agrícola"], ["suprimentos"], ["departamento de estudos técnicos"],
  ["recursos humanos"], ["serviços auxiliares"],
];

function ordemCentroCusto(label: string) {
  const normalizar = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\bde\b/g, "").replace(/\s+/g, " ").trim();
  const nome = normalizar(label);
  const posicao = ordemCentrosCusto.findIndex((aliases) => aliases.some((alias) => normalizar(alias) === nome));
  return posicao < 0 ? ordemCentrosCusto.length : posicao;
}

function OrcadoRealizadoDashboard({
  report,
  rows,
  selectedMonths: tableSelectedMonths,
  safraLabel,
  selectedNegocio,
  onSelectedNegocio,
  negocioOptions,
  selectedCenter,
  onSelectedCenter,
  centerOptions,
  view,
  onViewChange,
}: {
  report: OrcadoRealizadoData;
  rows: CompareRow[];
  selectedMonths: number[];
  safraLabel: string;
  selectedNegocio: string;
  onSelectedNegocio: (key: string) => void;
  negocioOptions: { key: string; label: string }[];
  selectedCenter: string;
  onSelectedCenter: (key: string) => void;
  centerOptions: { key: string; label: string }[];
  view: View;
  onViewChange: (view: View) => void;
}) {
  const visualRef = useRef<HTMLElement>(null);
  const [erroImpressao, setErroImpressao] = useState("");
  const [preparandoImpressao, setPreparandoImpressao] = useState(false);
  const imprimirVisual = async () => {
    if (!visualRef.current || preparandoImpressao) return;
    setErroImpressao(""); setPreparandoImpressao(true);
    try { await imprimirPlanejamentoCusto(visualRef.current); }
    catch (error) { setErroImpressao(error instanceof Error ? error.message : "Não foi possível preparar a impressão."); }
    finally { setPreparandoImpressao(false); }
  };
  const [mesInicial, setMesInicial] = useState("");
  const [mesFinal, setMesFinal] = useState("");
  const mesesPeriodo = report.months.map((label, index) => {
    const anoInicial = Math.floor(report.anomesFrom / 100);
    const mesInicialSafra = report.anomesFrom % 100;
    const data = new Date(Date.UTC(anoInicial, mesInicialSafra - 1 + index, 1));
    const chave = `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, "0")}`;
    return { chave, label: `${label.slice(0, 3)}/${data.getUTCFullYear()}` };
  });
  const primeiroMes = mesInicial ? mesesPeriodo.findIndex((mes) => mes.chave === mesInicial) : 0;
  const ultimoMes = mesFinal ? mesesPeriodo.findIndex((mes) => mes.chave === mesFinal) : mesesPeriodo.length - 1;
  const selectedMonths = mesInicial || mesFinal
    ? mesesPeriodo.map((_, index) => index).filter((index) => index >= primeiroMes && index <= ultimoMes)
    : tableSelectedMonths;
  useEffect(() => { setMesInicial(""); setMesFinal(""); }, [report.safraId]);
  const [selectedGrupo, setSelectedGrupo] = useState("");
  const [selectedGrupoEmpenho, setSelectedGrupoEmpenho] = useState("");
  const [selectedEmpenho, setSelectedEmpenho] = useState("");
  const [grupoSearch, setGrupoSearch] = useState("");
  const [empenhoSearch, setEmpenhoSearch] = useState("");
  const [openGrupos, setOpenGrupos] = useState<string[]>([]);
  const [openEmpenhos, setOpenEmpenhos] = useState<string[]>([]);
  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  const [areasDialogOpen, setAreasDialogOpen] = useState(false);
  const [areasLoading, setAreasLoading] = useState(false);
  const [areasSaving, setAreasSaving] = useState(false);
  const [areasError, setAreasError] = useState("");
  const [areaRows, setAreaRows] = useState<{ sheetId: number; center: string; area: number | null; planejada: number | null; planejadaMeses?: number[] | null; realizadaMeses?: (number | null)[] }[]>([]);
  const [areasAutomaticas, setAreasAutomaticas] = useState<Record<number, number[]> | null>(null);
  const [erroAreasAutomaticas, setErroAreasAutomaticas] = useState("");
  const [moagemCards, setMoagemCards] = useState<{ planejadaMeses: number[] | null; planejadaTotal: number } | null>(null);
  const [monthlyAreaDraft, setMonthlyAreaDraft] = useState<Record<string, string>>({});
  const [areaDraft, setAreaDraft] = useState<Record<number, string>>({});
  useEffect(() => {
    let cancelled = false;
    void api.premissaCentroAreas(report.safraId)
      .then((result) => {
        if (!cancelled) setAreaRows(result.areas);
      })
      .catch(() => {
        if (!cancelled) setAreaRows([]);
      });
    return () => { cancelled = true; };
  }, [report.safraId]);
  useEffect(() => {
    let cancelled = false;
    setAreasAutomaticas(null);
    setErroAreasAutomaticas("");
    void api.areasRealizadasAutomaticas(report.safraId).then((result) => {
      if (!cancelled) setAreasAutomaticas(Object.fromEntries(result.areas.map((area) => [area.sheetId, area.meses])));
    }).catch(() => {
      if (!cancelled) setErroAreasAutomaticas("Não foi possível consultar as áreas realizadas no Oracle.");
    });
    return () => { cancelled = true; };
  }, [report.safraId]);
  useEffect(() => {
    let cancelled = false;
    setMoagemCards(null);
    if (report.safraId) void api.moagemComparativo(report.safraId).then((result) => {
      if (!cancelled) setMoagemCards(result);
    }).catch(() => { if (!cancelled) setMoagemCards(null); });
    return () => { cancelled = true; };
  }, [report.safraId]);
  const sourceRowsByCenter = selectedNegocio === "agricola"
    ? report.grupoGastoAgricolaPorCentro
    : report.grupoGastoPorCentro;
  const sourceRows = selectedCenter
    ? (sourceRowsByCenter?.[selectedCenter] ?? [])
    : selectedNegocio === "agricola"
      ? report.grupoGastoAgricola ?? rows
      : selectedNegocio
        ? mergeCompareRows(Object.entries(report.grupoGastoPorCentro ?? {})
            .filter(([key]) => {
              const center = report.oracleViews?.costCenter.find((row) => row.key === key);
              return centerMatchesNegocios(center?.label, [selectedNegocio]);
            })
            .flatMap(([, groupRows]) => groupRows))
        : rows;
  const oracleScope = selectedNegocio === "agricola" ? report.oracleViews?.agricola : report.oracleViews;
  const oracleCostCenterRows = (oracleScope?.costCenter ?? report.views.costCenter).filter((row) => {
    if (selectedCenter) return row.key === selectedCenter;
    if (row.key === "cc-sem-centro") return !selectedNegocio || selectedNegocio === "agricola";
    return !selectedNegocio || centerMatchesNegocios(row.label, [selectedNegocio]);
  });
  const oracleCostObjectByCenter = oracleScope?.costObjectByCenter ?? report.oracleViews?.costObjectByCenter ?? {};
  const oracleCostObjectRows = selectedCenter
    ? mergeCompareRows(oracleCostObjectByCenter[selectedCenter] ?? [])
    : !selectedNegocio
      ? oracleScope?.costObject ?? report.views.costObject
      : selectedNegocio === "agricola"
        ? oracleScope?.costObject ?? report.views.costObject
        : mergeCompareRows(oracleCostCenterRows.flatMap((center) => oracleCostObjectByCenter[center.key] ?? []));
  const costCenterRowsWithSources = oracleCostCenterRows
    .map((center) => ({
      ...center,
      sources: sourceRowsByCenter?.[center.key] ?? [],
    }))
    .sort((a, b) => ordemCentroCusto(a.label) - ordemCentroCusto(b.label));
  const groupingLabel = VIEWS.find((item) => item.id === view)?.label ?? "Grupo de gasto";
  const groupingRows = view === "category"
    ? sourceRows
    : view === "safra"
      ? []
      : view === "costCenter"
        ? costCenterRowsWithSources
        : view === "costObject"
          ? oracleCostObjectRows
          : report.views[view] ?? [];
  const empenhos = sourceRows.flatMap((group) =>
    (group.sources ?? []).filter(hasCompareAmount).map((empenho) => ({
      ...empenho,
      groupLabel: group.label,
    })),
  );
  const gruposFiltrados = groupingRows.filter((group) => matchesFilterSearch(group.label, grupoSearch));
  const empenhosFiltrados = empenhos.filter((empenho) =>
    matchesFilterSearch(descricaoEmpenho(empenho.label), empenhoSearch),
  );
  const dashRows = groupingRows
    .filter(hasCompareAmount)
    .filter((row) => view !== "category" || !selectedGrupoEmpenho || row.key === selectedGrupoEmpenho)
    .filter((row) => !selectedGrupo || row.key === selectedGrupo)
    .map((row) => {
      if (view !== "category" || !selectedEmpenho) return row;
      const sources = (row.sources ?? []).filter((source) => source.key === selectedEmpenho);
      if (!sources.length) return null;
      const orcado = row.orcado.map((_, index) => sources.reduce((sum, source) => sum + (source.orcado[index] ?? 0), 0));
      const realizado = row.realizado.map((_, index) => sources.reduce((sum, source) => sum + (source.realizado[index] ?? 0), 0));
      const orcadoTotal = sources.reduce((sum, source) => sum + source.orcadoTotal, 0);
      const realizadoTotal = sources.reduce((sum, source) => sum + source.realizadoTotal, 0);
      return {
        ...row,
        sources,
        orcado,
        realizado,
        variacao: orcado.map((value, index) => (realizado[index] ?? 0) - value),
        orcadoTotal,
        realizadoTotal,
        variacaoTotal: realizadoTotal - orcadoTotal,
      };
    })
    .filter((row): row is CompareRow => row != null);
  const getOrcado = (row: CompareRow) => selectedMonths.length === 0
    ? row.orcadoTotal
    : selectedMonths.reduce((sum, index) => sum + (row.orcado[index] ?? 0), 0);
  const getRealizado = (row: CompareRow) => selectedMonths.length === 0
    ? row.realizadoTotal
    : selectedMonths.reduce((sum, index) => sum + (row.realizado[index] ?? 0), 0);
  const totalOrcado = dashRows.reduce((sum, row) => sum + getOrcado(row), 0);
  const totalRealizado = dashRows.reduce((sum, row) => sum + getRealizado(row), 0);
  const toneladasOrcadas = toneladasNoPeriodo(moagemCards?.planejadaMeses, selectedMonths, moagemCards?.planejadaTotal);
  const moagemRealizada = moagemRealizadaPorCentros(areaRows, selectedMonths);
  const toneladasRealizadas = moagemRealizada.total;
  const orcadoPorTonelada = custoPorTonelada(totalOrcado, toneladasOrcadas);
  const realizadoPorTonelada = custoPorTonelada(totalRealizado, toneladasRealizadas);
  const plannedUnits = useMemo(() => new Map(areaRows.map((item) => [item.sheetId, item])), [areaRows]);
  const actualUnits = useMemo(() => new Map(areaRows.map((item) => [item.sheetId, item.area])), [areaRows]);
  const actualUnitsFor = (row: CompareRow) => {
    const item = areaRows.find((item) => item.sheetId === row.sheetId);
    if (!item) return null;
    if (centroComAreaAutomatica(item.center)) {
      const values = areasAutomaticas?.[item.sheetId];
      if (!values) return null;
      return (selectedMonths.length ? selectedMonths : values.map((_, index) => index)).reduce((sum, index) => sum + (values[index] ?? 0), 0);
    }
    if (selectedMonths.length) {
      const values = selectedMonths.map((index) => item.realizadaMeses?.[index]);
      return values.some((value) => value != null) ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
    }
    return item.realizadaMeses?.some((value) => value != null)
      ? item.realizadaMeses.reduce<number>((sum, value) => sum + (value ?? 0), 0) : item.area;
  };
  const plannedUnitsFor = (row: CompareRow) => {
    if (row.sheetId == null) return null;
    const item = plannedUnits.get(row.sheetId);
    if (!item) return null;
    return selectedMonths.length === 0
      ? item.planejada
      : selectedMonths.reduce((sum, index) => sum + (item.planejadaMeses?.[index] ?? 0), 0);
  };
  const formatUnits = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const openAreasEditor = async () => {
    setAreasDialogOpen(true);
    setAreasLoading(true);
    setAreasError("");
    try {
      const result = await api.premissaCentroAreas(report.safraId);
      setAreaRows(result.areas);
      setAreaDraft(Object.fromEntries(result.areas.map((item) => [item.sheetId, item.area == null ? "" : String(item.area)])));
      setMonthlyAreaDraft(Object.fromEntries(result.areas.flatMap((item) => report.months.map((_, index) => [`${item.sheetId}:${index}`, item.realizadaMeses?.[index] == null ? "" : String(item.realizadaMeses[index])]))));
    } catch (error) {
      setAreasError(error instanceof Error ? error.message : "Não foi possível carregar as áreas.");
    } finally {
      setAreasLoading(false);
    }
  };
  const saveAreas = async () => {
    setAreasSaving(true);
    setAreasError("");
    try {
      const result = await api.salvarPremissaCentroAreas({
        safraId: report.safraId,
        areas: areaRows.filter((item) => !centroComAreaAutomatica(item.center)).map((item) => ({ sheetId: item.sheetId, area: (areaDraft[item.sheetId] ?? "").trim() === "" ? null : Number(areaDraft[item.sheetId].replace(",", ".")), realizadaMeses: report.months.map((_, index) => { const value = monthlyAreaDraft[`${item.sheetId}:${index}`] ?? ""; return value.trim() === "" ? null : Number(value.replace(",", ".")); }) })),
      });
      setAreaRows(result.areas);
      setAreasDialogOpen(false);
    } catch (error) {
      setAreasError(error instanceof Error ? error.message : "Não foi possível salvar as áreas.");
    } finally {
      setAreasSaving(false);
    }
  };
  const sobra = totalOrcado - totalRealizado;
  const changeView = (next: View) => {
    setSelectedGrupo("");
    setSelectedGrupoEmpenho("");
    setSelectedEmpenho("");
    setGrupoSearch("");
    setEmpenhoSearch("");
    setOpenGrupos([]);
    setOpenEmpenhos([]);
    onViewChange(next);
  };

  return (
    <section ref={visualRef} className={`orc-dashboard${filtersCollapsed ? " is-filters-collapsed" : ""}`}>
      <aside className="orc-dashboard-filters">
        <div className="orc-dashboard-filter-title">
          <span>FILTROS</span>
          <button
            type="button"
            className="orc-dashboard-filter-toggle"
            onClick={() => setFiltersCollapsed((current) => !current)}
            aria-label={filtersCollapsed ? "Mostrar filtros" : "Ocultar filtros"}
            title={filtersCollapsed ? "Mostrar filtros" : "Ocultar filtros para ampliar os custos"}
          >
            {filtersCollapsed ? "›" : "‹"}
          </button>
        </div>
        <label>
          <span>UNIDADE</span>
          <select value="" onChange={() => undefined}>
            <option value="">Todos</option>
          </select>
        </label>
        <label>
          <span>AGRUPAR</span>
          <select value={view} onChange={(e) => changeView(e.target.value as View)}>
            {VIEWS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label>
          <span>ANO/MÊS INICIAL</span>
          <select value={mesInicial} onChange={(e) => {
            const value = e.target.value;
            setMesInicial(value);
            if (value && mesFinal && value > mesFinal) setMesFinal(value);
          }}>
            <option value="">Início da safra</option>
            {mesesPeriodo.map((mes) => <option key={mes.chave} value={mes.chave}>{mes.label}</option>)}
          </select>
        </label>
        <label>
          <span>ANO/MÊS FINAL</span>
          <select value={mesFinal} onChange={(e) => {
            const value = e.target.value;
            setMesFinal(value);
            if (value && mesInicial && value < mesInicial) setMesInicial(value);
          }}>
            <option value="">Fim da safra</option>
            {mesesPeriodo.map((mes) => <option key={mes.chave} value={mes.chave}>{mes.label}</option>)}
          </select>
        </label>
        <label>
          <span>CENTRO DE CUSTO</span>
          <select
            value={selectedCenter}
            onChange={(e) => {
              onSelectedCenter(e.target.value);
              setSelectedGrupo("");
              setSelectedGrupoEmpenho("");
              setSelectedEmpenho("");
              setOpenGrupos([]);
              setOpenEmpenhos([]);
            }}
          >
            <option value="">Todos</option>
            {[...centerOptions].sort((a, b) => ordemCentroCusto(a.label) - ordemCentroCusto(b.label)).map((center) => (
              <option key={center.key} value={center.key}>
                {center.label}
              </option>
            ))}
          </select>
        </label>
        <div className="orc-empenho-filter">
          <span>EMPENHO</span>
          <details className="orc-empenho-picker">
            <summary>{selectedEmpenho ? descricaoEmpenho(empenhos.find((item) => item.key === selectedEmpenho)?.label ?? selectedEmpenho) : "Todos"}</summary>
            <div className="orc-empenho-menu">
              <input type="search" value={empenhoSearch} onChange={(e) => setEmpenhoSearch(e.target.value)} placeholder="Pesquisar empenho" aria-label="Pesquisar empenho" />
              <button type="button" onClick={(e) => { setSelectedEmpenho(""); e.currentTarget.closest("details")?.removeAttribute("open"); }}>Todos</button>
              {empenhosFiltrados.map((empenho) => (
                <button type="button" key={empenho.key} onClick={(e) => { setSelectedEmpenho(empenho.key); e.currentTarget.closest("details")?.removeAttribute("open"); }}>
                  {descricaoEmpenho(empenho.label)}
                </button>
              ))}
              {!empenhosFiltrados.length && <small>Nenhum empenho encontrado.</small>}
            </div>
          </details>
        </div>
        <label>
          <span>NEG/PROC/SUB-PROC/ATIVIDADE</span>
          <select
            value={selectedNegocio}
            onChange={(e) => {
              setSelectedGrupo("");
              setSelectedGrupoEmpenho("");
              setSelectedEmpenho("");
              setGrupoSearch("");
              setEmpenhoSearch("");
              setOpenGrupos([]);
              setOpenEmpenhos([]);
              onSelectedNegocio(e.target.value);
            }}
          >
            <option value="">Todos</option>
            {negocioOptions.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>EMPENHO/GRUPO GASTO</span>
          <select
            value={selectedGrupo}
            onChange={(e) => {
              setSelectedGrupo(e.target.value);
              setSelectedEmpenho("");
            }}
          >
            <option value="">Todos</option>
            {gruposFiltrados.filter(hasCompareAmount).map((row) => (
              <option key={row.key} value={row.key}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>GRUPO DE EMPENHO</span>
          <select
            value={selectedGrupoEmpenho}
            title="Ao selecionar um grupo, o visual muda para Categoria para mostrar os valores desse grupo."
            onChange={(e) => {
              const key = e.target.value;
              setSelectedGrupo("");
              setSelectedEmpenho("");
              if (key && view !== "category") {
                changeView("category");
                setSelectedGrupoEmpenho(key);
              } else {
                setSelectedGrupoEmpenho(key);
              }
            }}
          >
            <option value="">Todos</option>
            {sourceRows.filter(hasCompareAmount).map((row) => (
              <option key={row.key} value={row.key}>{row.label}</option>
            ))}
          </select>
        </label>
      </aside>
      <div className="orc-dashboard-main">
        <header className="orc-dashboard-title">
          <strong>PLANEJAMENTO E CUSTO</strong>
          <small>Orçado Oracle (tipo O) e realizado (tipo R) por {groupingLabel.toLocaleLowerCase("pt-BR")}</small>
          <button type="button" className="btn no-print orc-dashboard-print" disabled={preparandoImpressao} onClick={() => void imprimirVisual()}>{preparandoImpressao ? "Preparando…" : "Imprimir"}</button>
        </header>
        {erroImpressao ? <p role="alert" className="error-text no-print">{erroImpressao}</p> : null}
        <div className="orc-dashboard-content">
          <div className="orc-dashboard-table-card">
            <div className="orc-dashboard-table-heading">
              <h3>Análise Orçado x Realizado por {groupingLabel}</h3>
              {view === "costCenter" ? <button type="button" className="orc-dashboard-area-button" onClick={() => void openAreasEditor()}>Área</button> : null}
            </div>
            {erroAreasAutomaticas ? <p className="error-text" role="alert">{erroAreasAutomaticas}</p> : null}
            <div className="orc-dashboard-table-wrap">
              <table className={`orc-dashboard-table${view === "costCenter" ? " is-cost-center" : ""}`}>
                <thead>
                  <tr>
                    <th>{groupingLabel}</th>
                    <th className="orc-col-orcado">ORÇADO</th>
                    <th className="orc-col-realizado">REALIZADO</th>
                    <th>VARIAÇÃO %</th>
                    {view === "costCenter" ? <>
                      <th>R$/ha ORÇADO</th>
                      <th>R$/ha REALIZADO</th>
                    </> : null}
                    {view === "costCenter" ? <>
                      <th className="orc-col-unidades">UN PLANEJADA</th>
                      <th className="orc-col-unidades">UN REALIZADA</th>
                    </> : null}
                  </tr>
                </thead>
                <tbody>
                  {dashRows.map((row) => {
                    const orcado = getOrcado(row);
                    const realizado = getRealizado(row);
                    const variacao = realizado - orcado;
                    const pct = orcado ? (variacao / Math.abs(orcado)) * 100 : 0;
                    const areaOrcada = plannedUnitsFor(row);
                    const areaRealizada = actualUnitsFor(row);
                    const rsHaOrcado = areaOrcada && areaOrcada > 0 ? orcado / areaOrcada : null;
                    const rsHaRealizado = areaRealizada && areaRealizada > 0 ? realizado / areaRealizada : null;
                    const empenhos = view === "category" || view === "costCenter"
                      ? (row.sources ?? []).filter(hasCompareAmount)
                      : [];
                    const grupoAberto = view === "costCenter" || openGrupos.includes(row.key);
                    return (
                      <Fragment key={row.key}>
                        <tr className={view === "costCenter" ? "orc-dashboard-center-row" : undefined}>
                          <td>
                            <span className="orc-dashboard-tree-label">
                              {empenhos.length && view !== "costCenter" ? (
                                <button
                                  type="button"
                                  className="icon-btn fold-btn"
                                  title={grupoAberto ? "Ocultar empenhos" : "Ver empenhos"}
                                  aria-label={grupoAberto ? `Ocultar empenhos de ${row.label}` : `Ver empenhos de ${row.label}`}
                                  onClick={() => setOpenGrupos((current) => toggleKey(current, row.key))}
                                >
                                  {grupoAberto ? "▾" : "▸"}
                                </button>
                              ) : null}
                              {row.label}
                            </span>
                          </td>
                          <td className="orc-col-orcado">{fmtDashAmount(orcado)}</td>
                          <td className="orc-col-realizado">{fmtDashAmount(realizado)}</td>
                          <td className={varClass(variacao)}>
                            {orcado ? `${pct.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—"}
                          </td>
                          {view === "costCenter" ? <>
                            <td>{rsHaOrcado == null ? "—" : formatBRL(rsHaOrcado)}</td>
                            <td>{rsHaRealizado == null ? "—" : formatBRL(rsHaRealizado)}</td>
                          </> : null}
                          {view === "costCenter" ? <>
                            <td className="orc-col-unidades">{plannedUnitsFor(row) == null ? "—" : formatUnits(plannedUnitsFor(row)!)}</td>
                            <td className="orc-col-unidades">{actualUnitsFor(row) == null ? "—" : formatUnits(actualUnitsFor(row)!)}</td>
                          </> : null}
                        </tr>
                        {view === "costCenter" ? (
                          <tr className="orc-dashboard-center-values-row">
                            <td>Área</td>
                            <td>{plannedUnitsFor(row) == null ? "—" : formatUnits(plannedUnitsFor(row)!)}</td>
                            <td>{actualUnitsFor(row) == null ? "—" : formatUnits(actualUnitsFor(row)!)}</td>
                            <td colSpan={5}></td>
                          </tr>
                        ) : null}
                        {grupoAberto && empenhos.map((empenho) => {
                          const empenhoOrcado = getOrcado(empenho);
                          const empenhoRealizado = getRealizado(empenho);
                          const empenhoVariacao = empenhoRealizado - empenhoOrcado;
                          const empenhoRsHaOrcado = areaOrcada && areaOrcada > 0 ? empenhoOrcado / areaOrcada : null;
                          const empenhoRsHaRealizado = areaRealizada && areaRealizada > 0 ? empenhoRealizado / areaRealizada : null;
                          const empenhoPct = empenhoOrcado ? (empenhoVariacao / Math.abs(empenhoOrcado)) * 100 : 0;
                          const atividades = (empenho.sources ?? []).filter(hasCompareAmount);
                          const empenhoAberto = openEmpenhos.includes(empenho.key);
                          return (
                            <Fragment key={empenho.key}>
                              <tr className="orc-dashboard-empenho-row">
                                <td>
                                  <span className="orc-dashboard-tree-label">
                                    {(
                                      <button
                                        type="button"
                                        className="icon-btn fold-btn"
                                        title={empenhoAberto ? "Ocultar detalhes" : "Ver detalhes do empenho"}
                                        aria-label={empenhoAberto ? `Ocultar detalhes de ${empenho.label}` : `Ver detalhes de ${empenho.label}`}
                                        aria-expanded={empenhoAberto}
                                        onClick={() => setOpenEmpenhos((current) => toggleKey(current, empenho.key))}
                                      >
                                        {empenhoAberto ? "▾" : "▸"}
                                      </button>
                                    )}
                                    {empenho.label}
                                  </span>
                                </td>
                                <td className="orc-col-orcado">{fmtDashAmount(empenhoOrcado)}</td>
                                <td className="orc-col-realizado">{fmtDashAmount(empenhoRealizado)}</td>
                                <td className={varClass(empenhoVariacao)}>
                                  {empenhoOrcado ? `${empenhoPct.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—"}
                                </td>
                                {view === "costCenter" ? <>
                                  <td>{empenhoRsHaOrcado == null ? "—" : formatBRL(empenhoRsHaOrcado)}</td>
                                  <td>{empenhoRsHaRealizado == null ? "—" : formatBRL(empenhoRsHaRealizado)}</td>
                                </> : null}
                              </tr>
                              {empenhoAberto && atividades.length === 0 && (
                                <tr className="orc-dashboard-detalhe-row" key={`${empenho.key}-sem-detalhe`}>
                                  <td colSpan={view === "costCenter" ? 8 : 4}>
                                    {empenhoRealizado > 0
                                      ? "Há valor realizado, mas não foi encontrada atividade, fornecedor ou requisição vinculada neste período."
                                      : "Nenhum lançamento realizado para este empenho no período."}
                                  </td>
                                </tr>
                              )}
                              {empenhoAberto && atividades.map((atividade) => {
                                const atividadeOrcado = getOrcado(atividade);
                                const atividadeRealizado = getRealizado(atividade);
                                const atividadeVariacao = atividadeRealizado - atividadeOrcado;
                                const atividadeRsHaOrcado = areaOrcada && areaOrcada > 0 ? atividadeOrcado / areaOrcada : null;
                                const atividadeRsHaRealizado = areaRealizada && areaRealizada > 0 ? atividadeRealizado / areaRealizada : null;
                                const atividadePct = atividadeOrcado
                                  ? (atividadeVariacao / Math.abs(atividadeOrcado)) * 100
                                  : 0;
                                return (
                                  <Fragment key={atividade.key}>
                                  <tr className={`orc-dashboard-detalhe-row${atividade.key.startsWith("objeto-") ? " orc-dashboard-objeto-row" : ""}`}>
                                    <td><span className="orc-dashboard-tree-label">
                                      {!atividade.key.startsWith("objeto-") ? <button type="button" className="icon-btn fold-btn"
                                        aria-label={`Detalhes de ${atividade.label}`}
                                        aria-expanded={openEmpenhos.includes(`${row.key}:${empenho.key}:${atividade.key}`)}
                                        onClick={() => setOpenEmpenhos((current) => toggleKey(current, `${row.key}:${empenho.key}:${atividade.key}`))}>
                                        {openEmpenhos.includes(`${row.key}:${empenho.key}:${atividade.key}`) ? "▾" : "▸"}
                                      </button> : null}{atividade.label}
                                    </span></td>
                                    <td className="orc-col-orcado">{fmtDashAmount(atividadeOrcado)}</td>
                                    <td className="orc-col-realizado">{fmtDashAmount(atividadeRealizado)}</td>
                                    <td className={varClass(atividadeVariacao)}>
                                      {atividadeOrcado
                                        ? `${atividadePct.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`
                                        : "—"}
                                    </td>
                                    {view === "costCenter" ? <>
                                      <td>{atividadeRsHaOrcado == null ? "—" : formatBRL(atividadeRsHaOrcado)}</td>
                                      <td>{atividadeRsHaRealizado == null ? "—" : formatBRL(atividadeRsHaRealizado)}</td>
                                    </> : null}
                                  </tr>
                                  {openEmpenhos.includes(`${row.key}:${empenho.key}:${atividade.key}`) && (
                                    (atividade.sources ?? []).filter(hasCompareAmount).length ?
                                      (atividade.sources ?? []).filter(hasCompareAmount).map((detail) => {
                                        const budget = getOrcado(detail);
                                        const actual = getRealizado(detail);
                                        return <tr key={detail.key} className="orc-dashboard-detalhe-row">
                                          <td style={{ paddingLeft: 48 }}>{detail.label}</td>
                                          <td className="orc-col-orcado">{fmtDashAmount(budget)}</td>
                                          <td className="orc-col-realizado">{fmtDashAmount(actual)}</td>
                                          <td className={varClass(actual - budget)}>{budget ? `${(((actual - budget) / Math.abs(budget)) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—"}</td>
                                          {view === "costCenter" ? <>
                                            <td>{areaOrcada && areaOrcada > 0 ? formatBRL(budget / areaOrcada) : "—"}</td>
                                            <td>{areaRealizada && areaRealizada > 0 ? formatBRL(actual / areaRealizada) : "—"}</td>
                                          </> : null}
                                        </tr>;
                                      }) : <tr className="orc-dashboard-detalhe-row"><td colSpan={view === "costCenter" ? 6 : 4}>Nenhum detalhe adicional vinculado a este empenho no período.</td></tr>
                                  )}
                                  </Fragment>
                                );
                              })}
                            </Fragment>
                          );
                        })}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {areasDialogOpen ? (
            <div className="modal-back" onClick={() => setAreasDialogOpen(false)}>
              <div className="modal orc-center-areas-modal" onClick={(event) => event.stopPropagation()}>
                <h2>Área realizada por centro de custo</h2>
                <p className="lead">{safraLabel}. Os centros calculados pelo Oracle são exibidos automaticamente; os demais podem ser preenchidos e salvos localmente.</p>
                {areasLoading ? <p>Carregando centros de custo…</p> : (
                  <div className="orc-center-areas-list">
                    {areaRows.map((item) => (
                      <div key={item.sheetId}>
                        <span>{item.center}</span>
                        <input
                          type="number"
                          disabled={centroComAreaAutomatica(item.center)}
                          min="0"
                          step="0.01"
                          value={centroComAreaAutomatica(item.center) ? (areasAutomaticas?.[item.sheetId]?.reduce((sum, value) => sum + value, 0) ?? "") : (areaDraft[item.sheetId] ?? "")}
                          onChange={(event) => setAreaDraft((current) => ({ ...current, [item.sheetId]: event.target.value }))}
                          aria-label={`Área realizada para ${item.center}`}
                        />
                        <small>{/colheita (mecanizada|manual)/i.test(item.center) ? "t" : "ha"}</small>
                        {centroComAreaAutomatica(item.center) ? <small>Calculado automaticamente pelos apontamentos do Oracle.</small> : null}
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                          {report.months.map((month, index) => <label key={month}>
                            <span>{month}</span>
                            <input type="number" min="0" step="0.01"
                              disabled={centroComAreaAutomatica(item.center)}
                              aria-label={`Área realizada de ${item.center} em ${month}`}
                              value={centroComAreaAutomatica(item.center) ? (areasAutomaticas?.[item.sheetId]?.[index] ?? "") : (monthlyAreaDraft[`${item.sheetId}:${index}`] ?? "")}
                              onChange={(event) => setMonthlyAreaDraft((current) => ({ ...current, [`${item.sheetId}:${index}`]: event.target.value }))} />
                          </label>)}
                        </div>
                      </div>
                    ))}
                    {!areaRows.length ? <p>Nenhum centro de custo cadastrado.</p> : null}
                  </div>
                )}
                {areasError ? <p className="error-text">{areasError}</p> : null}
                <div className="modal-actions">
                  <button type="button" onClick={() => setAreasDialogOpen(false)}>Cancelar</button>
                  <button type="button" className="primary" disabled={areasLoading || areasSaving || !areaRows.length} onClick={() => void saveAreas()}>
                    {areasSaving ? "Salvando…" : "Salvar áreas"}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
          <aside className="orc-dashboard-kpis">
            <div>
              <span>Orçado</span>
              <strong>{fmtDashAmount(totalOrcado)}</strong>
            </div>
            <div>
              <span>Realizado</span>
              <strong>{fmtDashAmount(totalRealizado)}</strong>
            </div>
            <div>
              <span>Sobra de</span>
              <strong>{fmtDashAmount(sobra)}</strong>
            </div>
            <div title={`Orçado dividido pela moagem prevista para ${selectedMonths.length ? "o período selecionado" : "a safra"}, incluindo cana mecanizada e manual.`}>
              <span>R$/ton Orçado</span>
              <strong>{orcadoPorTonelada != null ? formatBRL(orcadoPorTonelada) : "—"}</strong>
              <small>Moagem prevista: {toneladasOrcadas != null && toneladasOrcadas > 0 ? `${formatQty(toneladasOrcadas)} t` : "—"}</small>
            </div>
            <div title={`Realizado dividido pela soma da linha Área — Realizado dos centros de colheita mecanizada e manual para ${selectedMonths.length ? "o período selecionado" : "a safra"}.`}>
              <span>R$/ton Realizado</span>
              <strong>{realizadoPorTonelada != null ? formatBRL(realizadoPorTonelada) : "—"}</strong>
              <small>Moagem informada: {toneladasRealizadas != null && toneladasRealizadas > 0 ? `${formatQty(toneladasRealizadas)} t` : "—"}{moagemRealizada.informados === 1 ? " (1 de 2 centros)" : ""}</small>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}

export function OrcadoRealizado({ embedded = false }: { embedded?: boolean } = {}) {
  const { go, safras, safraId, safra } = useApp();
  const [mainTab, setMainTab] = useState<MainTab>("comparativo");
  const [reportSafraId, setReportSafraId] = useState(0);
  const [data, setData] = useState<OrcadoRealizadoData | null>(null);
  const [loading, setLoading] = useState(false);
  const [kpis, setKpis] = useState<DashboardData["kpis"] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>("costCenter");
  const [metric, setMetric] = useState<Metric>("comparativo");
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedNegocios, setSelectedNegocios] = useState<string[]>([]);
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [selectedSafras, setSelectedSafras] = useState<string[]>([]);
  const [selectedTableMonth, setSelectedTableMonth] = useState<number | null>(null);
  const [selectedTableEmpenho, setSelectedTableEmpenho] = useState("");
  const [tableEmpenhoSearch, setTableEmpenhoSearch] = useState("");
  const [openCenters, setOpenCenters] = useState<string[]>([]);
  const [openCategories, setOpenCategories] = useState<string[]>([]);

  useEffect(() => {
    if (safraId && !reportSafraId) setReportSafraId(safraId);
  }, [safraId, reportSafraId]);

  useEffect(() => {
    if (!reportSafraId) return;
    setLoading(true);
    setData(null);
    setErr(null);
    setSelected([]);
    setSelectedNegocios([]);
    setSelectedActivities([]);
    setSelectedSafras([]);
    setSelectedTableMonth(null);
    setSelectedTableEmpenho("");
    setOpenCenters([]);
    setOpenCategories([]);
    void api
      .orcadoRealizado({ safraId: reportSafraId })
      .then(setData)
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [reportSafraId]);

  useEffect(() => {
    void api.premissas().then(setKpis).catch(() => setKpis(null));
  }, [safraId]);

  const filteredRealizadoByActivity = useMemo(() => {
    const rows = data?.realizadoByActivity ?? [];
    if (!selectedActivities.length) return rows;
    const wanted = new Set(selectedActivities);
    return rows.filter((row) => wanted.has(row.key));
  }, [data, selectedActivities]);

  const centerOptionsAll = useMemo(
    () => usedCostCenters(data?.contributions ?? [], data?.realizadoByObject ?? []),
    [data],
  );

  const centersForNegocio = useMemo(() => {
    if (!selectedNegocios.length) return selected;
    const allowed = new Set(
      centerOptionsAll
        .filter((row) => centerMatchesNegocios(row.label, selectedNegocios))
        .map((row) => row.key),
    );
    if (selected.length) return selected.filter((key) => allowed.has(key));
    return [...allowed];
  }, [centerOptionsAll, selected, selectedNegocios]);

  const filtered = useMemo(() => {
    if (!data) return data;
    const hasCenterFilter = centersForNegocio.length > 0;
    if (!hasCenterFilter) {
      return data;
    }
    const summary = aggregateCompare(
      data.contributions ?? [],
      data.realizadoByObject ?? [],
      centersForNegocio,
      data.realizadoByActivity ?? [],
    );
    return {
      ...data,
      ...summary,
      views: {
        ...summary.views,
        safra: data.views.safra ?? [],
      },
    };
  }, [data, centersForNegocio]);

  const activityTree = useMemo(
    () =>
      buildCompareActivityByCategory(
        data?.contributions ?? [],
        centersForNegocio,
        filteredRealizadoByActivity,
        selectedActivities,
      ),
    [data, centersForNegocio, filteredRealizadoByActivity, selectedActivities],
  );

  const categoryRows = useMemo(() => {
    const agricola = selectedNegocios.includes("agricola");
    const rowsPorCentro = agricola
      ? data?.grupoGastoAgricolaPorCentro ?? {}
      : data?.grupoGastoPorCentro ?? {};
    // Sem filtro de centro, mantém exatamente o mesmo consolidado Oracle do
    // painel “Análise Orçado x Realizado por Grupo de Gasto”.
    if (!centersForNegocio.length) {
      return agricola ? data?.grupoGastoAgricola ?? [] : data?.grupoGasto ?? [];
    }
    const recorte = centersForNegocio.flatMap((key) => rowsPorCentro[key] ?? []);
    return mergeCompareRows(recorte);
  }, [data, centersForNegocio, selectedNegocios]);

  const unitsBySheet = useMemo(() => {
    const map = new Map<number, number>();
    for (const row of data?.unitsBySheet ?? []) {
      if (row.sheetId != null && row.units > 0) map.set(row.sheetId, (map.get(row.sheetId) ?? 0) + row.units);
    }
    return map;
  }, [data]);

  const centerOptions = useMemo(
    () =>
      selectedNegocios.length
        ? centerOptionsAll.filter((row) => centerMatchesNegocios(row.label, selectedNegocios))
        : centerOptionsAll,
    [centerOptionsAll, selectedNegocios],
  );

  const unitsRealizadoScoped = useMemo(() => {
    const centerKeys = centersForNegocio.length
      ? new Set(centersForNegocio)
      : new Set(centerOptionsAll.map((item) => item.key));
    let sum = 0;
    for (const [sheetId, units] of unitsBySheet) {
      if (centerKeys.has(`cc-${sheetId}`)) sum += units;
    }
    return sum;
  }, [unitsBySheet, centersForNegocio, centerOptionsAll]);

  const custoPeriod = useMemo(() => {
    if (data) {
      return { from: data.anomesFrom, to: data.anomesTo, label: data.safraLabel };
    }
    return safraAnomesRange(safra?.code ?? "25/26", safra?.label ?? "Safra");
  }, [data, safra]);

  const tons = useMemo(() => {
    const selectedRow = (data?.views.safra ?? []).find((row) => row.key === `safra-${reportSafraId}`);
    if (selectedRow?.tons != null && selectedRow.tons > 0) return selectedRow.tons;
    return moagemFromKpis(kpis);
  }, [data, kpis, reportSafraId]);

  const tabBar = (
    <div className="kind-toggle no-print" style={{ paddingBottom: 4, flexWrap: "wrap" }}>
      {MAIN_TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`btn ${mainTab === t.id ? "primary" : ""}`}
          onClick={() => setMainTab(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );

  if (mainTab === "custo") {
    return (
      <PageShell embedded={embedded}>
        {tabBar}
        <CustoDashboard
          anomesFrom={custoPeriod.from}
          anomesTo={custoPeriod.to}
          safraLabel={custoPeriod.label}
          safraId={reportSafraId || safraId}
        />
      </PageShell>
    );
  }

  if (mainTab === "estagio") {
    return (
      <PageShell embedded={embedded}>
        <div className="estagio-producao-view">
          {tabBar}
          <EstagioProducaoPanel
            anomesFrom={custoPeriod.from}
            anomesTo={custoPeriod.to}
            safraLabel={custoPeriod.label}
            safraId={reportSafraId || safraId}
          />
        </div>
      </PageShell>
    );
  }

  if (mainTab === "colheita") {
    return (
      <PageShell embedded={embedded}>
        <div className="custo-colheita-view">
          {tabBar}
          <CustoColheitaPanel
            safraId={reportSafraId || safraId}
            safraLabel={custoPeriod.label}
            anoSafra={Math.floor(custoPeriod.from / 100)}
            anomesInicio={custoPeriod.from}
            anomesFim={custoPeriod.to}
          />
        </div>
      </PageShell>
    );
  }

  if (mainTab === "consultaRateio") {
    return (
      <PageShell embedded={embedded}>
        {tabBar}
        <ConsultaRateio
          anomesFrom={custoPeriod.from}
          anomesTo={custoPeriod.to}
          safraLabel={custoPeriod.label}
        />
      </PageShell>
    );
  }

  if (err) {
    return (
      <PageShell embedded={embedded}>
        {tabBar}
        <p className="lead" style={{ color: "var(--danger)" }}>
          Não foi possível consultar o realizado: {err}
        </p>
      </PageShell>
    );
  }

  if (!filtered) {
    return (
      <PageShell embedded={embedded}>
        {tabBar}
        <p>Consultando o realizado no Oracle…</p>
      </PageShell>
    );
  }

  const report = filtered;
  const visibleMonthIndexes =
    selectedTableMonth == null ? report.months.map((_, index) => index) : [selectedTableMonth];
  const visibleMonths = visibleMonthIndexes.map((index) => report.months[index]).filter(Boolean);
  const isResumo = metric === "resumo";
  const isSafraView = view === "safra";
  const safraRows = (report.views.safra ?? []).filter(
    (row) => !selectedSafras.length || selectedSafras.includes(row.key),
  );
  const empenhoOptions = categoryRows.flatMap((category) => (category.sources ?? []).map((source) => ({ key: source.key, label: source.label, category: category.label })));
  const filteredCategoryRows = selectedTableEmpenho ? categoryRows.flatMap((category) => {
    const source = (category.sources ?? []).find((item) => item.key === selectedTableEmpenho);
    return source ? [{ ...category, ...totalsFromRows([source], report.months), orcado: source.orcado, realizado: source.realizado, variacao: source.variacao, orcadoTotal: source.orcadoTotal, realizadoTotal: source.realizadoTotal, variacaoTotal: source.variacaoTotal, sources: [source] }] : [];
  }) : categoryRows;
  const rows = view === "activity"
    ? []
    : (view === "category" ? filteredCategoryRows : isSafraView ? safraRows : [...(report.views[view] ?? [])])
      .filter(hasVisibleCompareValue);
  const header =
    view === "activity"
      ? "Centro / categoria / atividade"
      : (VIEWS.find((item) => item.id === view)?.label ?? "Centro de custo");
  const activityLeaves = activityTree.flatMap((center) =>
    center.categories.flatMap((category) => category.activities),
  );
  const scoped =
    view === "activity"
      ? {
          totals: {
            orcado: report.months.map((_, i) =>
              activityLeaves.reduce((sum, row) => sum + (row.orcado[i] ?? 0), 0),
            ),
            realizado: report.months.map((_, i) =>
              activityLeaves.reduce((sum, row) => sum + (row.realizado[i] ?? 0), 0),
            ),
            variacao: report.months.map((_, i) =>
              activityLeaves.reduce((sum, row) => sum + (row.variacao[i] ?? 0), 0),
            ),
          },
          totalOrcado: activityLeaves.reduce((sum, row) => sum + row.orcadoTotal, 0),
          totalRealizado: activityLeaves.reduce((sum, row) => sum + row.realizadoTotal, 0),
          totalVariacao: activityLeaves.reduce((sum, row) => sum + row.variacaoTotal, 0),
        }
      : view === "category"
        ? totalsFromRows(rows, report.months)
        : isSafraView
        ? totalsFromRows(safraRows, report.months)
        : report;
  const hideMonthlyOrcadoTotals =
    isSafraView && !(scoped.totals.orcado ?? []).some((value) => value);
  const options = centerOptions;
  const negocioFilterOptions = negocioOptions();
  const activityOptions = usedAssociatedActivities(
    report.contributions ?? [],
    data?.realizadoByActivity ?? [],
  );
  const safraOptions = (data?.views.safra ?? []).map((row) => ({ key: row.key, label: row.label }));
  const unitsOrcado = unitsFromKpis(kpis);
  const realizadoUnitsFor = (sheetId?: number) => {
    if (sheetId != null) return unitsBySheet.get(sheetId) ?? 0;
    return unitsRealizadoScoped;
  };

  const emptyColSpan = isResumo
    ? 7
    : metric === "comparativo"
      ? report.months.length * 2 + 5
      : report.months.length + 2;
  const summaryTotals = {
    orcadoTotal: scoped.totalOrcado,
    realizadoTotal: scoped.totalRealizado,
    tons: isSafraView ? safraRows.reduce((sum, row) => sum + (row.tons ?? 0), 0) : undefined,
  };

  return (
    <PageShell embedded={embedded}>
      {tabBar}
      <ConsultaProgressBar active={loading} label="Carregando comparativo da safra…" className="consulta-progress--compact" />
      <div className="kind-toggle no-print orcado-safra-filter">
        <span className="toggle-caption">Período safra</span>
        <select
          className="safra-pick"
          value={reportSafraId || ""}
          aria-label="Período de safra do comparativo"
          onChange={(e) => {
            const value = e.target.value;
            if (value === "__new__") {
              go({ kind: "safras" });
              return;
            }
            setReportSafraId(Number(value));
          }}
        >
          {safras.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
          <option value="__new__">+ Nova safra…</option>
        </select>
        {data?.anomesFrom && data?.anomesTo ? (
          <span className="orcado-safra-range">
            Realizado Oracle: {String(data.anomesFrom).slice(0, 4)}/{String(data.anomesFrom).slice(4)} a{" "}
            {String(data.anomesTo).slice(0, 4)}/{String(data.anomesTo).slice(4)}
          </span>
        ) : null}
      </div>
      {!isSafraView ? (
        <OrcadoRealizadoDashboard
          report={report}
          rows={report.grupoGasto ?? []}
          selectedMonths={selectedTableMonth == null ? [] : [selectedTableMonth]}
          safraLabel={report.safraLabel}
          selectedNegocio={selectedNegocios[0] ?? ""}
          onSelectedNegocio={(key) => {
            setSelectedNegocios(key ? [key] : []);
            setSelected([]);
          }}
          negocioOptions={negocioFilterOptions}
          selectedCenter={selected[0] ?? ""}
          onSelectedCenter={(key) => setSelected(key ? [key] : [])}
          centerOptions={centerOptions}
          view={view}
          onViewChange={(next) => { setView(next); if (next !== "category") setSelectedTableEmpenho(""); }}
        />
      ) : null}
      {isResumo && !isSafraView ? (
          <div className="kpis">
            <div className="kpi">
              <span>Plantio (Un orçado)</span>
              <strong>{unitsOrcado > 0 ? `${formatQty(unitsOrcado)} ha` : "—"}</strong>
            </div>
            <div className="kpi">
              <span>Un realizado</span>
              <strong>{unitsRealizadoScoped > 0 ? formatQty(unitsRealizadoScoped) : "—"}</strong>
            </div>
            <div className="kpi">
              <span>Moagem</span>
              <strong>{tons > 0 ? `${formatQty(tons)} t` : "—"}</strong>
            </div>
          </div>
      ) : null}
      <section className="panel">
        <h3>
          Orçado x realizado
          <span className="panel-h3-actions">
            <small>{formatBRL(scoped.totalOrcado)} vs {formatBRL(scoped.totalRealizado)}</small>
            <PrintButton />
          </span>
        </h3>
        <p className="print-only-meta">
          Orçado x realizado — {VIEWS.find((item) => item.id === view)?.label}
          {isSafraView ? " — por safra" : report.safraLabel ? ` — ${report.safraLabel}` : ""}
          {` — ${METRICS.find((item) => item.id === metric)?.label}`}
          {isResumo && !isSafraView && unitsOrcado > 0 ? ` — plantio ${formatQty(unitsOrcado)} ha` : ""}
          {isResumo && !isSafraView && unitsRealizadoScoped > 0 ? ` — Un realizado ${formatQty(unitsRealizadoScoped)}` : ""}
          {isResumo && !isSafraView && tons > 0 ? ` — moagem ${formatQty(tons)} t` : ""}
        </p>
        {metric === "comparativo" && !isResumo ? (
          <p className="orcado-realizado-legend">
            <span className="orcado-col-swatch">Orçado</span>
            <span className="realizado-col-swatch">Realizado</span>
            <span>
              {isSafraView
                ? "Colunas azuis = orçado · Colunas brancas = realizado no Oracle · safras anteriores usam orçamento anual · ▲ acima do orçado · ▼ abaixo do orçado"
                : "Colunas azuis = orçado da safra · Colunas brancas = realizado no Oracle · ▲ acima do orçado · ▼ abaixo do orçado"}
            </span>
          </p>
        ) : null}
        {isSafraView ? (
          <div className="orcado-visual-filters no-print">
            <label>
              <span>Safra</span>
              <select
                value={selectedSafras[0] ?? ""}
                onChange={(e) => setSelectedSafras(e.target.value ? [e.target.value] : [])}
              >
                <option value="">Todas</option>
                {safraOptions.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
        {view === "activity" && activityOptions.length ? (
          <div className="orcado-visual-filters no-print">
            <label>
              <span>Atividade</span>
              <select
                value={selectedActivities[0] ?? ""}
                onChange={(e) =>
                  setSelectedActivities(e.target.value ? [e.target.value] : [])
                }
                aria-label="Filtrar atividade"
              >
                <option value="">Todas</option>
                {activityOptions.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
        <div className="table-wrap orcado-realizado-wrap">
          <table className={`data resumo orcado-realizado ${metric === "comparativo" ? "comparativo" : ""}`}>
            <thead>
              <tr>
                <th rowSpan={metric === "comparativo" && !isResumo ? 2 : 1}>{header}</th>
                {isResumo ? (
                  <>
                    <th className="month-orcado">Orçado</th>
                    <th>Realizado</th>
                    <th className="month-orcado">R$/un Orçado</th>
                    <th>R$/un Realizado</th>
                    <th className="month-orcado">R$/Ton Orçado</th>
                    <th>R$/Ton Realizado</th>
                  </>
                ) : metric === "comparativo" ? (
                  <>
                    {visibleMonths.map((m) => (
                      <th key={m} className="month month-group" colSpan={2}>
                        {m.slice(0, 3)}
                      </th>
                    ))}
                    <th className="month month-group" colSpan={4}>Total</th>
                  </>
                ) : (
                  <>
                    {visibleMonths.map((m) => (
                      <th
                        key={m}
                        className={`month${metric === "orcado" ? " month-orcado" : ""}`}
                      >
                        {m.slice(0, 3)}
                      </th>
                    ))}
                    <th className={`month${metric === "orcado" ? " month-orcado" : ""}`}>Total</th>
                  </>
                )}
              </tr>
              {metric === "comparativo" && !isResumo ? (
                <tr>
                  {visibleMonths.map((m) => (
                    <Fragment key={m}>
                      <th className="month month-orcado">Orçado</th>
                      <th className="month month-realizado">Realizado</th>
                    </Fragment>
                  ))}
                  <th className="month month-orcado">Orçado</th>
                  <th className="month month-realizado">Realizado</th>
                  <th className="month">Variação</th>
                  <th className="month">%</th>
                </tr>
              ) : null}
            </thead>
            <tbody>
              {view === "activity" ? (
                <>
                  {activityTree.map((center) => {
                    const centerOpen = openCenters.includes(center.key);
                    const visibleCategories = center.categories
                      .map((category) => ({
                        ...category,
                        activities: category.activities.filter(hasVisibleCompareValue),
                      }))
                      .filter((category) => hasVisibleCompareValue(category) || category.activities.length);
                    if (!hasVisibleCompareValue(center) && !visibleCategories.length) return null;
                    return (
                      <Fragment key={center.key}>
                        <tr className="tree-center">
                          <td className="left">
                            <span className="tree-label">
                              {visibleCategories.length ? (
                                <button
                                  type="button"
                                  className="icon-btn fold-btn"
                                  title={centerOpen ? "Ocultar categorias" : "Ver categorias"}
                                  onClick={() =>
                                    setOpenCenters((current) => toggleKey(current, center.key))
                                  }
                                >
                                  {centerOpen ? "▾" : "▸"}
                                </button>
                              ) : (
                                <span className="tree-spacer" />
                              )}
                              {center.label}
                            </span>
                          </td>
                          {isResumo ? (
                            <SummaryCells
                              row={center}
                              unitsOrcado={unitsOrcado}
                              unitsRealizado={realizadoUnitsFor(center.sheetId)}
                              tons={tons}
                            />
                          ) : (
                            <CompareCells row={center} months={visibleMonths} monthIndexes={visibleMonthIndexes} metric={metric} />
                          )}
                        </tr>
                        {visibleCategories.map((category) => {
                          const categoryOpen = openCategories.includes(category.key);
                          const activities = category.activities;
                          return (
                            <Fragment key={category.key}>
                              <tr
                                className={`tree-activity${centerOpen ? "" : " is-collapsed"}`}
                              >
                                <td className="left">
                                  <span className="tree-label">
                                    {activities.length ? (
                                      <button
                                        type="button"
                                        className="icon-btn fold-btn"
                                        title={
                                          categoryOpen ? "Ocultar atividades" : "Ver atividades"
                                        }
                                        onClick={() =>
                                          setOpenCategories((current) =>
                                            toggleKey(current, category.key),
                                          )
                                        }
                                      >
                                        {categoryOpen ? "▾" : "▸"}
                                      </button>
                                    ) : (
                                      <span className="tree-spacer" />
                                    )}
                                    {category.label}
                                  </span>
                                </td>
                                {isResumo ? (
                                  <SummaryCells
                                    row={category}
                                    unitsOrcado={unitsOrcado}
                                    unitsRealizado={realizadoUnitsFor(center.sheetId)}
                                    tons={tons}
                                  />
                                ) : (
                                  <CompareCells
                                    row={category}
                                    months={visibleMonths}
                                    monthIndexes={visibleMonthIndexes}
                                    metric={metric}
                                  />
                                )}
                              </tr>
                              {activities.map((activity) => (
                                <Fragment key={activity.key}>
                                <tr
                                  className={`tree-material${
                                    centerOpen && categoryOpen ? "" : " is-collapsed"
                                  }`}
                                >
                                  <td className="left">
                                    <span className="tree-label">
                                      <span className="tree-spacer" />
                                      {activity.label}
                                    </span>
                                  </td>
                                  {isResumo ? (
                                    <SummaryCells
                                      row={activity}
                                      unitsOrcado={unitsOrcado}
                                      unitsRealizado={realizadoUnitsFor(center.sheetId)}
                                      tons={tons}
                                    />
                                  ) : (
                                    <CompareCells
                                      row={activity}
                                      months={visibleMonths}
                                      monthIndexes={visibleMonthIndexes}
                                      metric={metric}
                                    />
                                  )}
                                </tr>
                                {(activity.sources ?? []).filter(hasVisibleCompareValue).map((source) => (
                                  <tr
                                    key={source.key}
                                    className={`tree-source${
                                      centerOpen && categoryOpen ? "" : " is-collapsed"
                                    }`}
                                  >
                                    <td className="left">
                                      <span className="tree-label tree-source-label">{source.label}</span>
                                    </td>
                                    {isResumo ? (
                                      <SummaryCells
                                        row={source}
                                        unitsOrcado={unitsOrcado}
                                        unitsRealizado={realizadoUnitsFor(center.sheetId)}
                                        tons={tons}
                                      />
                                    ) : (
                                      <CompareCells
                                        row={source}
                                        months={visibleMonths}
                                        monthIndexes={visibleMonthIndexes}
                                        metric={metric}
                                      />
                                    )}
                                  </tr>
                                ))}
                                </Fragment>
                              ))}
                            </Fragment>
                          );
                        })}
                      </Fragment>
                    );
                  })}
                  {!activityTree.length ? (
                    <tr>
                      <td className="left" colSpan={emptyColSpan}>
                        {selectedActivities.length
                          ? "Nenhuma atividade neste filtro."
                          : "Nenhum valor neste agrupamento. Associe atividades para vê-las aqui."}
                      </td>
                    </tr>
                  ) : null}
                </>
              ) : view === "category" ? (
                <>
                  {rows.map((row) => {
                    const empenhos = (row.sources ?? []).filter(hasVisibleCompareValue);
                    const categoriaAberta = openCategories.includes(row.key);
                    return (
                      <Fragment key={row.key}>
                        <tr className="tree-center">
                          <td className="left">
                            <span className="tree-label">
                              {empenhos.length ? (
                                <button
                                  type="button"
                                  className="icon-btn fold-btn"
                                  title={categoriaAberta ? "Ocultar empenhos" : "Ver empenhos"}
                                  aria-label={categoriaAberta ? `Ocultar empenhos de ${row.label}` : `Ver empenhos de ${row.label}`}
                                  onClick={() => setOpenCategories((current) => toggleKey(current, row.key))}
                                >
                                  {categoriaAberta ? "▾" : "▸"}
                                </button>
                              ) : <span className="tree-spacer" />}
                              {row.label}
                            </span>
                          </td>
                          {isResumo ? (
                            <SummaryCells row={row} unitsOrcado={unitsOrcado} unitsRealizado={realizadoUnitsFor(row.sheetId)} tons={tons} />
                          ) : (
                            <CompareCells row={row} months={visibleMonths} monthIndexes={visibleMonthIndexes} metric={metric} />
                          )}
                        </tr>
                        {categoriaAberta && empenhos.map((empenho) => (
                          <tr key={empenho.key} className="tree-source">
                            <td className="left">
                              <span className="tree-label tree-source-label"><span className="tree-spacer" />{empenho.label}</span>
                            </td>
                            {isResumo ? (
                              <SummaryCells row={empenho} unitsOrcado={unitsOrcado} unitsRealizado={realizadoUnitsFor(empenho.sheetId)} tons={tons} />
                            ) : (
                              <CompareCells row={empenho} months={visibleMonths} monthIndexes={visibleMonthIndexes} metric={metric} />
                            )}
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                  {!rows.length ? (
                    <tr><td className="left" colSpan={emptyColSpan}>Nenhum valor neste agrupamento.</td></tr>
                  ) : null}
                </>
              ) : (
                <>
                  {rows.map((row) => (
                    <tr key={row.key}>
                      <td className="left">
                        {row.label}
                      </td>
                      {isResumo ? (
                        <SummaryCells
                          row={row}
                          unitsOrcado={isSafraView ? 0 : unitsOrcado}
                          unitsRealizado={isSafraView ? 0 : realizadoUnitsFor(row.sheetId)}
                          tons={row.tons ?? tons}
                        />
                      ) : (
                        <CompareCells row={row} months={visibleMonths} monthIndexes={visibleMonthIndexes} metric={metric} />
                      )}
                    </tr>
                  ))}
                  {!rows.length ? (
                    <tr>
                      <td className="left" colSpan={emptyColSpan}>
                        Nenhum valor neste agrupamento.
                      </td>
                    </tr>
                  ) : null}
                </>
              )}
              <tr className="total-geral">
                <td>Total geral</td>
                {isResumo ? (
                  <SummaryCells
                    row={summaryTotals}
                    unitsOrcado={isSafraView ? 0 : unitsOrcado}
                    unitsRealizado={isSafraView ? 0 : unitsRealizadoScoped}
                    tons={summaryTotals.tons ?? tons}
                  />
                ) : (
                  <CompareTotalsCells
                    totals={scoped.totals}
                    totalOrcado={scoped.totalOrcado}
                    totalRealizado={scoped.totalRealizado}
                    totalVariacao={scoped.totalVariacao}
                    months={visibleMonths}
                    monthIndexes={visibleMonthIndexes}
                    metric={metric}
                    hideMonthlyOrcado={hideMonthlyOrcadoTotals}
                  />
                )}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </PageShell>
  );
}
