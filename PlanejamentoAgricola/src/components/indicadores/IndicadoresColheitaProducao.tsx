import { ConsultaProgressBar } from "../ConsultaProgressBar";
import { useReportAutoRefresh } from "./useReportAutoRefresh";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type IndicadoresColheitaProducaoData,
  type IndicadoresColheitaQualidadeData,
  type RelatorioDiarioProducaoData,
  type ColheitaMaquinaRow,
  type ColheitaCaminhaoRow,
} from "../../api";
import { useApp } from "../../store";
import { safraDefaultRange } from "../colheita/colheita-utils";
import { periodoBiometria } from "../../lib/periodo-biometria";
import { ConsumoCombustivelSection } from "./ConsumoCombustivelSection";
import { FrotaDisponibilidadeDashboard } from "./FrotaDisponibilidadeDashboard";
import { QualidadeColheitaSection } from "./QualidadeColheitaSection";
import { QualidadeEquipamentoFilter, type QualidadeEquipamentoOpcao } from "./QualidadeEquipamentoFilter";
import { QualidadePerdasAnalitico } from "./QualidadePerdasAnalitico";
import { HorasMotorElevadorSection } from "./HorasMotorElevadorSection";
import { ConsumoOleoHidraulicoSection } from "./ConsumoOleoHidraulicoSection";
import { RelatorioDesempenhoColheita, type DesempenhoView } from "./RelatorioDesempenhoColheita";
import type { ComparativoDisponibilidadeMensal } from "../../lib/comparativo-disponibilidade";
import { ParadasColheitaSection } from "./ParadasColheitaSection";
import { ColheitaPowerPointSection } from "./ColheitaPowerPointSection";
import { DashboardCtt } from "./DashboardCtt";
import { EntradaCanaLocal } from "./EntradaCanaLocal";

type ColheitaSubAba =
  | "dashboard-ctt"
  | "frota-disponibilidade"
  | "paradas-colheita"
  | "desempenho-producao"
  | "qualidade-colheita"
  | "consumo-combustivel"
  | "consumo-oleo-hidraulico"
  | "horas-motor-elevador"
  | "powerpoint";
type QualidadeView = "dashboard" | "analitico";

const SUB_ABA_PATHS: Partial<Record<ColheitaSubAba, string>> = {
  "dashboard-ctt": "dashboard-ctt",
  "frota-disponibilidade": "frota-e-disponibilidade",
  "paradas-colheita": "paradas-na-colheita",
  "desempenho-producao": "desempenho-e-producao",
  "qualidade-colheita": "qualidade-colheita",
  "consumo-combustivel": "consumo-de-combustivel",
  "consumo-oleo-hidraulico": "consumo-de-oleo-hidraulico",
};

const DESEMPENHO_VIEW_PATHS: Record<DesempenhoView, string> = {
  producao: "entrada-cana-maquina",
  horas: "horas-trabalhadas-x-horas-paradas",
  ctt: "indicador-ctt",
  disponibilidade: "disponibilidade-mes-safra",
  "periodos-equipamento": "producao-por-equipamento",
  motivos: "motivos-de-producao",
};


function normalizedPathKey(text: string) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function subAbaFromPath(parts?: string[]): ColheitaSubAba | null {
  const key = normalizedPathKey(parts?.[0] ?? "");
  if (key === normalizedPathKey("frota-e-disponibilidade") || key === normalizedPathKey("frota-disponibilidade")) return "desempenho-producao";
  return (Object.entries(SUB_ABA_PATHS).find(([id, slug]) => key === normalizedPathKey(id) || key === normalizedPathKey(slug ?? ""))?.[0] ??
    null) as ColheitaSubAba | null;
}

function desempenhoViewFromPath(parts?: string[]): DesempenhoView | null {
  const key = normalizedPathKey(parts?.[1] ?? parts?.[0] ?? "");
  if (key === normalizedPathKey("frota-e-disponibilidade") || key === normalizedPathKey("frota-disponibilidade")) return "motivos";
  return (Object.entries(DESEMPENHO_VIEW_PATHS).find(([id, slug]) => key === normalizedPathKey(id) || key === normalizedPathKey(slug ?? ""))?.[0] ??
    null) as DesempenhoView | null;
}

function todayLocalIso() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function desempenhoPeriodoAtual() {
  const today = new Date();
  return {
    from: `${today.getFullYear()}-09-01`,
    to: todayLocalIso(),
  };
}

export function IndicadoresColheitaProducao({
  initialSubPath,
  onSubNavigate,
}: {
  initialSubPath?: string[];
  onSubNavigate?: (subPath: string[]) => void;
}) {
  const { safra } = useApp();
  const defaults = useMemo(() => safraDefaultRange(safra?.code), [safra?.code]);
  const desempenhoDefaults = useMemo(() => desempenhoPeriodoAtual(), []);
  const [dataInicio, setDataInicio] = useState(defaults.from);
  const [dataFim, setDataFim] = useState(defaults.to);

  const initialSubAba = useMemo(() => subAbaFromPath(initialSubPath), [initialSubPath]);
  const initialDesempenhoView = useMemo(() => desempenhoViewFromPath(initialSubPath), [initialSubPath]);
  const [subAba, setSubAba] = useState<ColheitaSubAba>(initialSubAba ?? "desempenho-producao");
  useEffect(() => {
    if (subAba === "qualidade-colheita") return;
    setDataInicio(defaults.from);
    setDataFim(defaults.to);
  }, [defaults.from, defaults.to]);

  useEffect(() => {
    if (subAba !== "qualidade-colheita") return;
    const periodo = periodoBiometria();
    setDataInicio(periodo.inicio);
    setDataFim(periodo.fim);
  }, [subAba]);
  const [frotaData, setFrotaData] = useState<IndicadoresColheitaProducaoData | null>(null);
  const [periodData, setPeriodData] = useState<IndicadoresColheitaProducaoData | null>(null);
  const [qualidadeData, setQualidadeData] = useState<IndicadoresColheitaQualidadeData | null>(null);
  const [periodoQualidadeAplicado,setPeriodoQualidadeAplicado]=useState<{inicio:string;fim:string}|null>(null);
  const [revisaoQualidade,setRevisaoQualidade]=useState(0);
  const [relatorioDiarioData, setRelatorioDiarioData] = useState<RelatorioDiarioProducaoData | null>(null);
  const [producaoData, setProducaoData] = useState<IndicadoresColheitaProducaoData | null>(null);
  const [entradaLocal, setEntradaLocal] = useState<{ rows: ColheitaMaquinaRow[]; caminhoes: ColheitaCaminhaoRow[] | null | "erro"; inicio: string; fim: string; situacaoTags: "consultando" | "atualizadas" | "indisponiveis" } | null>(null);
  const [completandoEntrada, setCompletandoEntrada] = useState(false);
  const desempenhoReqRef = useRef(0);
  const [horasData, setHorasData] = useState<IndicadoresColheitaProducaoData | null>(null);
  const [cttData, setCttData] = useState<IndicadoresColheitaProducaoData | null>(null);
  const [desempenhoView, setDesempenhoView] = useState<DesempenhoView>(initialDesempenhoView ?? (initialSubAba ? "producao" : "motivos"));
  const [dispCompData, setDispCompData] = useState<ComparativoDisponibilidadeMensal | null>(null);
  const [loadingFrota, setLoadingFrota] = useState(false);
  const [loadingPeriod, setLoadingPeriod] = useState(false);
  const [loadingDesempenho, setLoadingDesempenho] = useState(false);
  const [errFrota, setErrFrota] = useState<string | null>(null);
  const [errPeriod, setErrPeriod] = useState<string | null>(null);
  const qualTipo = 81;
  const [qualEquipOpcoes, setQualEquipOpcoes] = useState<QualidadeEquipamentoOpcao[]>([]);
  const [qualEquipSelected, setQualEquipSelected] = useState<Set<number>>(() => new Set());
  const [qualidadeView, setQualidadeView] = useState<QualidadeView>("dashboard");
  const [qualidadeConsultToken, setQualidadeConsultToken] = useState(0);
  const [horasConsultToken, setHorasConsultToken] = useState(0);
  const [oleoConsultToken, setOleoConsultToken] = useState(0);
  const [paradasConsultToken, setParadasConsultToken] = useState(0);
  const [loadingQualidade, setLoadingQualidade] = useState(false);
  const [loadingHoras, setLoadingHoras] = useState(false);
  const [loadingOleo, setLoadingOleo] = useState(false);
  const [loadingParadas, setLoadingParadas] = useState(false);
  const [qualidadeConsultada, setQualidadeConsultada] = useState(false);
  const qualidadeSemFiltroRef = useRef<IndicadoresColheitaQualidadeData | null>(null);
  const qualidadeReqRef = useRef(0);
  const qualFilterKeyRef = useRef<string | null>(null);

  const refDate = useMemo(() => new Date().toISOString().slice(0, 10), []);

  useEffect(() => {
    if (subAba !== "desempenho-producao") return;
    setDataInicio(desempenhoDefaults.from);
    setDataFim(desempenhoDefaults.to);
  }, [desempenhoDefaults.from, desempenhoDefaults.to, subAba]);

  useEffect(() => {
    if (initialSubAba) setSubAba(initialSubAba);
  }, [initialSubAba]);

  useEffect(() => {
    if (initialDesempenhoView) setDesempenhoView(initialDesempenhoView);
  }, [initialDesempenhoView]);

  const navigateSubAba = useCallback(
    (next: ColheitaSubAba) => {
      desempenhoReqRef.current++;
      setLoadingDesempenho(false);
      setCompletandoEntrada(false);
      setErrPeriod(null);
      setSubAba(next);
      const nextView = next === "desempenho-producao" ? desempenhoView : null;
      onSubNavigate?.(nextView ? [(SUB_ABA_PATHS[next] ?? "frota-e-disponibilidade"), DESEMPENHO_VIEW_PATHS[nextView]] : [(SUB_ABA_PATHS[next] ?? "frota-e-disponibilidade")]);
    },
    [desempenhoView, onSubNavigate],
  );

  const navigateDesempenhoView = useCallback(
    (next: DesempenhoView) => {
      desempenhoReqRef.current++;
      setLoadingDesempenho(false);
      setCompletandoEntrada(false);
      setErrPeriod(null);
      setDesempenhoView(next);
      onSubNavigate?.([(SUB_ABA_PATHS["desempenho-producao"] ?? "desempenho-e-producao"), DESEMPENHO_VIEW_PATHS[next]]);
    },
    [onSubNavigate],
  );

  const qualEquipamentosFiltro = useMemo(() => {
    if (!qualEquipSelected.size || qualEquipSelected.size === qualEquipOpcoes.length) return undefined;
    return [...qualEquipSelected];
  }, [qualEquipOpcoes.length, qualEquipSelected]);

  const qualFilterKey = useMemo(
    () => `${qualTipo}:${qualEquipamentosFiltro?.slice().sort((a, b) => a - b).join(",") ?? ""}`,
    [qualTipo, qualEquipamentosFiltro],
  );

  const applyQualidadeEquipFilter = useCallback(
    async (filtro?: number[]) => {
      if (!dataInicio || !dataFim || !qualidadeSemFiltroRef.current) return;
      const reqId = ++qualidadeReqRef.current;
      try {
        setLoadingQualidade(true);
        if (!filtro?.length && qualTipo === 81) {
          if (reqId !== qualidadeReqRef.current) return;
          setQualEquipOpcoes(qualidadeSemFiltroRef.current.equipamentosOpcoes ?? []);
          setQualidadeData(qualidadeSemFiltroRef.current);
          return;
        }
        const qualidade = await api.indicadoresColheitaQualidade({
          codTipoEquipamento: qualTipo,
          dataInicio,
          dataFim,
          codEquipamentos: filtro,
        });
        if (reqId !== qualidadeReqRef.current) return;
        setQualEquipOpcoes(qualidade.equipamentosOpcoes ?? []);
        setQualidadeData(qualidade);
      } catch (e) {
        if (reqId !== qualidadeReqRef.current) return;
        setErrPeriod(e instanceof Error ? e.message : String(e));
      } finally {
        if (reqId === qualidadeReqRef.current) setLoadingQualidade(false);
      }
    },
    [dataInicio, dataFim, qualTipo],
  );

  const loadFrota = useCallback(async () => {
    try {
      setLoadingFrota(true);
      setErrFrota(null);
      const result = await api.indicadoresColheitaProducaoFrota({ refDate });
      setFrotaData(result);
    } catch (e) {
      setFrotaData(null);
      setErrFrota(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingFrota(false);
    }
  }, [refDate]);

  const loadPeriod = useCallback(async () => {
    try {
      setLoadingPeriod(true);
      setErrPeriod(null);
      qualFilterKeyRef.current = null;
      if (subAba === "qualidade-colheita") {
        if (qualidadeView === "analitico") {
          setQualidadeConsultToken((token) => token + 1);
          return;
        }
        const reqId = ++qualidadeReqRef.current;
        const base = await api.indicadoresColheitaQualidade({ dataInicio, dataFim, codTipoEquipamento: qualTipo });
        if (reqId !== qualidadeReqRef.current) return;
        qualidadeSemFiltroRef.current = base;
        setQualEquipOpcoes(base.equipamentosOpcoes ?? []);
        const valid = new Set((base.equipamentosOpcoes ?? []).map((eq) => eq.codEquipamento));
        const selecionados = qualEquipamentosFiltro?.filter((cod) => valid.has(cod)) ?? [];
        setQualEquipSelected((prev) => new Set([...prev].filter((cod) => valid.has(cod))));
        const qualidade = selecionados.length
          ? await api.indicadoresColheitaQualidade({ dataInicio, dataFim, codTipoEquipamento: qualTipo, codEquipamentos: selecionados })
          : base;
        if (reqId !== qualidadeReqRef.current) return;
        setQualidadeData(qualidade);
        setPeriodoQualidadeAplicado({inicio:dataInicio,fim:dataFim});
        setRevisaoQualidade(n=>n+1);
        setQualidadeConsultada(true);
        qualFilterKeyRef.current = qualFilterKey;
        setQualidadeConsultToken((token) => token + 1);
        return;
      }
      const [result, relatorioDiario] = await Promise.all([
        api.indicadoresColheitaProducao({
          dataInicio,
          dataFim,
          refDate: dataFim,
        }),
        subAba === "consumo-combustivel"
          ? Promise.resolve(null)
          : api.indicadoresRelatorioDiarioProducao({
              data: dataFim,
              dataInicio,
              safraInicio: defaults.from,
            }),
      ]);
      qualidadeSemFiltroRef.current = result.qualidade ?? null;
      setPeriodData(result);
      setRelatorioDiarioData(relatorioDiario);
      setQualidadeConsultada(Boolean(result.qualidade));
      if (result.qualidade?.equipamentosOpcoes?.length) {
        setQualEquipOpcoes(result.qualidade.equipamentosOpcoes);
        setQualEquipSelected((prev) => {
          if (!prev.size) return prev;
          const valid = new Set(result.qualidade!.equipamentosOpcoes!.map((eq) => eq.codEquipamento));
          const next = new Set([...prev].filter((cod) => valid.has(cod)));
          return next.size === prev.size ? prev : next;
        });
      }
      qualFilterKeyRef.current = qualFilterKey;
      await applyQualidadeEquipFilter(qualEquipamentosFiltro);
      setQualidadeConsultToken((token) => token + 1);

    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/failed to fetch|network|proxy|ECONNREFUSED|ECONNRESET/i.test(message)) {
        setErrPeriod("Não foi possível consultar a API. Aguarde o servidor reiniciar e clique em Consultar novamente.");
      } else {
        setErrPeriod(message);
      }
    } finally {
      setLoadingPeriod(false);
    }
  }, [applyQualidadeEquipFilter, dataInicio, dataFim, defaults.from, qualEquipamentosFiltro, qualFilterKey, qualidadeView, subAba]);

  const loadDesempenho = useCallback(async (vista: DesempenhoView) => {
    if (vista === "periodos-equipamento" || vista === "motivos") return;
    const req = ++desempenhoReqRef.current;
    let exibiuLocal = false;
    try {
      setLoadingDesempenho(true);
      setErrPeriod(null);
      if (vista === "producao") {
        setProducaoData(null);
        setEntradaLocal(null);
        setCompletandoEntrada(false);
        const local = await api.colheitaEntradaMaquina({ dataInicio, dataFim, somenteLocal: true });
        if (req !== desempenhoReqRef.current) return;
        setEntradaLocal({ rows: local.dados, caminhoes: null, inicio: dataInicio, fim: dataFim, situacaoTags: "consultando" });
        // Consulta os vínculos em paralelo aos demais indicadores: uma falha
        // em outra fonte não deve impedir a identificação das máquinas.
        void api.colheitaEntradaMaquina({ dataInicio, dataFim }).then(result => {
          if (req === desempenhoReqRef.current) setEntradaLocal(atual => atual ? {
            ...atual, rows: result.dados, situacaoTags: result.aviso ? "indisponiveis" : "atualizadas",
          } : atual);
        }).catch(() => {
          if (req === desempenhoReqRef.current) setEntradaLocal(atual => atual ? { ...atual, situacaoTags: "indisponiveis" } : atual);
        });
        void api.colheitaEntradaCaminhao({ dataInicio, dataFim, somenteLocal: true }).then(result => {
          if (req === desempenhoReqRef.current) setEntradaLocal(atual => atual ? { ...atual, caminhoes: result.dados } : atual);
        }).catch(() => {
          if (req === desempenhoReqRef.current) setEntradaLocal(atual => atual ? { ...atual, caminhoes: "erro" } : atual);
        });
        exibiuLocal = true;
        setLoadingDesempenho(false);
        setCompletandoEntrada(true);
      }
      if (vista === "disponibilidade") {
        const result = await api.indicadoresDisponibilidadeComparativoMensal({
          safraCode: safra?.code,
          dataFim,
        });
        if (req !== desempenhoReqRef.current) return;
        setDispCompData(result);
        return;
      }
      const result = await api.indicadoresColheitaProducao({
        dataInicio,
        dataFim,
        refDate: dataFim,
        modo: vista === "horas" ? "horas" : vista === "ctt" ? "ctt" : "entrada",
      });
      if (req !== desempenhoReqRef.current) return;
      if (vista === "horas") setHorasData(result);
      else if (vista === "ctt") setCttData(result);
      else setProducaoData(result);
    } catch (e) {
      if (req !== desempenhoReqRef.current) return;
      const message = e instanceof Error ? e.message : String(e);
      if (exibiuLocal) {
        setErrPeriod("Os dados locais estão disponíveis. Não foi possível completar os indicadores com os dados do Oracle.");
      } else if (/failed to fetch|network|proxy|ECONNREFUSED|ECONNRESET/i.test(message)) {
        setErrPeriod("Não foi possível consultar a API. Aguarde o servidor reiniciar e clique em Consultar novamente.");
      } else {
        setErrPeriod(message);
      }
    } finally {
      if (req === desempenhoReqRef.current) {
        setLoadingDesempenho(false);
        setCompletandoEntrada(false);
      }
    }
  }, [dataFim, dataInicio, safra?.code]);

  // Ao abrir esta visão, carregue o retrato local mesmo que outra visão tenha
  // apresentado erro de Oracle. Mudanças nos campos de data continuam sendo
  // aplicadas pelo botão Consultar.
  const loadDesempenhoRef = useRef(loadDesempenho);
  loadDesempenhoRef.current = loadDesempenho;
  useEffect(() => {
    if (subAba === "desempenho-producao" && desempenhoView === "producao" && !producaoData && !entradaLocal) {
      void loadDesempenhoRef.current("producao");
    }
  }, [subAba, desempenhoView]);

  useEffect(() => {
    if (!qualidadeConsultada || subAba !== "qualidade-colheita") return;
    if (qualFilterKeyRef.current === null) {
      qualFilterKeyRef.current = qualFilterKey;
      return;
    }
    if (qualFilterKeyRef.current === qualFilterKey) return;
    qualFilterKeyRef.current = qualFilterKey;
    const timer = window.setTimeout(() => {
      void applyQualidadeEquipFilter(qualEquipamentosFiltro);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    applyQualidadeEquipFilter,
    qualEquipamentosFiltro,
    qualFilterKey,
    qualidadeConsultada,
    subAba,
  ]);

  useEffect(() => {
    if (subAba !== "desempenho-producao" || desempenhoView !== "motivos") return;
    void loadFrota();
  }, [loadFrota, subAba, desempenhoView]);

  useReportAutoRefresh(async () => {
    if (subAba === "desempenho-producao" && desempenhoView === "motivos" && !loadingFrota) await loadFrota();
    if (subAba === "qualidade-colheita" && !loadingPeriod && !loadingQualidade) await loadPeriod();
    if (subAba === "desempenho-producao" && desempenhoView !== "ctt" && desempenhoView !== "periodos-equipamento" && desempenhoView !== "motivos" && !loadingDesempenho) {
      await loadDesempenho(desempenhoView);
    }
  });

  return (
    <>
      <div className="kind-toggle indicadores-colheita-subtabs">
        <button
          type="button"
          className={`btn${subAba === "dashboard-ctt" ? " primary" : ""}`}
          onClick={() => navigateSubAba("dashboard-ctt")}
        >
          Dashboard CTT
        </button>
        <button
          type="button"
          className={`btn${subAba === "desempenho-producao" ? " primary" : ""}`}
          onClick={() => navigateSubAba("desempenho-producao")}
        >
          Desempenho e produção
        </button>
        <button
          type="button"
          className={`btn${subAba === "paradas-colheita" ? " primary" : ""}`}
          onClick={() => navigateSubAba("paradas-colheita")}
        >
          Paradas na colheita
        </button>
        <button
          type="button"
          className={`btn${subAba === "qualidade-colheita" ? " primary" : ""}`}
          onClick={() => navigateSubAba("qualidade-colheita")}
        >
          Perdas na colheita
        </button>
        <button
          type="button"
          className={`btn${subAba === "consumo-combustivel" ? " primary" : ""}`}
          onClick={() => navigateSubAba("consumo-combustivel")}
        >
          Consumo de combustível
        </button>
        <button
          type="button"
          className={`btn${subAba === "consumo-oleo-hidraulico" ? " primary" : ""}`}
          onClick={() => navigateSubAba("consumo-oleo-hidraulico")}
        >
          Consumo de óleo hidráulico
        </button>
      </div>

      {errFrota ? (
        <p className="lead" style={{ color: "var(--danger)" }}>
          Frota: {errFrota}
        </p>
      ) : null}

      <section className="panel indicadores-periodo-filter no-print" hidden={subAba === "dashboard-ctt" || (subAba === "desempenho-producao" && desempenhoView === "periodos-equipamento")}>
        <div className="indicadores-periodo-filter-row">
          <strong>Produção no período</strong>
          <label>
            De
            <input
              type="date"
              value={dataInicio}
              onChange={(e) => setDataInicio(e.target.value)}
            />
          </label>
          <label>
            Até
            <input
              type="date"
              value={dataFim}
              onChange={(e) => setDataFim(e.target.value)}
            />
          </label>
          {subAba === "qualidade-colheita" && qualidadeView === "dashboard" ? (
            <QualidadeEquipamentoFilter
              opcoes={qualEquipOpcoes}
              selected={qualEquipSelected}
              onChange={setQualEquipSelected}
              disabled={loadingPeriod}
            />
          ) : null}
          <ConsultaButton
            className="btn primary"
            loading={loadingPeriod || loadingDesempenho || loadingHoras || loadingOleo || loadingParadas}
            onClick={() => {
              if (subAba === "powerpoint") return;
              if (subAba === "horas-motor-elevador") {
                setHorasConsultToken((token) => token + 1);
                return;
              }
              if (subAba === "consumo-oleo-hidraulico") {
                setOleoConsultToken((token) => token + 1);
                return;
              }
              if (subAba === "paradas-colheita") {
                setParadasConsultToken((token) => token + 1);
                return;
              }
              if (subAba === "desempenho-producao") {
                if (desempenhoView === "motivos") { void loadPeriod(); return; }
                void loadDesempenho(desempenhoView);
                return;
              }
              void loadPeriod();
            }}
          >
            {loadingPeriod || loadingDesempenho || loadingHoras || loadingOleo || loadingParadas ? "Consultando…" : "Consultar"}
          </ConsultaButton>
        </div>
        <ConsultaProgressBar
          active={loadingPeriod || loadingDesempenho || loadingQualidade || loadingHoras || loadingOleo || loadingParadas}
          label={
            loadingHoras
              ? "Consultando horas motor/elevador…"
              : loadingOleo
                ? "Consultando consumo de óleo hidráulico…"
                : loadingParadas
                  ? "Consultando paradas da colheita…"
                : loadingDesempenho
                  ? desempenhoView === "horas"
                    ? "Consultando horas trabalhadas…"
                    : desempenhoView === "ctt"
                      ? "Consultando indicador CTT…"
                      : desempenhoView === "disponibilidade"
                        ? "Consultando comparativo de disponibilidade…"
                      : "Consultando entrada de cana máquina…"
                : loadingQualidade
                  ? "Atualizando qualidade da colheita…"
                  : "Consultando produção no período…"
          }
          className="consulta-progress--inline"
        />
      </section>

      {errPeriod ? (
        <p className="lead" style={{ color: "var(--danger)" }}>
          {errPeriod}
        </p>
      ) : null}

      {periodData?.resumo.truncadoEntrada || periodData?.resumo.truncadoHoras ? (
        <p className="lead" style={{ color: "var(--warn, #b8860b)" }}>
          Dados parcialmente truncados — reduza o período se necessário.
        </p>
      ) : null}

      {subAba === "dashboard-ctt" ? (
        <DashboardCtt />
      ) : subAba === "horas-motor-elevador" ? (
        <HorasMotorElevadorSection
          dataInicio={dataInicio}
          dataFim={dataFim}
          consultarToken={horasConsultToken}
          onLoadingChange={setLoadingHoras}
        />
      ) : subAba === "powerpoint" ? (
        <ColheitaPowerPointSection dataInicio={dataInicio} dataFim={dataFim} />
      ) : subAba === "paradas-colheita" ? (
        <ParadasColheitaSection
          dataInicio={dataInicio}
          dataFim={dataFim}
          consultarToken={paradasConsultToken}
          onLoadingChange={setLoadingParadas}
        />
      ) : subAba === "consumo-oleo-hidraulico" ? (
        <ConsumoOleoHidraulicoSection
          dataInicio={dataInicio}
          dataFim={dataFim}
          safraCode={safra?.code}
          consultarToken={oleoConsultToken}
          onLoadingChange={setLoadingOleo}
        />
      ) : subAba === "consumo-combustivel" ? (
        <ConsumoCombustivelSection data={periodData} dataInicio={dataInicio} dataFim={dataFim} />
      ) : subAba === "qualidade-colheita" ? (
        <>
          <div className="kind-toggle qualidade-view-toggle no-print">
            <button
              type="button"
              className={`btn${qualidadeView === "dashboard" ? " primary" : ""}`}
              onClick={() => setQualidadeView("dashboard")}
            >
              Dashboard
            </button>
            <button
              type="button"
              className={`btn${qualidadeView === "analitico" ? " primary" : ""}`}
              onClick={() => setQualidadeView("analitico")}
            >
              Relatório analítico
            </button>
          </div>
          {qualidadeView === "analitico" ? (
            <QualidadePerdasAnalitico
              dataInicio={dataInicio}
              dataFim={dataFim}
              consultarToken={qualidadeConsultToken}
            />
          ) : qualidadeData ? (
            <div data-presentation-revisao-qualidade={revisaoQualidade}
              data-presentation-filters={periodoQualidadeAplicado?JSON.stringify(["De: "+periodoQualidadeAplicado.inicio,"Até: "+periodoQualidadeAplicado.fim]):undefined}>
            <QualidadeColheitaSection
              data={qualidadeData}
              filtroDisabled={loadingPeriod || loadingQualidade}
            />
            </div>
          ) : (
            <p className="lead">Consulte o período para ver a qualidade da colheita.</p>
          )}
        </>
      ) : subAba === "desempenho-producao" ? (
        <RelatorioDesempenhoColheita
          data={desempenhoView === "horas" ? horasData : desempenhoView === "ctt" ? cttData : producaoData}
          dataInicio={dataInicio}
          dataFim={dataFim}
          view={desempenhoView}
          onViewChange={navigateDesempenhoView}
          disponibilidade={dispCompData}
          safraLabel={safra?.code ? `Safra ${safra.code}` : null}
          motivos={<FrotaDisponibilidadeDashboard frotaData={frotaData} periodData={periodData} relatorioDiarioData={relatorioDiarioData} loading={loadingFrota || loadingPeriod} />}
          entradaLocal={entradaLocal ? <><EntradaCanaLocal {...entradaLocal} />{completandoEntrada ? <p role="status" className="lead">Dados locais carregados. Consultando indicadores complementares no Oracle…</p> : null}</> : null}
        />
      ) : null}
    </>
  );
}
import { ConsultaButton } from "../ConsultaButton";
