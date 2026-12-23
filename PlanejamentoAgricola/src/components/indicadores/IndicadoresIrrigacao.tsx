import { ConsultaButton } from "../ConsultaButton";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type IndicadoresIrrigacaoData,
  type IrrigacaoDashboardData,
  type IrrigacaoApontamentoDetalhe,
  type IrrigacaoHorarioDia,
  type IrrigacaoEquipLinha,
} from "../../api";
import { useApp } from "../../store";
import { canInsertAutorgas, PERMISSION_ADMIN } from "../../lib/permissions";
import { safraDefaultRange } from "../colheita/colheita-utils";
import { ConsultaProgressBar } from "../ConsultaProgressBar";
import { PrintButton } from "../PrintButton";
import { IrrigacaoDashboardView } from "./IrrigacaoDashboardView";
import { BalancoHidricoIrrigacao } from "./BalancoHidricoIrrigacao";
import { useReportAutoRefresh } from "./useReportAutoRefresh";
import { baixarImagemHorariosIrrigacao } from "../../lib/irrigacao-horarios-imagem";
import "./irrigacao.css";

type IrrigAba = "equipamentos" | "dashboard" | "controle" | "relatorio-talhao" | "acompanhamento-autorgas" | "balanco-hidrico";

const IRRIGACAO_ABA_PATH: Record<IrrigAba, string> = {
  equipamentos: "equipamentos",
  dashboard: "dashboard",
  controle: "controle",
  "relatorio-talhao": "relatorio-talhao",
  "acompanhamento-autorgas": "acompanhamento-autorgas",
  "balanco-hidrico": "balanco-hidrico",
};

function irrigAbaFromPath(parts?: string[]): IrrigAba | null {
  const key = String(parts?.[0] ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (key === "equipamentos") return "equipamentos";
  if (key === "controle") return "controle";
  if (key === "balanco-hidrico") return "balanco-hidrico";
  if (key === "relatorio-talhao") return "relatorio-talhao";
  // Mantém links antigos funcionando sem reabrir a aba descontinuada.
  if (key === "comparativo-programado-realizado" || key === "comparativo") return "dashboard";
  if (key === "acompanhamento-autorgas" || key === "autorgas") return "acompanhamento-autorgas";
  if (key === "dashboard" || key === "relatorio") return "dashboard";
  return null;
}

function FiltroMultiplo({ titulo, opcoes, selecionados, onChange }: {
  titulo: string; opcoes: Array<{ valor: string; texto: string }>; selecionados: string[]; onChange: (valores: string[]) => void;
}) {
  return <div className="irrig-multifiltro">
    <span>{titulo}</span>
    <details>
      <summary>{selecionados.length ? `${selecionados.length} selecionado(s)` : "Todos"}</summary>
      <div className="irrig-multifiltro-menu">
        <div className="irrig-multifiltro-actions">
          <button type="button" onClick={() => onChange(opcoes.map((opcao) => opcao.valor))}>Selecionar todos</button>
          <button type="button" onClick={() => onChange([])}>Limpar</button>
        </div>
        <div className="irrig-multifiltro-lista">
          {opcoes.map((opcao) => <label key={opcao.valor}><input type="checkbox" checked={selecionados.includes(opcao.valor)} onChange={() => onChange(selecionados.includes(opcao.valor) ? selecionados.filter((valor) => valor !== opcao.valor) : [...selecionados, opcao.valor])} /><span>{opcao.texto}</span></label>)}
          {!opcoes.length ? <span>Nenhuma opção disponível.</span> : null}
        </div>
      </div>
    </details>
  </div>;
}

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function defaultRange() {
  const today = new Date();
  // Controle inicia no setembro mais recente em relação à data final atual.
  // Os campos seguem livres para o usuário alterar antes de consultar.
  const anoInicio = today.getMonth() >= 8 ? today.getFullYear() : today.getFullYear() - 1;
  return { from: `${anoInicio}-09-01`, to: localToday() };
}

function fmtNum(n: number | null | undefined, digits = 2) {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("pt-BR", { maximumFractionDigits: digits });
}

function fmtPct(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${(n * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}%`;
}

function fmtHoras(h: number | null | undefined) {
  if (h == null || !Number.isFinite(h)) return "—";
  const totalMin = Math.round(h * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${hh}:${mm}`;
}

function labelEquipamento(cod: number, descricao: string) {
  const code = String(cod);
  const desc = descricao.trim();
  if (!desc || desc.startsWith(code)) return desc || code;
  return `${code} - ${desc}`;
}

function fmtDate(iso: string) {
  return iso.split("-").reverse().join("/");
}

function efiTone(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "";
  if (n < 0.85) return "irrig-efi-bad";
  return "irrig-efi-good";
}

function HorizBars({
  items,
  valueKey,
  labelKey,
  className,
  mostrarRanking = false,
}: {
  items: Array<Record<string, string | number>>;
  valueKey: string;
  labelKey: string;
  className?: string;
  mostrarRanking?: boolean;
}) {
  if (!items.length) return <p className="irrig-empty">Sem dados.</p>;
  const max = Math.max(...items.map((i) => Number(i[valueKey]) || 0), 1);
  return (
    <div className={`irrig-bars${className ? ` ${className}` : ""}`}>
      {items.map((item, index) => (
        <div
          key={String(item[labelKey])}
          className="irrig-bar-row"
          title={`${item[labelKey]}: ${fmtHoras(Number(item[valueKey]))}`}
        >
          <span>{mostrarRanking && <strong className="irrig-rank">{index + 1}º</strong>}{item[labelKey]}</span>
          <div>
            <i style={{ width: `${(Number(item[valueKey]) / max) * 100}%` }} />
            <b>{fmtHoras(Number(item[valueKey]))}</b>
          </div>
        </div>
      ))}
    </div>
  );
}

function CampoChart({ items }: { items: IndicadoresIrrigacaoData["eficienciaPorCampo"] }) {
  if (!items.length) return <p className="irrig-empty">Sem dados por campo.</p>;
  const maxPct = Math.max(
    ...items.flatMap((row) => [(row.efiArea ?? 0) * 100, (row.efiHoras ?? 0) * 100]),
    100,
  );
  return (
    <div className="irrig-campo-chart">
      <div className="irrig-campo-legend">
        <span>
          <i className="irrig-campo-area" /> %Efi area aplicada
        </span>
        <span>
          <i className="irrig-campo-horas" /> %Efi Horas
        </span>
      </div>
      <div className="irrig-campo-cols">
        {items.map((row) => (
          <div key={row.campo} className="irrig-campo-col">
            <span className="irrig-campo-label">{row.campo}</span>
            <div className="irrig-campo-bars">
              <div className="irrig-campo-item">
                <em>{fmtPct(row.efiArea)}</em>
                <div className="irrig-campo-track">
                  <div
                    className="irrig-campo-bar irrig-campo-area"
                    style={{ height: `${Math.min(100, ((row.efiArea ?? 0) * 100) / maxPct) * 100}%` }}
                  />
                </div>
              </div>
              <div className="irrig-campo-item">
                <em>{fmtPct(row.efiHoras)}</em>
                <div className="irrig-campo-track">
                  <div
                    className="irrig-campo-bar irrig-campo-horas"
                    style={{ height: `${Math.min(100, ((row.efiHoras ?? 0) * 100) / maxPct) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function groupByTipo(rows: IrrigacaoEquipLinha[]) {
  const map = new Map<string, IrrigacaoEquipLinha[]>();
  for (const row of rows) {
    map.set(row.tipo, [...(map.get(row.tipo) ?? []), row]);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
}

function sumLinhas(rows: IrrigacaoEquipLinha[]): IrrigacaoEquipLinha {
  const areaProgramada = rows.reduce((s, r) => s + r.areaProgramada, 0);
  const areaAplicada = rows.reduce((s, r) => s + r.areaAplicada, 0);
  const hrsProgramada = rows.reduce((s, r) => s + r.hrsProgramada, 0);
  const hrsTrabalhadas = rows.reduce((s, r) => s + r.hrsTrabalhadas, 0);
  const hrsParadas = rows.reduce((s, r) => s + r.hrsParadas, 0);
  const volumeWeighted = rows.reduce((s, r) => s + (r.mmHa ?? 0) * r.areaAplicada, 0);
  const horasPotenciais = rows.reduce((s, r) => s + r.horasPotenciais, 0);
  const horasOficina = rows.reduce((s, r) => s + r.horasOficina, 0);
  const mmProgramadoPeso = rows.reduce((s, r) => s + (r.mmHaProgramado != null ? r.areaProgramada : 0), 0);
  const mmProgramadoTotal = rows.reduce((s, r) => s + (r.mmHaProgramado ?? 0) * r.areaProgramada, 0);
  const velocidadeProgramadaPeso = rows.reduce((s, r) => s + (r.velocidadeProgramada != null ? r.areaProgramada : 0), 0);
  const velocidadeProgramadaTotal = rows.reduce((s, r) => s + (r.velocidadeProgramada ?? 0) * r.areaProgramada, 0);
  const velocidadeRealizadaPeso = rows.reduce((s, r) => s + (r.velocidadeRealizada != null ? r.areaAplicada : 0), 0);
  const velocidadeRealizadaTotal = rows.reduce((s, r) => s + (r.velocidadeRealizada ?? 0) * r.areaAplicada, 0);
  return {
    tipo: "Total",
    codEquipamento: 0,
    areaProgramada,
    areaAplicada,
    hrsProgramada,
    hrsTrabalhadas,
    hrsParadas,
    efiArea: areaProgramada > 0 ? areaAplicada / areaProgramada : null,
    efiHoras: hrsProgramada > 0 ? hrsTrabalhadas / hrsProgramada : null,
    disponibilidade:
      horasPotenciais > 0 ? (Math.max(horasPotenciais - horasOficina, 0) / horasPotenciais) * 100 : null,
    horasPotenciais,
    horasOficina,
    mmHa: areaAplicada > 0 ? volumeWeighted / areaAplicada : null,
    mmHaProgramado: mmProgramadoPeso > 0 ? mmProgramadoTotal / mmProgramadoPeso : null,
    velocidadeProgramada: velocidadeProgramadaPeso > 0 ? velocidadeProgramadaTotal / velocidadeProgramadaPeso : null,
    velocidadeRealizada: velocidadeRealizadaPeso > 0 ? velocidadeRealizadaTotal / velocidadeRealizadaPeso : null,
  };
}

export function IndicadoresIrrigacao({
  initialSubPath,
  onSubNavigate,
}: {
  initialSubPath?: string[];
  onSubNavigate?: (subPath: string[]) => void;
}) {
  const { safra, authUser } = useApp();
  const safraRange = useMemo(() => safraDefaultRange(safra?.code), [safra?.code]);
  const controleRange = useMemo(() => defaultRange(), []);
  const initialAba = useMemo(() => irrigAbaFromPath(initialSubPath), [initialSubPath]);
  const [aba, setAba] = useState<IrrigAba>(initialAba ?? "dashboard");
  const [dataInicio, setDataInicio] = useState((initialAba === "controle" || initialAba === "relatorio-talhao") ? controleRange.from : safraRange.from);
  const [dataFim, setDataFim] = useState((initialAba === "controle" || initialAba === "relatorio-talhao") ? controleRange.to : safraRange.to);
  const [codEquipamentos, setCodEquipamentos] = useState<string[]>([]);
  const [codFazendas, setCodFazendas] = useState<string[]>([]);
  const [codTalhoes, setCodTalhoes] = useState<string[]>([]);
  const [campo, setCampo] = useState("");
  const [tipoEquipamento, setTipoEquipamento] = useState("");
  const [data, setData] = useState<IndicadoresIrrigacaoData | null>(null);
  const [dashData, setDashData] = useState<IrrigacaoDashboardData | null>(null);
  const [opcoes, setOpcoes] = useState<IndicadoresIrrigacaoData["opcoes"]>({
    equipamentos: [],
    fazendas: [],
    talhoes: [],
    campos: [],
    tipos: [],
  });
  const [consultado, setConsultado] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opcoesErr, setOpcoesErr] = useState<string | null>(null);
  const [detalheEquipamento, setDetalheEquipamento] = useState<IrrigacaoEquipLinha | null>(null);
  const [apontamentos, setApontamentos] = useState<IrrigacaoApontamentoDetalhe[]>([]);
  const [detalhesLoading, setDetalhesLoading] = useState(false);
  const [detalhesError, setDetalhesError] = useState<string | null>(null);
  const [relatorioHorarios, setRelatorioHorarios] = useState<IrrigacaoHorarioDia[] | null>(null);
  const [relatorioLoading, setRelatorioLoading] = useState(false);
  const [relatorioError, setRelatorioError] = useState<string | null>(null);
  const [somenteHorariosPendentes, setSomenteHorariosPendentes] = useState(false);
  const [imagemHorariosLoading, setImagemHorariosLoading] = useState(false);
  const [imagemHorariosError, setImagemHorariosError] = useState<string | null>(null);
  const [tabelaAmpliada, setTabelaAmpliada] = useState(false);
  const detalhesRequest = useRef(0);
  const relatorioRequest = useRef(0);
  const busy = useRef(false);
  const autoConsultaPorAba = useRef(new Set<string>());

  useEffect(() => {
    if (!tabelaAmpliada) return;
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const fechar = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !detalheEquipamento && !relatorioHorarios) setTabelaAmpliada(false);
    };
    document.addEventListener("keydown", fechar);
    return () => { document.body.style.overflow = overflowAnterior; document.removeEventListener("keydown", fechar); };
  }, [tabelaAmpliada, detalheEquipamento, relatorioHorarios]);

  useEffect(() => { if (aba !== "controle" || !data) setTabelaAmpliada(false); }, [aba, data]);

  useEffect(() => {
    if (!initialAba) return;
    setAba(initialAba);
    if (initialAba === "controle" || initialAba === "relatorio-talhao") {
      setDataInicio(controleRange.from);
      setDataFim(controleRange.to);
    } else if (initialAba === "dashboard") {
      setDataInicio(safraRange.from);
      setDataFim(safraRange.to);
    }
  }, [controleRange.from, controleRange.to, initialAba, safraRange.from, safraRange.to]);

  useEffect(() => {
    if (aba === "equipamentos") return;
    let cancelled = false;
    setOpcoesErr(null);
    void api
      .indicadoresIrrigacaoOpcoes()
      .then((result) => {
        if (!cancelled) setOpcoes(result);
      })
      .catch((e) => {
        if (!cancelled) {
          setOpcoesErr(e instanceof Error ? e.message : String(e));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [aba === "equipamentos"]);

  const load = useCallback(async () => {
    if ((aba === "acompanhamento-autorgas" || aba === "equipamentos" || aba === "balanco-hidrico")) return;
    if (busy.current) return;
    busy.current = true;
    detalhesRequest.current += 1;
    setDetalheEquipamento(null);
    relatorioRequest.current += 1;
    setRelatorioHorarios(null);
    setLoading(true);
    setError(null);
    try {
      if (aba === "dashboard") {
        const result = await api.indicadoresIrrigacaoDashboard({
          safraCode: safra?.code,
          dataInicio,
          dataFim,
        });
        setDashData(result);
        setConsultado(true);
      } else {
        const result = await api.indicadoresIrrigacao({
          dataInicio,
          dataFim,
          codEquipamentos: codEquipamentos.length ? codEquipamentos : undefined,
          codFazendas,
          codTalhoes,
          campo: campo || undefined,
          tipoEquipamento: tipoEquipamento || undefined,
        });
        setData(result);
        setOpcoes(result.opcoes);
        setConsultado(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [aba, dataInicio, dataFim, codEquipamentos, codFazendas, codTalhoes, campo, tipoEquipamento, safra?.code]);

  useReportAutoRefresh(() => {
    if (!loading) return load();
  });

  // Cada visual da irrigação consulta automaticamente ao ser aberto. Alterações
  // posteriores nos filtros continuam exigindo o botão "Consultar".
  useEffect(() => {
    if (!safra?.code) return;
    // Aguarda a sincronização do período da safra antes da primeira consulta
    // do Dashboard, evitando buscar o intervalo da safra anterior.
    if ((aba === "acompanhamento-autorgas" || aba === "equipamentos" || aba === "balanco-hidrico")) return;
    if (aba === "dashboard" && (dataInicio !== safraRange.from || dataFim !== safraRange.to)) return;
    const chave = `${safra.code}:${aba}`;
    if (autoConsultaPorAba.current.has(chave)) return;
    autoConsultaPorAba.current.add(chave);
    void load();
  }, [aba, dataFim, dataInicio, load, safra?.code, safraRange.from, safraRange.to]);

  const grupos = useMemo(() => groupByTipo(data?.programadoRealizado ?? []), [data?.programadoRealizado]);
  const relatorioPorDia = useMemo(() => {
    const dias = new Map<string, IrrigacaoHorarioDia[]>();
    for (const item of relatorioHorarios ?? []) {
      if (somenteHorariosPendentes && item.situacao === "Apontado todo o dia") continue;
      dias.set(item.data, [...(dias.get(item.data) ?? []), item]);
    }
    return [...dias.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [relatorioHorarios, somenteHorariosPendentes]);
  const totalGeral = useMemo(() => sumLinhas(data?.programadoRealizado ?? []), [data?.programadoRealizado]);
  const equipamentosFiltrados = useMemo(
    () => opcoes.equipamentos.filter((eq) => !tipoEquipamento || eq.tipo === tipoEquipamento),
    [opcoes.equipamentos, tipoEquipamento],
  );
  const gruposTalhao = useMemo(() => {
    type Linha = IndicadoresIrrigacaoData["relatorioTalhoes"][number];
    const grupos = new Map<string, { chave: string; nome: string; linhas: Linha[]; area: number; trabalhadas: number; paradas: number }>();
    const nomes = new Map((data?.opcoes.fazendas ?? []).map((f) => [f.codFazenda, f.descricao]));
    for (const linha of data?.relatorioTalhoes ?? []) {
      const chave = linha.codFazenda == null ? "sem" : String(linha.codFazenda);
      const nome = linha.codFazenda == null ? "Fazenda não informada" : `${nomes.get(linha.codFazenda) ?? "Fazenda"} (${linha.codFazenda})`;
      const grupo = grupos.get(chave) ?? { chave, nome, linhas: [], area: 0, trabalhadas: 0, paradas: 0 };
      grupo.linhas.push(linha);
      grupo.area += linha.areaAplicada;
      grupo.trabalhadas += linha.horasTrabalhadas;
      grupo.paradas += linha.horasParadas;
      grupos.set(chave, grupo);
    }
    return [...grupos.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
      .map((grupo) => ({ ...grupo, linhas: grupo.linhas.sort((a, b) => (a.codTalhao ?? Infinity) - (b.codTalhao ?? Infinity)) }));
  }, [data]);
  const totalTalhoes = useMemo(() => gruposTalhao.reduce((total, grupo) => ({
    area: total.area + grupo.area, trabalhadas: total.trabalhadas + grupo.trabalhadas, paradas: total.paradas + grupo.paradas,
  }), { area: 0, trabalhadas: 0, paradas: 0 }), [gruposTalhao]);
  const equipamentosSet = useMemo(() => new Set(codEquipamentos), [codEquipamentos]);
  const usuarioPodeInserirAutorgas = canInsertAutorgas(authUser?.permissions);
  const navigateAba = (next: IrrigAba) => {
    detalhesRequest.current += 1;
    setDetalheEquipamento(null);
    relatorioRequest.current += 1;
    setRelatorioHorarios(null);
    setAba(next);
    if (next === "dashboard") {
      setDataInicio(safraRange.from);
      setDataFim(safraRange.to);
    } else if (next === "controle" && aba !== "relatorio-talhao") {
      setDataInicio(controleRange.from);
      setDataFim(controleRange.to);
    }
    setConsultado(false);
    setError(null);
    onSubNavigate?.([IRRIGACAO_ABA_PATH[next]]);
  };
  const toggleEquipamento = (cod: string) => {
    setCodEquipamentos((prev) =>
      prev.includes(cod) ? prev.filter((item) => item !== cod) : [...prev, cod].sort((a, b) => Number(a) - Number(b)),
    );
  };
  const abaComFiltrosDetalhados = aba === "controle" || aba === "relatorio-talhao";
  const fecharDetalhes = () => {
    detalhesRequest.current += 1;
    setDetalheEquipamento(null);
  };
  const fecharRelatorio = () => { relatorioRequest.current += 1; setRelatorioHorarios(null); };
  const gerarImagemHorarios = async () => {
    if (!relatorioHorarios?.length || !data) return;
    setImagemHorariosLoading(true);
    setImagemHorariosError(null);
    try {
      await baixarImagemHorariosIrrigacao(
        somenteHorariosPendentes ? relatorioHorarios.filter((item) => item.situacao !== "Apontado todo o dia") : relatorioHorarios,
        data.filtros.dataInicio, data.filtros.dataFim,
      );
    } catch (e) {
      setImagemHorariosError(e instanceof Error ? e.message : String(e));
    } finally {
      setImagemHorariosLoading(false);
    }
  };
  const abrirRelatorio = async () => {
    if (!data) return;
    const request = ++relatorioRequest.current;
    setRelatorioHorarios([]);
    setRelatorioLoading(true);
    setRelatorioError(null);
    setSomenteHorariosPendentes(false);
    setImagemHorariosError(null);
    try {
      const result = await api.indicadoresIrrigacaoHorarios({
        dataInicio: data.filtros.dataInicio,
        dataFim: data.filtros.dataFim,
        codEquipamentos: data.programadoRealizado.map((row) => row.codEquipamento),
      });
      if (request === relatorioRequest.current) setRelatorioHorarios(result);
    } catch (e) {
      if (request === relatorioRequest.current) setRelatorioError(e instanceof Error ? e.message : String(e));
    } finally {
      if (request === relatorioRequest.current) setRelatorioLoading(false);
    }
  };
  const abrirDetalhes = async (row: IrrigacaoEquipLinha) => {
    if (!data) return;
    const request = ++detalhesRequest.current;
    setDetalheEquipamento(row);
    setApontamentos([]);
    setDetalhesError(null);
    setDetalhesLoading(true);
    try {
      const result = await api.indicadoresIrrigacaoApontamentos({
        dataInicio: data.filtros.dataInicio,
        dataFim: data.filtros.dataFim,
        codEquipamento: row.codEquipamento,
        codFazenda: data.filtros.codFazenda,
        codTalhao: data.filtros.codTalhao,
        codFazendas: data.filtros.codFazendas,
        codTalhoes: data.filtros.codTalhoes,
        campo: data.filtros.campo,
      });
      if (request === detalhesRequest.current) setApontamentos(result);
    } catch (e) {
      if (request === detalhesRequest.current) setDetalhesError(e instanceof Error ? e.message : String(e));
    } finally {
      if (request === detalhesRequest.current) setDetalhesLoading(false);
    }
  };

  useEffect(() => {
    if (!detalheEquipamento) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") fecharDetalhes();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detalheEquipamento]);

  return (
    <div className="irrig-dashboard">
      <header className="irrig-header">
        <div className="irrig-header-brand">
          <img src="/elejota-agro-logo.png" alt="Elejota Agro" className="irrig-header-logo" />
          <div className="irrig-header-title">
            <h2>{aba === "dashboard" ? "Relatório de irrigação" : aba === "controle" ? "Controle de irrigação" : aba === "relatorio-talhao" ? "Relatório por fazenda e talhão" : aba === "equipamentos" ? "Equipamentos de irrigação" : aba === "balanco-hidrico" ? "Balanço Hídrico Agrícola" : "Acompanhamento Autorgas"}</h2>
            <p>
              {aba === "dashboard" && safra?.code
                ? `Safra ${safra.code}`
                : abaComFiltrosDetalhados
                  ? `Periodo ${fmtDate(dataInicio)} A ${fmtDate(dataFim)}`
                  : "Acompanhamento de prazos, vazão e cronogramas por fazenda"}
            </p>
          </div>
        </div>
        {aba !== "acompanhamento-autorgas" && aba !== "equipamentos" && aba !== "balanco-hidrico" ? <div className="irrig-filters no-print">
          <label>
            Periodo
            <span className="irrig-filter-period">
              <input type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} />
              <span>A</span>
              <input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} />
            </span>
          </label>
          {abaComFiltrosDetalhados ? (
            <>
              <label>
                Tipo
                <select
                  value={tipoEquipamento}
                  onChange={(e) => {
                    const nextTipo = e.target.value;
                    setTipoEquipamento(nextTipo);
                    if (nextTipo) {
                      setCodEquipamentos((prev) =>
                        prev.filter((cod) => opcoes.equipamentos.some((item) => String(item.codEquipamento) === cod && item.tipo === nextTipo)),
                      );
                    }
                  }}
                >
                  <option value="">Todos</option>
                  {(opcoes.tipos?.length
                    ? opcoes.tipos
                    : [...new Set(opcoes.equipamentos.map((eq) => eq.tipo).filter(Boolean))]
                  ).map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {tipo}
                    </option>
                  ))}
                </select>
              </label>
              <FiltroMultiplo titulo="Fazendas" opcoes={opcoes.fazendas.map((f) => ({ valor: String(f.codFazenda), texto: `${f.descricao} (${f.codFazenda})` }))} selecionados={codFazendas} onChange={(valores) => {
                setCodFazendas(valores);
                setCodTalhoes((atuais) => atuais.filter((talhao) => (opcoes.talhoes ?? []).some((item) => (!valores.length || valores.includes(String(item.codFazenda))) && String(item.codTalhao) === talhao)));
              }} />
              <FiltroMultiplo titulo="Talhões" opcoes={[...new Set((opcoes.talhoes ?? []).filter((item) => !codFazendas.length || codFazendas.includes(String(item.codFazenda))).map((item) => item.codTalhao))].sort((a, b) => a - b).map((talhao) => ({ valor: String(talhao), texto: String(talhao) }))} selecionados={codTalhoes} onChange={setCodTalhoes} />
              <div className="irrig-equipment-filter">
                <span>Equipamentos</span>
                <div className="irrig-equipment-head">
                  <strong>{codEquipamentos.length ? `${codEquipamentos.length} selecionado(s)` : "Todos"}</strong>
                  <button
                    type="button"
                    className="btn"
                    disabled={!equipamentosFiltrados.length}
                    onClick={() => setCodEquipamentos(equipamentosFiltrados.map((eq) => String(eq.codEquipamento)))}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={!codEquipamentos.length}
                    onClick={() => setCodEquipamentos([])}
                  >
                    Limpar
                  </button>
                </div>
                <div className="irrig-equipment-list">
                  {equipamentosFiltrados.map((eq) => {
                    const cod = String(eq.codEquipamento);
                    return (
                      <label key={eq.codEquipamento} title={labelEquipamento(eq.codEquipamento, eq.descricao)}>
                        <input
                          type="checkbox"
                          checked={equipamentosSet.has(cod)}
                          onChange={() => toggleEquipamento(cod)}
                        />
                        <span>{eq.codEquipamento}</span>
                      </label>
                    );
                  })}
                  {!equipamentosFiltrados.length ? <em>Nenhum equipamento.</em> : null}
                </div>
              </div>
              <label>
                Campo
                <select value={campo} onChange={(e) => setCampo(e.target.value)}>
                  <option value="">Todos</option>
                  {opcoes.campos.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
          <div className="irrig-header-actions">
            <ConsultaButton type="button" className="btn primary" onClick={() => void load()} loading={loading}>
              {loading ? "Consultando…" : "Consultar"}
            </ConsultaButton>
            <PrintButton />
          </div>
        </div> : null}
      </header>

      <div className="kind-toggle no-print irrig-abas">
        <button
          type="button"
          className={`btn${aba === "dashboard" ? " primary" : ""}`}
          onClick={() => navigateAba("dashboard")}
        >
          Dashboard
        </button>
        <button
          type="button"
          className={`btn${aba === "controle" ? " primary" : ""}`}
          onClick={() => navigateAba("controle")}
        >
          Controle
        </button>
        <button type="button" className={`btn${aba === "relatorio-talhao" ? " primary" : ""}`} onClick={() => navigateAba("relatorio-talhao")}>Relatório</button>
        <button
          type="button"
          className={`btn${aba === "acompanhamento-autorgas" ? " primary" : ""}`}
          onClick={() => navigateAba("acompanhamento-autorgas")}
        >
          Acompanhamento Autorgas
        </button>
        <button type="button" className={`btn${aba === "equipamentos" ? " primary" : ""}`} onClick={() => navigateAba("equipamentos")}>Equipamentos</button>
        <button type="button" className={`btn${aba === "balanco-hidrico" ? " primary" : ""}`} onClick={() => navigateAba("balanco-hidrico")}>Balanço Hídrico Agrícola</button>
      </div>

      {aba === "equipamentos" ? <ParametrosEquipamentosIrrigacao podeEditar={Boolean(authUser?.permissions.includes(PERMISSION_ADMIN))} /> : null}
      {aba !== "equipamentos" && opcoesErr ? <p className="lead error">{opcoesErr}</p> : null}
      {aba !== "equipamentos" && error ? <p className="lead error">{error}</p> : null}
      {aba !== "acompanhamento-autorgas" && aba !== "equipamentos" && aba !== "balanco-hidrico" ? <ConsultaProgressBar
        active={loading}
        label={aba === "dashboard" ? "Consultando dashboard de irrigação…" : "Consultando controle de irrigação…"}
      /> : null}

      {aba === "balanco-hidrico" && (safra?.code
        ? <BalancoHidricoIrrigacao safra={safra.code} fazendas={opcoes.fazendas}/>
        : <p>Selecione uma safra para consultar o balanço.</p>)}

      {aba === "acompanhamento-autorgas" ? (
        <iframe
          className="irrig-autorgas-frame"
          src={`/acompanhamento-autorgas/index.html?v=3&canInsert=${usuarioPodeInserirAutorgas ? "1" : "0"}`}
          title="Acompanhamento Autorgas"
        />
      ) : null}

      {aba === "dashboard" ? (
        dashData ? (
          <IrrigacaoDashboardView data={dashData} />
        ) : !loading && !consultado ? (
          <p className="lead">Consulte o período para ver o dashboard de irrigação.</p>
        ) : null
      ) : null}

      {aba === "controle" && data ? (
        <>
          <div className="irrig-kpis">
            <div className="irrig-kpi">
              <span>Área Programada</span>
              <strong>{fmtNum(data.kpis.areaProgramada, 4)}</strong>
            </div>
            <div className="irrig-kpi">
              <span>Área Aplicada</span>
              <strong>{fmtNum(data.kpis.areaAplicada)}</strong>
            </div>
            <div className={`irrig-kpi ${efiTone(data.kpis.eficiencia)}`}>
              <span>Eficiência</span>
              <strong>{fmtPct(data.kpis.eficiencia)}</strong>
            </div>
            <div className="irrig-kpi">
              <span>MM/HA</span>
              <strong>{fmtNum(data.kpis.mmHa)}</strong>
            </div>
            <div className="irrig-kpi">
              <span>Volume (m3)</span>
              <strong>{fmtNum(data.kpis.volumeM3, 0)}</strong>
            </div>
          </div>

          <div className="irrig-main-grid">
            <section className={`panel irrig-table-panel${tabelaAmpliada ? " irrig-table-panel--expanded" : ""}`}>
              <div className="irrig-panel-heading">
                <h3 className="irrig-panel-title">Programado x realizado/ Equipamento</h3>
                <div className="irrig-panel-actions no-print">
                  <button type="button" className="irrig-detail-button" onClick={() => void abrirRelatorio()} disabled={!data.programadoRealizado.length}>Relatório de horários (00:00–23:59)</button>
                  <button type="button" className="irrig-detail-button" aria-pressed={tabelaAmpliada} onClick={() => setTabelaAmpliada(atual => !atual)}>{tabelaAmpliada ? "Fechar ampliação" : "Ampliar"}</button>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data irrig-table">
                  <thead>
                    <tr>
                      <th>TIPO</th>
                      <th className="num">Área programada</th>
                      <th className="num">Área aplicada</th>
                      <th className="num">
                        <span className="irrig-th-help">
                          Horas Totais
                          <button
                            type="button"
                            className="irrig-help-icon"
                            title="Soma das horas trabalhadas com as horas paradas do equipamento no período filtrado."
                            aria-label="Horas totais do equipamento: horas trabalhadas mais horas paradas no período filtrado."
                          >
                            i
                          </button>
                        </span>
                      </th>
                      <th className="num" title="Horas trabalhadas dos lançamentos com área maior que zero.">Hrs Trabalhadas</th>
                      <th className="num" title="Horas registradas em motivos de parada do equipamento.">Hrs Paradas</th>
                      <th className="num">%Eficiência Área &gt;85%</th>
                      <th className="num">%Eficiência Horas</th>
                      <th className="num">mm/ha</th>
                      <th className="no-print">Apontamentos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grupos.map(([tipo, rows]) => (
                      <Fragment key={tipo}>
                        <tr className="irrig-group-row">
                          <td colSpan={10}>{tipo}</td>
                        </tr>
                        {rows.map((row) => (
                          <tr key={row.codEquipamento}>
                            <td>{row.codEquipamento}</td>
                            <td className="num">{fmtNum(row.areaProgramada, 4)}</td>
                            <td className="num">{fmtNum(row.areaAplicada)}</td>
                            <td className="num">{fmtHoras(row.hrsProgramada)}</td>
                            <td className="num">{fmtHoras(row.hrsTrabalhadas)}</td>
                            <td className="num">{fmtHoras(row.hrsParadas)}</td>
                            <td className={`num ${efiTone(row.efiArea)}`}>{fmtPct(row.efiArea)}</td>
                            <td className="num">{fmtPct(row.efiHoras)}</td>
                            <td className="num">{fmtNum(row.mmHa)}</td>
                            <td className="no-print"><button type="button" className="irrig-detail-button" onClick={() => void abrirDetalhes(row)}>Detalhes</button></td>
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                    <tr className="irrig-total-row">
                      <td>Total</td>
                      <td className="num">{fmtNum(totalGeral.areaProgramada, 4)}</td>
                      <td className="num">{fmtNum(totalGeral.areaAplicada)}</td>
                      <td className="num">{fmtHoras(totalGeral.hrsProgramada)}</td>
                      <td className="num">{fmtHoras(totalGeral.hrsTrabalhadas)}</td>
                      <td className="num">{fmtHoras(totalGeral.hrsParadas)}</td>
                      <td className={`num ${efiTone(totalGeral.efiArea)}`}>{fmtPct(totalGeral.efiArea)}</td>
                      <td className="num">{fmtPct(totalGeral.efiHoras)}</td>
                      <td className="num">{fmtNum(totalGeral.mmHa)}</td>
                      <td className="no-print" />
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <div className="irrig-side-panels">
              <section className="panel">
                <h3 className="irrig-panel-title">Motivo Parada</h3>
                <div className="irrig-panel-body">
                  <HorizBars
                    className="irrig-bars-motivo"
                    mostrarRanking
                    items={data.paradasPorMotivo.map((p) => ({ motivo: p.motivo, horas: p.horas }))}
                    labelKey="motivo"
                    valueKey="horas"
                  />
                  <p className="irrig-footnote">Horas Totais: {fmtHoras(data.horasParadasTotal)}</p>
                </div>
              </section>
              <section className="panel">
                <h3 className="irrig-panel-title">Tempo parada / Equipamento</h3>
                <div className="irrig-panel-body">
                  <HorizBars
                    items={data.paradasPorEquipamento.slice(0, 12).map((p) => ({
                      equipamento: String(p.codEquipamento),
                      horas: p.horas,
                    }))}
                    labelKey="equipamento"
                    valueKey="horas"
                  />
                </div>
              </section>
            </div>
          </div>

          <div className="irrig-bottom-grid">
            <section className="panel">
              <h3 className="irrig-panel-title">Eficiência de Área e Horas / Campo</h3>
              <div className="irrig-panel-body">
                <CampoChart items={data.eficienciaPorCampo} />
              </div>
            </section>
            <section className="panel">
              <h3 className="irrig-panel-title">Área aplicada por período programado</h3>
              <div className="table-wrap">
                <table className="data irrig-table">
                  <thead>
                    <tr>
                      <th>Data Inicial</th>
                      <th>Data Final</th>
                      <th className="num">Área programada</th>
                      <th className="num">Área aplicada</th>
                      <th className="num">%Eficiência</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.periodosProgramados.length ? (
                      data.periodosProgramados.map((row) => (
                        <tr key={`${row.dataInicio}-${row.dataFim}`}>
                          <td>{fmtDate(row.dataInicio)}</td>
                          <td>{fmtDate(row.dataFim)}</td>
                          <td className="num">{fmtNum(row.areaProgramada, 4)}</td>
                          <td className="num">{fmtNum(row.areaAplicada)}</td>
                          <td className={`num ${efiTone(row.eficiencia)}`}>{fmtPct(row.eficiencia)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5}>Nenhum período programado no filtro.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      ) : null}

      {aba === "relatorio-talhao" && data ? (
        <section className="panel irrig-table-panel">
          <h3 className="irrig-panel-title">Aplicação por fazenda e talhão</h3>
          <div className="irrig-panel-body">
            <p className="irrig-footnote">Eficiência = horas trabalhadas ÷ (horas trabalhadas + horas paradas). As áreas aplicadas incluem reaplicações. Lançamentos sem localização aparecem como não informados.</p>
            <div className="table-wrap">
              <table className="data irrig-table">
                <thead><tr><th>Fazenda / Talhão</th><th>Área aplicada (ha)</th><th>Horas trabalhadas</th><th>Horas paradas</th><th>Eficiência</th></tr></thead>
                <tbody>
                  {gruposTalhao.map((grupo) => (
                    <Fragment key={grupo.chave}>
                      <tr className="irrig-group-row"><td>{grupo.nome}</td><td>{fmtNum(grupo.area)}</td><td>{fmtHoras(grupo.trabalhadas)}</td><td>{fmtHoras(grupo.paradas)}</td><td>{fmtPct(grupo.trabalhadas + grupo.paradas > 0 ? grupo.trabalhadas / (grupo.trabalhadas + grupo.paradas) : null)}</td></tr>
                      {grupo.linhas.map((linha) => <tr key={linha.codTalhao ?? "sem"}><td>Talhão {linha.codTalhao ?? "não informado"}</td><td>{fmtNum(linha.areaAplicada)}</td><td>{fmtHoras(linha.horasTrabalhadas)}</td><td>{fmtHoras(linha.horasParadas)}</td><td>{fmtPct(linha.horasTrabalhadas + linha.horasParadas > 0 ? linha.horasTrabalhadas / (linha.horasTrabalhadas + linha.horasParadas) : null)}</td></tr>)}
                    </Fragment>
                  ))}
                  {!gruposTalhao.length ? <tr><td colSpan={5}>Nenhum lançamento encontrado para os filtros selecionados.</td></tr> : null}
                  {gruposTalhao.length ? <tr className="irrig-total-row"><td>Total geral</td><td>{fmtNum(totalTalhoes.area)}</td><td>{fmtHoras(totalTalhoes.trabalhadas)}</td><td>{fmtHoras(totalTalhoes.paradas)}</td><td>{fmtPct(totalTalhoes.trabalhadas + totalTalhoes.paradas > 0 ? totalTalhoes.trabalhadas / (totalTalhoes.trabalhadas + totalTalhoes.paradas) : null)}</td></tr> : null}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}
      {aba === "relatorio-talhao" && !data && !loading && !consultado ? <p className="lead irrig-empty">Defina o período e os filtros, depois clique em Consultar.</p> : null}

      {aba === "controle" && !data && !loading && !consultado ? (
        <p className="lead irrig-empty">Defina o período e os filtros, depois clique em Consultar.</p>
      ) : null}
      {detalheEquipamento ? (
        <div className="irrig-detail-backdrop no-print" onMouseDown={(event) => { if (event.target === event.currentTarget) fecharDetalhes(); }}>
          <section className="irrig-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="irrig-detail-title">
            <header className="irrig-detail-header">
              <div>
                <h3 id="irrig-detail-title">Apontamentos do equipamento {detalheEquipamento.codEquipamento}</h3>
                <p>{detalheEquipamento.tipo} · {fmtDate(data?.filtros.dataInicio ?? dataInicio)} a {fmtDate(data?.filtros.dataFim ?? dataFim)}</p>
              </div>
              <button type="button" className="btn" onClick={fecharDetalhes} aria-label="Fechar detalhes dos apontamentos">Fechar</button>
            </header>
            <div className="irrig-detail-content">
              {detalhesLoading ? <p>Carregando apontamentos…</p> : detalhesError ? <p className="lead error">{detalhesError}</p> : apontamentos.length ? (
                <div className="table-wrap">
                  <table className="data irrig-table irrig-detail-table">
                    <thead><tr><th>Tipo</th><th>Nº apontamento</th><th>Data</th><th>Hora início</th><th>Hora fim</th><th>Fazenda / talhão</th><th>Área irrigada (ha)</th><th>mm/ha</th></tr></thead>
                    <tbody>{apontamentos.map((item, index) => <tr key={`${item.origem}-${item.numero}-${item.data}-${item.fazenda}-${item.talhao}-${index}`}>
                      <td>{item.tipo}</td><td>{item.numero || "—"}</td><td>{fmtDate(item.data)}</td><td>{item.horaInicio || "—"}</td><td>{item.horaFim || "—"}</td>
                      <td>{item.fazenda != null ? `${item.fazenda}${item.talhao != null ? ` / ${item.talhao}` : ""}` : "—"}</td>
                      <td className="num">{fmtNum(item.areaIrrigada, 4)}</td><td className="num">{fmtNum(item.mmHa)}</td>
                    </tr>)}</tbody>
                  </table>
                </div>
              ) : <p>Nenhum apontamento encontrado para este equipamento no período consultado.</p>}
            </div>
          </section>
        </div>
      ) : null}
      {relatorioHorarios ? (
        <div className="irrig-detail-backdrop no-print" onMouseDown={(event) => { if (event.target === event.currentTarget) fecharRelatorio(); }}>
          <section className="irrig-detail-dialog irrig-hours-dialog" role="dialog" aria-modal="true" aria-labelledby="irrig-hours-title">
            <header className="irrig-detail-header">
              <div><h3 id="irrig-hours-title">Conferência de apontamentos — 00:00 a 23:59</h3>
                <p>{fmtDate(data?.filtros.dataInicio ?? dataInicio)} a {fmtDate(data?.filtros.dataFim ?? dataFim)} · Todos os apontamentos dos equipamentos exibidos, independentemente da fazenda ou campo</p></div>
              <div className="irrig-hours-actions">
                <button type="button" className="btn" onClick={() => void gerarImagemHorarios()} disabled={relatorioLoading || !relatorioPorDia.length || imagemHorariosLoading} title="Gerar imagem PNG das linhas exibidas">
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="2.5" y="3.5" width="19" height="17" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 5-5 4 4 3-3 6 5"/></svg>
                  {imagemHorariosLoading ? "Gerando…" : "Gerar imagem"}
                </button>
                <button type="button" className="btn" onClick={fecharRelatorio}>Fechar</button>
              </div>
            </header>
            <div className="irrig-detail-content">
              {imagemHorariosError ? <p className="lead error" role="alert">{imagemHorariosError}</p> : null}
              {relatorioLoading ? <p>Conferindo horários…</p> : relatorioError ? <p className="lead error">{relatorioError}</p> : relatorioHorarios.length ? <>
                <p className="irrig-hours-summary">{relatorioHorarios.filter((r) => r.situacao === "Sem apontamento no dia").length} equipamento/dia sem apontamento · {relatorioHorarios.filter((r) => r.situacao === "Intervalo de horário faltando").length} com intervalo faltando · {relatorioHorarios.filter((r) => r.situacao === "Apontado todo o dia").length} completos</p>
                <label className="irrig-hours-filter"><input type="checkbox" checked={somenteHorariosPendentes} onChange={(event) => setSomenteHorariosPendentes(event.target.checked)} /> Mostrar apenas horários pendentes</label>
                {relatorioPorDia.length ? <div className="table-wrap"><table className="data irrig-table irrig-detail-table">
                  <thead><tr><th>Equipamento</th><th>Situação</th><th>Trabalhadas</th><th>Paradas</th><th>Faltantes</th><th>Intervalos sem apontamento</th></tr></thead>
                  <tbody>{relatorioPorDia.map(([dataDia, equipamentos]) => <Fragment key={dataDia}>
                    <tr className="irrig-hours-day"><th colSpan={6} scope="rowgroup">{fmtDate(dataDia)}</th></tr>
                    {equipamentos.map((dia) => <tr key={`${dia.codEquipamento}-${dia.data}`}>
                    <td>{dia.codEquipamento}</td><td>{dia.situacao === "Apontado todo o dia"
                      ? <span className="irrig-hours-ok" title="Apontamento corrigido e completo"><span aria-hidden="true">✓</span> OK</span>
                      : dia.situacao === "Sem apontamento no dia"
                        ? <span className="irrig-hours-missing"><span aria-hidden="true">🔴</span> Sem apontamento no dia</span>
                      : <span className="irrig-hours-pending"><span aria-hidden="true">🟡</span> Intervalo de horário faltando</span>}</td>
                    <td>{fmtHoras(dia.minutosTrabalhados / 60)}</td><td>{fmtHoras(dia.minutosParados / 60)}</td><td>{fmtHoras(dia.minutosFaltantes / 60)}</td>
                    <td>{dia.intervalosFaltantes.length
                      ? <div className="irrig-hours-shifts">{dia.intervalosFaltantes.map((intervalo) => <span key={intervalo} className="irrig-hours-shift">{intervalo}</span>)}</div>
                      : "—"}</td>
                  </tr>)}
                  </Fragment>)}</tbody>
                </table></div> : <p>Nenhum horário pendente no período consultado.</p>}
                <p className="irrig-hours-note">Diferenças de até 30 minutos por intervalo são toleradas e não entram como faltantes.</p>
              </> : <p>Nenhum equipamento exibido para conferir.</p>}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function ParametrosEquipamentosIrrigacao({ podeEditar }: { podeEditar: boolean }) {
  const [dados, setDados] = useState<{ codigo: number; vazao: number; comprimento: number }[]>([]);
  const [erro, setErro] = useState("");
  const [novo, setNovo] = useState({ codigo: "", vazao: "", comprimento: "" });
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState<number | null>(null);
  useEffect(() => {
    let ativo = true;
    api.getIrrigacaoParametrosEquipamentos().then(lista => { if (ativo) setDados(lista); })
      .catch(e => { if (ativo) setErro(e instanceof Error ? e.message : "Falha ao consultar os equipamentos."); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, []);
  const salvar = async (item: { codigo: number; vazao: number; comprimento: number }) => {
    setErro("");
    if (!Number.isFinite(item.vazao) || item.vazao <= 0 || !Number.isFinite(item.comprimento) || item.comprimento <= 0) {
      setErro("Informe valores maiores que zero para vazão e comprimento.");
      return false;
    }
    setSalvando(item.codigo);
    try {
      const salvo = await api.salvarIrrigacaoParametrosEquipamento(item.codigo, { vazao: item.vazao, comprimento: item.comprimento });
      setDados((atual) => (atual.some((linha) => linha.codigo === salvo.codigo) ? atual.map((linha) => linha.codigo === salvo.codigo ? salvo : linha) : [...atual, salvo]).sort((a, b) => a.codigo - b.codigo));
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar o equipamento.");
      return false;
    } finally {
      setSalvando(null);
    }
  };
  return <section className="irrig-parametros"><h2>Vazão e comprimento dos equipamentos</h2>
    <p className="lead">Os valores são salvos somente neste dispositivo.</p>
    {podeEditar ? <form className="irrig-parametros-novo" onSubmit={(event) => {
      event.preventDefault();
      void salvar({ codigo: Number(novo.codigo), vazao: Number(novo.vazao), comprimento: Number(novo.comprimento) }).then((ok) => { if (ok) setNovo({ codigo: "", vazao: "", comprimento: "" }); });
    }}>
      <label>Equipamento<input className="irrig-parametro-input" type="number" min="1" step="1" required value={novo.codigo} onChange={(event) => setNovo((atual) => ({ ...atual, codigo: event.target.value }))} /></label>
      <label>Vazão (m³/h)<input className="irrig-parametro-input" type="number" min="0.01" step="0.01" required value={novo.vazao} onChange={(event) => setNovo((atual) => ({ ...atual, vazao: event.target.value }))} /></label>
      <label>Comprimento (m)<input className="irrig-parametro-input" type="number" min="0.01" step="0.01" required value={novo.comprimento} onChange={(event) => setNovo((atual) => ({ ...atual, comprimento: event.target.value }))} /></label>
      <button className="btn primary" type="submit" disabled={salvando !== null || carregando}>Salvar equipamento</button>
    </form> : null}
    {erro ? <p className="lead error">{erro}</p> : carregando ? <p>Carregando equipamentos…</p> :
    <table><thead><tr><th>Equipamento</th><th>Vazão (m³/h)</th><th>Comprimento (m)</th>{podeEditar ? <th>Ação</th> : null}</tr></thead>
    <tbody>{!dados.length ? <tr><td colSpan={podeEditar ? 4 : 3}>Nenhum equipamento cadastrado neste dispositivo.</td></tr> : null}{dados.map(item => <tr key={item.codigo}><td>{item.codigo}</td>
      <td>{podeEditar ? <input className="irrig-parametro-input" aria-label={`Vazão do equipamento ${item.codigo}`} type="number" min="0.01" step="0.01" value={item.vazao} onChange={(e) => setDados((atual) => atual.map((linha) => linha.codigo === item.codigo ? { ...linha, vazao: Number(e.target.value) } : linha))} /> : item.vazao}</td>
      <td>{podeEditar ? <input className="irrig-parametro-input" aria-label={`Comprimento do equipamento ${item.codigo}`} type="number" min="0.01" step="0.01" value={item.comprimento} onChange={(e) => setDados((atual) => atual.map((linha) => linha.codigo === item.codigo ? { ...linha, comprimento: Number(e.target.value) } : linha))} /> : item.comprimento}</td>
      {podeEditar ? <td><button type="button" className="btn primary" disabled={salvando === item.codigo} onClick={() => void salvar(item)}>{salvando === item.codigo ? "Salvando…" : "Salvar"}</button></td> : null}</tr>)}</tbody></table>}
  </section>;
}
