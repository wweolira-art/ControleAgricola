import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { oracleNumber, oracleText, withOracle } from "../oracle.js";
import { gerarDisponibilidadeHorasCompleta } from "./disponibilidade-equipamentos.js";
import { horasTotaisControle } from "../../src/lib/irrigacao-horas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type IrrigacaoEquipLinha = {
  tipo: string;
  codEquipamento: number;
  areaProgramada: number;
  areaAplicada: number;
  hrsProgramada: number;
  hrsTrabalhadas: number;
  hrsParadas: number;
  efiArea: number | null;
  efiHoras: number | null;
  disponibilidade: number | null;
  horasPotenciais: number;
  horasOficina: number;
  mmHa: number | null;
  mmHaProgramado: number | null;
  velocidadeProgramada: number | null;
  velocidadeRealizada: number | null;
};

export type IrrigacaoParadaMotivo = {
  motivo: string;
  horas: number;
};

export type IrrigacaoApontamentoDetalhe = {
  origem: string;
  tipo: string;
  numero: string;
  data: string;
  horaInicio: string | null;
  horaFim: string | null;
  areaIrrigada: number;
  mmHa: number | null;
  fazenda: number | null;
  talhao: number | null;
};

export type IrrigacaoParadaEquip = {
  codEquipamento: number;
  horas: number;
};

export type IrrigacaoEficienciaCampo = {
  campo: string;
  efiArea: number | null;
  efiHoras: number | null;
};

export type IrrigacaoPeriodoProgramado = {
  dataInicio: string;
  dataFim: string;
  areaProgramada: number;
  areaAplicada: number;
  eficiencia: number | null;
};

export type IndicadoresIrrigacaoData = {
  filtros: {
    dataInicio: string;
    dataFim: string;
    codEquipamento: number | null;
    codEquipamentos: number[];
    codFazenda: number | null;
    codTalhao: number | null;
    codFazendas: number[];
    codTalhoes: number[];
    campo: string | null;
    tipoEquipamento: string | null;
  };
  kpis: {
    areaProgramada: number;
    areaAplicada: number;
    eficiencia: number | null;
    mmHa: number | null;
    volumeM3: number;
  };
  programadoRealizado: IrrigacaoEquipLinha[];
  relatorioTalhoes: Array<{ codFazenda: number | null; codTalhao: number | null; areaAplicada: number; horasTrabalhadas: number; horasParadas: number }>;
  paradasPorMotivo: IrrigacaoParadaMotivo[];
  paradasPorEquipamento: IrrigacaoParadaEquip[];
  eficienciaPorCampo: IrrigacaoEficienciaCampo[];
  periodosProgramados: IrrigacaoPeriodoProgramado[];
  opcoes: {
    equipamentos: Array<{ codEquipamento: number; descricao: string; tipo: string }>;
    fazendas: Array<{ codFazenda: number; descricao: string }>;
    talhoes: Array<{ codFazenda: number; codTalhao: number }>;
    campos: string[];
    tipos: string[];
  };
  horasParadasTotal: number;
};

function round2(n: number) {
  return Math.round((n || 0) * 100) / 100;
}

function round4(n: number) {
  return Math.round((n || 0) * 10000) / 10000;
}

function round3(n: number) {
  return Math.round((n || 0) * 1000) / 1000;
}

function ratio(aplicado: number, programado: number) {
  if (!programado || programado <= 0) return null;
  return round3(aplicado / programado);
}

function isoDate(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function defaultRange() {
  const today = new Date();
  return { dataInicio: `${today.getFullYear()}-01-01`, dataFim: isoDate(today) };
}

function parseOptionalNumber(raw: string | null | undefined) {
  if (raw == null || String(raw).trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parseHm(raw: string) {
  const parts = String(raw || "").trim().split(":");
  if (parts.length < 2) return 0;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h + m / 60;
}

function isMotivoHorarioPico(motivo: string) {
  return motivo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .includes("HORARIO DE PICO");
}

/** Duração em horas; virada de dia (Pivot 06:00→03:41 ou término 00:00) conta até o dia seguinte. */
function hoursSpan(inicio: string, termino: string) {
  const start = parseHm(inicio);
  let end = parseHm(termino);
  if (end === start) return 0;
  if (end === 0 && start > 0) end = 24;
  if (end < start) end += 24;
  return Math.max(0, end - start);
}

function clipIsoRange(from: string, to: string, min: string, max: string) {
  const start = from < min ? min : from;
  const end = to > max ? max : to;
  return start <= end ? { start, end } : null;
}

function eachIsoDay(from: string, to: string) {
  const days: Date[] = [];
  const start = new Date(`${from}T12:00:00`);
  const end = new Date(`${to}T12:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return days;
  for (let d = new Date(start); d.getTime() <= end.getTime(); d.setDate(d.getDate() + 1)) {
    days.push(new Date(d));
  }
  return days;
}

/** 20 h segunda a sexta, 24 h sábado e domingo. */
function horasProgramadasNoDia(date: Date) {
  return date.getDay() === 0 || date.getDay() === 6 ? 24 : 20;
}

function horasDosDias(dias: Iterable<string>) {
  let total = 0;
  for (const iso of dias) total += horasProgramadasNoDia(new Date(`${iso}T12:00:00`));
  return total;
}

let campoPorTalhaoCache: Map<string, string> | null = null;

function loadCampoPorTalhao() {
  if (campoPorTalhaoCache) return campoPorTalhaoCache;
  const candidates = [
    path.join(process.cwd(), "public/data/Fazendas.json"),
    path.join(__dirname, "../../public/data/Fazendas.json"),
  ];
  const file = candidates.find((p) => fs.existsSync(p));
  if (!file) {
    campoPorTalhaoCache = new Map();
    return campoPorTalhaoCache;
  }
  try {
    const geo = JSON.parse(fs.readFileSync(file, "utf8")) as {
      features?: Array<{ properties?: Record<string, unknown> }>;
    };
    const map = new Map<string, string>();
    for (const feature of geo.features ?? []) {
      const props = feature.properties ?? {};
      const cod = Number(props.Cod_fazend ?? props.cod_fazend ?? props.cod_fazenda);
      const talhao = Number(props.Lote ?? props.lote ?? props.cod_talhao);
      const campo = String(props.Campo ?? props.campo ?? "").trim();
      if (cod && talhao && campo) map.set(`${cod}-${talhao}`, campo);
    }
    campoPorTalhaoCache = map;
    return map;
  } catch {
    campoPorTalhaoCache = new Map();
    return campoPorTalhaoCache;
  }
}

const IRRIG_TIPO_EQUIP = "11, 15, 48, 40, 6";

const DATE_RANGE_APONT = `
  v.data >= TO_DATE(:dataInicio, 'YYYY-MM-DD')
  AND v.data < TO_DATE(:dataFim, 'YYYY-MM-DD') + 1
`;

const OS_PERIOD_FILTER = `
  o.TIPO_ORDEM = 'I'
  AND o.DATA_INICIO < TO_DATE(:dataFim, 'YYYY-MM-DD') + 1
  AND NVL(o.DATA_TERMINO, o.DATA_INICIO) >= TO_DATE(:dataInicio, 'YYYY-MM-DD')
`;

export type IrrigacaoOpcoes = IndicadoresIrrigacaoData["opcoes"];

export async function listarApontamentosIrrigacao(filtros: {
  dataInicio: string;
  dataFim: string;
  codEquipamento: number;
  codFazenda?: number | null;
  codTalhao?: number | null;
  codFazendas?: number[];
  codTalhoes?: number[];
  campo?: string | null;
}): Promise<IrrigacaoApontamentoDetalhe[]> {
  const { dataInicio, dataFim, codEquipamento, codFazenda, codTalhao, campo } = filtros;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataInicio) || !/^\d{4}-\d{2}-\d{2}$/.test(dataFim)
      || dataInicio > dataFim || !Number.isSafeInteger(codEquipamento) || codEquipamento <= 0) {
    throw new Error("Período ou equipamento inválido para consultar os apontamentos.");
  }
  const campoMap = loadCampoPorTalhao();
  return withOracle(async (conn) => {
    const zonaCampo = new Map<string, string>();
    if (campo) {
      const zonas = await conn.execute(`SELECT cod_zona, cod_fazenda, descricao FROM agricola.zona`);
      for (const raw of (zonas.rows ?? []) as Record<string, unknown>[]) {
        const codZona = oracleNumber(raw, "cod_zona", "COD_ZONA");
        const codFaz = oracleNumber(raw, "cod_fazenda", "COD_FAZENDA");
        const descricao = oracleText(raw, "descricao", "DESCRICAO");
        if (codZona != null && codFaz != null && descricao) zonaCampo.set(`${codFaz}-${codZona}`, descricao);
      }
    }
    const result = await conn.execute(
      `SELECT v.origem, v.ano, v.numero, v.item, v.sequencia,
              NVL(v.desc_tipoirrigacao_simp, v.tipooperacao) AS tipo,
              TO_CHAR(TRUNC(v.data), 'YYYY-MM-DD') AS data,
              v.hora_inicio, v.hora_termino,
              v.cod_fazenda, v.cod_talhao, v.zona,
              TRIM(v.desc_regiaoagricola) AS campo_regiao,
              v.area, v.lamina_aplicada
         FROM agricola.vw_apontamentoirrigacao v
        WHERE v.data >= TO_DATE(:dataInicio, 'YYYY-MM-DD')
          AND v.data < TO_DATE(:dataFim, 'YYYY-MM-DD') + 1
          AND v.cod_equipamento = :codEquipamento
          AND (:codFazenda IS NULL OR v.cod_fazenda = :codFazenda)
          AND (:codTalhao IS NULL OR v.cod_talhao = :codTalhao)
        ORDER BY v.data DESC, v.ano DESC, v.numero DESC, v.item, v.sequencia, v.cod_fazenda, v.cod_talhao`,
      { dataInicio, dataFim, codEquipamento, codFazenda: codFazenda ?? null, codTalhao: codTalhao ?? null },
    );
    return ((result.rows ?? []) as Record<string, unknown>[])
      .filter((raw) => pertenceASelecao(filtros.codFazendas ?? [], oracleNumber(raw, "cod_fazenda", "COD_FAZENDA")) && pertenceASelecao(filtros.codTalhoes ?? [], oracleNumber(raw, "cod_talhao", "COD_TALHAO")))
      .filter((raw) => !campo || resolveCampo(
        oracleNumber(raw, "cod_fazenda", "COD_FAZENDA"),
        oracleNumber(raw, "cod_talhao", "COD_TALHAO"),
        oracleNumber(raw, "zona", "ZONA"),
        oracleText(raw, "campo_regiao", "CAMPO_REGIAO"),
        campoMap,
        zonaCampo,
      ) === campo)
      .map((raw) => {
        const ano = oracleNumber(raw, "ano", "ANO");
        const numero = oracleNumber(raw, "numero", "NUMERO");
        const item = oracleNumber(raw, "item", "ITEM");
        return {
          origem: oracleText(raw, "origem", "ORIGEM"),
          tipo: oracleText(raw, "tipo", "TIPO") || "Não informado",
          numero: [ano, numero].filter((n) => n != null).join("/") + (item != null ? ` · item ${item}` : ""),
          data: oracleText(raw, "data", "DATA"),
          horaInicio: oracleText(raw, "hora_inicio", "HORA_INICIO") || null,
          horaFim: oracleText(raw, "hora_termino", "HORA_TERMINO") || null,
          areaIrrigada: round4(oracleNumber(raw, "area", "AREA") ?? 0),
          mmHa: oracleNumber(raw, "lamina_aplicada", "LAMINA_APLICADA"),
          fazenda: oracleNumber(raw, "cod_fazenda", "COD_FAZENDA"),
          talhao: oracleNumber(raw, "cod_talhao", "COD_TALHAO"),
        };
      });
  });
}

function resolveCampo(
  codFaz: number | null,
  codTal: number | null,
  zona: number | null,
  campoRegiao: string | null,
  campoMap: Map<string, string>,
  zonaCampo: Map<string, string>,
) {
  const regiao = campoRegiao?.trim();
  if (regiao) return regiao;
  const fromTalhao = codFaz != null && codTal != null ? campoMap.get(`${codFaz}-${codTal}`) : null;
  if (fromTalhao) return fromTalhao;
  const fromZona = codFaz != null && zona != null ? zonaCampo.get(`${codFaz}-${zona}`) : null;
  if (fromZona) return fromZona;
  if (zona != null) return `Zona ${zona}`;
  return "Sem campo";
}

export function pertenceASelecao(selecao: number[], codigo: number | null) {
  return selecao.length === 0 || (codigo != null && selecao.includes(codigo));
}

export function paradaPertenceAoLocal(campoFiltro: string | null, fazendaFiltro: number | null, campo: string, fazenda: number | null, talhaoFiltro: number | null = null, talhao: number | null = null) {
  return (!campoFiltro || campo === campoFiltro) && (fazendaFiltro == null || fazenda === fazendaFiltro)
    && (talhaoFiltro == null || talhao === talhaoFiltro);
}

export async function carregarOpcoesIrrigacao(): Promise<IrrigacaoOpcoes> {
  return withOracle(async (conn) => {
    const fazendasResult = await conn.execute(
      `SELECT f.cod_fazenda,
              f.descricao
         FROM agricola.fazenda f
        WHERE NVL(f.cod_fazenda, -1) <> 0
          AND f.descricao IS NOT NULL
        ORDER BY f.descricao, f.cod_fazenda`,
    );
    const fazendas = ((fazendasResult.rows ?? []) as Record<string, unknown>[]).map((raw) => ({
      codFazenda: oracleNumber(raw, "cod_fazenda", "COD_FAZENDA") ?? 0,
      descricao: oracleText(raw, "descricao", "DESCRICAO") || String(oracleNumber(raw, "cod_fazenda", "COD_FAZENDA") ?? ""),
    }));

    const talhoesResult = await conn.execute(
      `SELECT DISTINCT cod_fazenda, cod_talhao FROM agricola.talhao
        WHERE cod_fazenda IS NOT NULL AND cod_talhao IS NOT NULL
        ORDER BY cod_fazenda, cod_talhao`,
    );
    const talhoes = ((talhoesResult.rows ?? []) as Record<string, unknown>[])
      .map((raw) => ({ codFazenda: oracleNumber(raw, "cod_fazenda", "COD_FAZENDA"), codTalhao: oracleNumber(raw, "cod_talhao", "COD_TALHAO") }))
      .filter((item): item is { codFazenda: number; codTalhao: number } => item.codFazenda != null && item.codTalhao != null);

    const camposResult = await conn.execute(
      `SELECT DISTINCT TRIM(r.descricao) AS campo
         FROM agricola.regiao_agricola r
        WHERE r.descricao IS NOT NULL
        ORDER BY 1`,
    );
    const campos = ((camposResult.rows ?? []) as Record<string, unknown>[])
      .map((raw) => oracleText(raw, "campo", "CAMPO"))
      .filter((campo): campo is string => Boolean(campo?.trim()));

    const equipResult = await conn.execute(
      `SELECT e.cod_equipamento,
              e.descricao,
              te.DESCRICAOTIPOEQUIPAMENTO AS tipo
         FROM automotivo.equipamento e
         JOIN automotivo.historico_tipoequipamento ht
           ON ht.cod_equipamento = e.cod_equipamento
          AND ht.data_fim IS NULL
         LEFT JOIN automotivo.tipoequipamento te
           ON te.cod_tipoequipamento = ht.cod_tipoequipamento
        WHERE ht.cod_tipoequipamento IN (${IRRIG_TIPO_EQUIP})
        ORDER BY e.descricao, e.cod_equipamento`,
    );
    const equipamentos = ((equipResult.rows ?? []) as Record<string, unknown>[]).map((raw) => ({
      codEquipamento: oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO") ?? 0,
      descricao: oracleText(raw, "descricao", "DESCRICAO") || String(oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO") ?? ""),
      tipo: oracleText(raw, "tipo", "TIPO") || "Sem tipo",
    }));
    const tipos = [...new Set(equipamentos.map((eq) => eq.tipo).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "pt-BR"),
    );

    return { fazendas, talhoes, campos, equipamentos, tipos };
  });
}

export async function gerarIndicadoresIrrigacao(filtros: {
  dataInicio?: string | null;
  dataFim?: string | null;
  codEquipamento?: string | null;
  codEquipamentos?: number[] | null;
  codFazenda?: string | null;
  codTalhao?: string | null;
  codFazendas?: number[];
  codTalhoes?: number[];
  campo?: string | null;
  tipoEquipamento?: string | null;
}): Promise<IndicadoresIrrigacaoData> {
  const defaults = defaultRange();
  const dataInicio = filtros.dataInicio?.trim() || defaults.dataInicio;
  const dataFim = filtros.dataFim?.trim() || defaults.dataFim;
  const codEquipamento = parseOptionalNumber(filtros.codEquipamento);
  const codEquipamentos = [
    ...new Set(
      [
        ...(filtros.codEquipamentos ?? []),
        ...(codEquipamento != null ? [codEquipamento] : []),
      ].filter((item) => Number.isFinite(item) && item > 0),
    ),
  ];
  const codEquipamentosSet = codEquipamentos.length ? new Set(codEquipamentos) : null;
  const codFazenda = parseOptionalNumber(filtros.codFazenda);
  const codTalhao = parseOptionalNumber(filtros.codTalhao);
  const codFazendas = [...new Set(filtros.codFazendas ?? [])];
  const codTalhoes = [...new Set(filtros.codTalhoes ?? [])];
  const campoFiltro = filtros.campo?.trim() || null;
  const tipoFiltro = filtros.tipoEquipamento?.trim() || null;
  const campoMap = loadCampoPorTalhao();
  const binds = { dataInicio, dataFim, codEquipamento, codFazenda, codTalhao };
  const bindsParadas = { dataInicio, dataFim, codEquipamento };

  const [opcoesBase, payload, dispCompleta] = await Promise.all([
    carregarOpcoesIrrigacao(),
    withOracle(async (conn) => {
      const equipResult = await conn.execute(
        `SELECT e.COD_EQUIPAMENTO,
                e.DESCRICAO,
                te.DESCRICAOTIPOEQUIPAMENTO AS tipo
           FROM AUTOMOTIVO.EQUIPAMENTO e
           LEFT JOIN automotivo.historico_tipoequipamento ht
             ON ht.cod_equipamento = e.cod_equipamento
            AND ht.data_fim IS NULL
           LEFT JOIN automotivo.tipoequipamento te
             ON te.cod_tipoequipamento = ht.cod_tipoequipamento
          WHERE ht.cod_tipoequipamento IN (${IRRIG_TIPO_EQUIP})
          ORDER BY te.DESCRICAOTIPOEQUIPAMENTO, e.COD_EQUIPAMENTO`,
      );
      const equipMeta = new Map<number, { descricao: string; tipo: string }>();
      for (const raw of (equipResult.rows ?? []) as Record<string, unknown>[]) {
        const cod = oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO");
        if (cod == null) continue;
        equipMeta.set(cod, {
          descricao: oracleText(raw, "descricao", "DESCRICAO"),
          tipo: oracleText(raw, "tipo", "TIPO") || "Sem tipo",
        });
      }

      const equipMatchesTipo = (codEq: number | null) => {
        if (!tipoFiltro) return true;
        if (codEq == null) return false;
        return (equipMeta.get(codEq)?.tipo ?? "Sem tipo") === tipoFiltro;
      };
      const equipMatchesFiltro = (codEq: number | null) => {
        if (!codEquipamentosSet) return true;
        return codEq != null && codEquipamentosSet.has(codEq);
      };

      const zonaResult = await conn.execute(
        `SELECT z.cod_zona, z.cod_fazenda, z.descricao AS campo
           FROM agricola.zona z`,
      );
      const zonaCampo = new Map<string, string>();
      for (const raw of (zonaResult.rows ?? []) as Record<string, unknown>[]) {
        const codZona = oracleNumber(raw, "cod_zona", "COD_ZONA");
        const codFaz = oracleNumber(raw, "cod_fazenda", "COD_FAZENDA");
        const campo = oracleText(raw, "campo", "CAMPO");
        if (codZona != null && codFaz != null && campo) zonaCampo.set(`${codFaz}-${codZona}`, campo);
      }

      const apontResult = await conn.execute(
        `SELECT v.cod_equipamento,
                v.cod_fazenda,
                v.cod_talhao,
                v.zona,
                TRIM(v.desc_regiaoagricola) AS campo_regiao,
                TO_CHAR(TRUNC(v.data), 'YYYY-MM-DD') AS dia,
                SUM(NVL(v.area, 0)) AS area,
                SUM(NVL(v.mt_cubicos, 0) * NVL(v.area, 0)) AS mt_cubicos,
                SUM(NVL(v.lamina_aplicada, 0) * NVL(v.area, 0)) AS lamina_area,
                SUM(CASE WHEN NVL(v.area, 0) > 0 THEN NVL(v.tempo_aplicacao, 0) ELSE 0 END) AS tempo_aplicacao
           FROM agricola.vw_apontamentoirrigacao v
          WHERE ${DATE_RANGE_APONT}
            AND (:codEquipamento IS NULL OR v.cod_equipamento = :codEquipamento)
            AND (:codFazenda IS NULL OR v.cod_fazenda = :codFazenda)
            AND (:codTalhao IS NULL OR v.cod_talhao = :codTalhao)
          GROUP BY v.cod_equipamento,
                   v.cod_fazenda,
                   v.cod_talhao,
                   v.zona,
                   TRIM(v.desc_regiaoagricola),
                   TRUNC(v.data)`,
        binds,
      );

      type ApontAgg = { area: number; volume: number; horas: number; areaMm: number; laminaArea: number };
      const apontPorEquip = new Map<number, ApontAgg>();
      const apontPorCampo = new Map<string, ApontAgg>();
      // Mantém as horas realizadas por equipamento e campo para distribuir o
      // total fixo sem duplicá-lo quando um equipamento atende mais de um campo.
      const horasApontPorCampoEquip = new Map<string, Map<number, number>>();
      const areaPorDia = new Map<string, number>();
      const relatorioTalhoes = new Map<string, { codFazenda: number | null; codTalhao: number | null; areaAplicada: number; horasTrabalhadas: number; horasParadas: number }>();
      const obterTalhao = (codFazenda: number | null, codTalhao: number | null) => {
        const chave = `${codFazenda ?? "sem"}|${codTalhao ?? "sem"}`;
        let linha = relatorioTalhoes.get(chave);
        if (!linha) {
          linha = { codFazenda, codTalhao, areaAplicada: 0, horasTrabalhadas: 0, horasParadas: 0 };
          relatorioTalhoes.set(chave, linha);
        }
        return linha;
      };

      for (const raw of (apontResult.rows ?? []) as Record<string, unknown>[]) {
        const codEq = oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO");
        const codFaz = oracleNumber(raw, "cod_fazenda", "COD_FAZENDA");
        const codTal = oracleNumber(raw, "cod_talhao", "COD_TALHAO");
        const zona = oracleNumber(raw, "zona", "ZONA");
        const area = oracleNumber(raw, "area", "AREA") ?? 0;
        const volume = oracleNumber(raw, "mt_cubicos", "MT_CUBICOS") ?? 0;
        const laminaArea = oracleNumber(raw, "lamina_area", "LAMINA_AREA") ?? 0;
        const horas = oracleNumber(raw, "tempo_aplicacao", "TEMPO_APLICACAO") ?? 0;
        const dia = oracleText(raw, "dia", "DIA");

        const campo = resolveCampo(
          codFaz,
          codTal,
          zona,
          oracleText(raw, "campo_regiao", "CAMPO_REGIAO"),
          campoMap,
          zonaCampo,
        );

        if (!equipMatchesFiltro(codEq)) continue;
        if (!equipMatchesTipo(codEq)) continue;
        if (campoFiltro && campo !== campoFiltro) continue;
        if (!pertenceASelecao(codFazendas, codFaz) || !pertenceASelecao(codTalhoes, codTal)) continue;

        const linhaTalhao = obterTalhao(codFaz, codTal);
        linhaTalhao.areaAplicada += area;
        linhaTalhao.horasTrabalhadas += horas;

        if (codEq != null) {
          const bucket = apontPorEquip.get(codEq) ?? { area: 0, volume: 0, horas: 0, areaMm: 0, laminaArea: 0 };
          bucket.area += area;
          bucket.volume += volume;
          bucket.horas += horas;
          bucket.areaMm += area;
          bucket.laminaArea += laminaArea;
          apontPorEquip.set(codEq, bucket);
        }

        const campoBucket = apontPorCampo.get(campo) ?? { area: 0, volume: 0, horas: 0, areaMm: 0, laminaArea: 0 };
        campoBucket.area += area;
        campoBucket.horas += horas;
        apontPorCampo.set(campo, campoBucket);

        if (codEq != null) {
          const porEquipamento = horasApontPorCampoEquip.get(campo) ?? new Map<number, number>();
          porEquipamento.set(codEq, (porEquipamento.get(codEq) ?? 0) + horas);
          horasApontPorCampoEquip.set(campo, porEquipamento);
        }

        if (dia) areaPorDia.set(dia, (areaPorDia.get(dia) ?? 0) + area);
      }

      const progResult = await conn.execute(
        `SELECT x.cod_equipamento,
                x.ano_ordemservico,
                x.nr_ordemservico,
                x.item_ordemservico,
                x.sequencia,
                x.cod_fazenda,
                x.cod_talhao,
                x.data_inicio,
                x.data_termino,
                x.area,
                x.comprimento,
                x.distancia,
                x.hora_inicio,
                x.hora_termino,
                x.cod_tipoirrigacao,
                x.vazao,
                x.velocidade,
                x.largura_faixa,
                MAX(ra.descricao) AS campo_regiao
           FROM (
                 SELECT ins.cod_insumo AS cod_equipamento,
                        o.ano_ordemservico,
                        o.nr_ordemservico,
                        it.item_ordemservico,
                        ins.sequencia,
                        it.cod_fazenda,
                        it.cod_talhao,
                        TO_CHAR(TRUNC(o.data_inicio), 'YYYY-MM-DD') AS data_inicio,
                        TO_CHAR(TRUNC(NVL(o.data_termino, o.data_inicio)), 'YYYY-MM-DD') AS data_termino,
                        CASE
                          WHEN MAX(it.cod_tipoirrigacao) = 3
                           AND MAX(NVL(ins.comprimento, 0)) > 0
                           AND MAX(NVL(esp.qtde_tubos_pri, 0) * NVL(esp.comprimento, 0)) > 0
                          THEN MAX(NVL(ins.comprimento, 0))
                               * MAX(NVL(esp.qtde_tubos_pri, 0) * NVL(esp.comprimento, 0)) / 10000
                          ELSE MAX(NVL(it.area, 0))
                        END AS area,
                        NVL(ins.comprimento, 0) AS comprimento,
                        NVL(ins.distancia, 0) AS distancia,
                        ins.hora_inicio,
                        ins.hora_termino,
                        MAX(it.cod_tipoirrigacao) AS cod_tipoirrigacao,
                        MAX(NVL(ins.vazao, 0)) AS vazao,
                        MAX(NVL(ins.velocidade, 0)) AS velocidade,
                        MAX(NVL(esp.qtde_tubos_pri, 0) * NVL(esp.comprimento, 0)) AS largura_faixa
                   FROM agricola.irrigacaoosinsumo ins
                   JOIN agricola.irrigacaoositem it
                     ON ins.cod_grupoempresa = it.cod_grupoempresa
                    AND ins.cod_empresa = it.cod_empresa
                    AND ins.cod_filial = it.cod_filial
                    AND ins.ano_ordemservico = it.ano_ordemservico
                    AND ins.nr_ordemservico = it.nr_ordemservico
                    AND ins.item_ordemservico = it.item_ordemservico
                   JOIN agricola.ordemservico o
                     ON o.ano_ordemservico = it.ano_ordemservico
                    AND o.nr_ordemservico = it.nr_ordemservico
                   LEFT JOIN agricola.irrigacaoespacamento esp
                     ON esp.cod_espacamento = ins.cod_espacamento
                  WHERE ins.tipo_insumo = 'E'
                    AND ${OS_PERIOD_FILTER}
                    AND (:codEquipamento IS NULL OR ins.cod_insumo = :codEquipamento)
                    AND (:codFazenda IS NULL OR it.cod_fazenda = :codFazenda)
                    AND (:codTalhao IS NULL OR it.cod_talhao = :codTalhao)
                  GROUP BY ins.cod_insumo,
                           o.ano_ordemservico,
                           o.nr_ordemservico,
                           it.item_ordemservico,
                           ins.sequencia,
                           it.cod_fazenda,
                           it.cod_talhao,
                           TRUNC(o.data_inicio),
                           TRUNC(NVL(o.data_termino, o.data_inicio)),
                           NVL(ins.comprimento, 0),
                           NVL(ins.distancia, 0),
                           ins.hora_inicio,
                           ins.hora_termino
                ) x
           LEFT JOIN agricola.historico_fazenda hf
             ON hf.cod_fazenda = x.cod_fazenda
            AND hf.data_inicio <= TO_DATE(x.data_inicio, 'YYYY-MM-DD')
            AND (hf.data_fim IS NULL OR hf.data_fim >= TO_DATE(x.data_inicio, 'YYYY-MM-DD'))
           LEFT JOIN agricola.regiao_agricola ra
             ON ra.cod_regiaoagricola = hf.cod_regiaoagricola
          GROUP BY x.cod_equipamento,
                   x.ano_ordemservico,
                   x.nr_ordemservico,
                   x.item_ordemservico,
                   x.sequencia,
                   x.cod_fazenda,
                   x.cod_talhao,
                   x.data_inicio,
                   x.data_termino,
                   x.area,
                   x.comprimento,
                   x.distancia,
                   x.hora_inicio,
                   x.hora_termino,
                   x.cod_tipoirrigacao,
                   x.vazao,
                   x.velocidade,
                   x.largura_faixa`,
        binds,
      );

      type ProgBaseAgg = { area: number; horas: number };
      type ProgAgg = ProgBaseAgg & {
        laminaArea: number;
        laminaPeso: number;
        velocidadeArea: number;
        velocidadePeso: number;
        larguraArea: number;
        larguraPeso: number;
      };
      const progPorEquip = new Map<number, ProgAgg>();
      const progPorCampo = new Map<string, ProgBaseAgg>();
      const progPorPeriodo = new Map<string, ProgBaseAgg & { dataInicio: string; dataFim: string }>();
      // Nos demais tipos, conta a área do item uma vez por equipamento e uma vez no total.
      const areaJaContada = new Set<string>();
      const areaJaContadaPorEquipamento = new Set<string>();
      const diasPorEquip = new Map<number, Set<string>>();
      const diasPorCampo = new Map<string, Set<string>>();
      const diasPorPeriodo = new Map<string, Set<string>>();

      for (const raw of (progResult.rows ?? []) as Record<string, unknown>[]) {
        const codEq = oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO");
        const anoOs = oracleNumber(raw, "ano_ordemservico", "ANO_ORDEMSERVICO");
        const nrOs = oracleNumber(raw, "nr_ordemservico", "NR_ORDEMSERVICO");
        const itemOs = oracleNumber(raw, "item_ordemservico", "ITEM_ORDEMSERVICO");
        const codFaz = oracleNumber(raw, "cod_fazenda", "COD_FAZENDA");
        const codTal = oracleNumber(raw, "cod_talhao", "COD_TALHAO");
        const areaItem = oracleNumber(raw, "area", "AREA") ?? 0;
        const codTipoIrrigacao = oracleNumber(raw, "cod_tipoirrigacao", "COD_TIPOIRRIGACAO");
        const vazao = oracleNumber(raw, "vazao", "VAZAO") ?? 0;
        const velocidadeInformada = oracleNumber(raw, "velocidade", "VELOCIDADE") ?? 0;
        const larguraFaixa = oracleNumber(raw, "largura_faixa", "LARGURA_FAIXA") ?? 0;
        const comprimento = oracleNumber(raw, "comprimento", "COMPRIMENTO") ?? 0;
        const distancia = oracleNumber(raw, "distancia", "DISTANCIA") ?? 0;
        const horasTurno = hoursSpan(
          oracleText(raw, "hora_inicio", "HORA_INICIO"),
          oracleText(raw, "hora_termino", "HORA_TERMINO"),
        );
        const di = oracleText(raw, "data_inicio", "DATA_INICIO") || dataInicio;
        const df = oracleText(raw, "data_termino", "DATA_TERMINO") || di;
        const clipped = clipIsoRange(di, df, dataInicio, dataFim);

        const campo = resolveCampo(
          codFaz,
          codTal,
          null,
          oracleText(raw, "campo_regiao", "CAMPO_REGIAO"),
          campoMap,
          zonaCampo,
        );
        if (!equipMatchesFiltro(codEq)) continue;
        if (!equipMatchesTipo(codEq)) continue;
        if (campoFiltro && campo !== campoFiltro) continue;
        if (!pertenceASelecao(codFazendas, codFaz) || !pertenceASelecao(codTalhoes, codTal)) continue;

        // Para Turbomaq, a consulta calcula a faixa irrigada pelo comprimento
        // e espaçamento. it.area representa a área do talhão, não essa faixa.
        const areaKey = `${anoOs ?? ""}|${nrOs ?? ""}|${itemOs ?? ""}`;
        const contarAreaItem = !areaJaContada.has(areaKey);
        if (contarAreaItem) areaJaContada.add(areaKey);
        const areaEquipamentoKey = `${codEq ?? ""}|${areaKey}`;
        const contarAreaEquipamento = !areaJaContadaPorEquipamento.has(areaEquipamentoKey);
        if (contarAreaEquipamento) areaJaContadaPorEquipamento.add(areaEquipamentoKey);
        // Para pivô, cada sequência representa uma programação do equipamento.
        const areaPivo = codTipoIrrigacao === 2 && comprimento > 0 && distancia > 0
          ? comprimento * distancia / 10000
          : null;
        const areaEquipamento = areaPivo ?? (contarAreaEquipamento ? areaItem : 0);
        const areaTotal = areaPivo ?? (contarAreaItem ? areaItem : 0);

        const larguraEfetiva = codTipoIrrigacao === 3 ? larguraFaixa : comprimento || larguraFaixa;
        const areaLamina = codTipoIrrigacao === 2 && comprimento > 0 && distancia > 0
          ? comprimento * distancia / 10000
          : areaItem;
        const velocidadeProgramada = velocidadeInformada > 0
          ? velocidadeInformada
          : distancia > 0 && horasTurno > 0
            ? distancia / horasTurno
            : null;
        const mmHaProgramado = codTipoIrrigacao === 3
          ? vazao > 0 && velocidadeProgramada != null && velocidadeProgramada > 0 && larguraEfetiva > 0
            ? vazao / (velocidadeProgramada * larguraEfetiva) * 1000
            : null
          : vazao > 0 && horasTurno > 0 && areaLamina > 0
            ? vazao * horasTurno / areaLamina / 10
            : null;

        if (clipped) {
          const marcar = (map: Map<string, Set<string>>, key: string) => {
            const set = map.get(key) ?? new Set<string>();
            for (const day of eachIsoDay(clipped.start, clipped.end)) set.add(isoDate(day));
            map.set(key, set);
          };
          if (codEq != null) {
            const set = diasPorEquip.get(codEq) ?? new Set<string>();
            for (const day of eachIsoDay(clipped.start, clipped.end)) set.add(isoDate(day));
            diasPorEquip.set(codEq, set);
          }
          marcar(diasPorCampo, campo);
          marcar(diasPorPeriodo, `${di}|${df}`);
        }

        if (codEq != null) {
          const bucket = progPorEquip.get(codEq) ?? {
            area: 0, horas: 0, laminaArea: 0, laminaPeso: 0,
            velocidadeArea: 0, velocidadePeso: 0, larguraArea: 0, larguraPeso: 0,
          };
          bucket.area += areaEquipamento;
          if (areaEquipamento > 0 && mmHaProgramado != null && Number.isFinite(mmHaProgramado)) {
            bucket.laminaArea += mmHaProgramado * areaEquipamento;
            bucket.laminaPeso += areaEquipamento;
          }
          if (areaEquipamento > 0 && velocidadeProgramada != null && Number.isFinite(velocidadeProgramada)) {
            bucket.velocidadeArea += velocidadeProgramada * areaEquipamento;
            bucket.velocidadePeso += areaEquipamento;
          }
          if (areaEquipamento > 0 && larguraEfetiva > 0) {
            bucket.larguraArea += larguraEfetiva * areaEquipamento;
            bucket.larguraPeso += areaEquipamento;
          }
          progPorEquip.set(codEq, bucket);
        }

        const campoBucket = progPorCampo.get(campo) ?? { area: 0, horas: 0 };
        campoBucket.area += areaTotal;
        progPorCampo.set(campo, campoBucket);

        const periodoKey = `${di}|${df}`;
        const periodoBucket = progPorPeriodo.get(periodoKey) ?? { area: 0, horas: 0, dataInicio: di, dataFim: df };
        periodoBucket.area += areaTotal;
        progPorPeriodo.set(periodoKey, periodoBucket);
      }

      for (const [cod, dias] of diasPorEquip) {
        const bucket = progPorEquip.get(cod) ?? {
          area: 0, horas: 0, laminaArea: 0, laminaPeso: 0,
          velocidadeArea: 0, velocidadePeso: 0, larguraArea: 0, larguraPeso: 0,
        };
        bucket.horas = horasDosDias(dias);
        progPorEquip.set(cod, bucket);
      }
      for (const [campo, dias] of diasPorCampo) {
        const bucket = progPorCampo.get(campo) ?? { area: 0, horas: 0 };
        bucket.horas = horasDosDias(dias);
        progPorCampo.set(campo, bucket);
      }
      for (const [key, dias] of diasPorPeriodo) {
        const bucket = progPorPeriodo.get(key);
        if (bucket) bucket.horas = horasDosDias(dias);
      }

      const equipamentos = new Set<number>([...apontPorEquip.keys(), ...progPorEquip.keys()]);
      const programadoRealizado: IrrigacaoEquipLinha[] = [...equipamentos]
        .map((cod) => {
          const meta = equipMeta.get(cod);
          const aplic = apontPorEquip.get(cod) ?? { area: 0, volume: 0, horas: 0, areaMm: 0, laminaArea: 0 };
          const prog = progPorEquip.get(cod) ?? {
            area: 0, horas: 0, laminaArea: 0, laminaPeso: 0,
            velocidadeArea: 0, velocidadePeso: 0, larguraArea: 0, larguraPeso: 0,
          };
          const mmHa = aplic.areaMm > 0
            ? round2(aplic.laminaArea > 0 ? aplic.laminaArea / aplic.areaMm : aplic.volume / aplic.areaMm / 10)
            : null;
          const mmHaProgramado = prog.laminaPeso > 0 ? round2(prog.laminaArea / prog.laminaPeso) : null;
          const velocidadeProgramada = prog.velocidadePeso > 0 ? round2(prog.velocidadeArea / prog.velocidadePeso) : null;
          const larguraEfetiva = prog.larguraPeso > 0 ? prog.larguraArea / prog.larguraPeso : 0;
          const velocidadeRealizada = aplic.horas > 0 && larguraEfetiva > 0
            ? round2(aplic.area * 10000 / aplic.horas / larguraEfetiva)
            : null;
          return {
            tipo: meta?.tipo ?? "Sem tipo",
            codEquipamento: cod,
            areaProgramada: round4(prog.area),
            areaAplicada: round2(aplic.area),
            hrsProgramada: round3(prog.horas),
            hrsTrabalhadas: round3(aplic.horas),
            hrsParadas: 0,
            efiArea: ratio(aplic.area, prog.area),
            efiHoras: ratio(aplic.horas, prog.horas),
            disponibilidade: null,
            horasPotenciais: 0,
            horasOficina: 0,
            mmHa,
            mmHaProgramado,
            velocidadeProgramada,
            velocidadeRealizada,
          };
        })
        .filter((row) => row.areaProgramada > 0 || row.areaAplicada > 0 || row.hrsProgramada > 0 || row.hrsTrabalhadas > 0)
        .sort((a, b) => a.tipo.localeCompare(b.tipo, "pt-BR") || a.codEquipamento - b.codEquipamento);

      const totalAreaProg = round4(programadoRealizado.reduce((s, r) => s + r.areaProgramada, 0));
      const totalAreaAplic = round2(programadoRealizado.reduce((s, r) => s + r.areaAplicada, 0));
      const totalVolume = round2([...apontPorEquip.values()].reduce((s, r) => s + r.volume, 0));
      const totalAreaVol = [...apontPorEquip.values()].reduce((s, r) => s + r.areaMm, 0);

      const paradasResult = await conn.execute(
        `SELECT TRIM(NVL(m.descricao, 'Motivo ' || TO_CHAR(a.cod_motivo))) AS motivo,
                a.cod_insumo AS cod_equipamento,
                i.cod_fazenda,
                i.cod_talhao,
                i.zona,
                (SELECT ra.descricao
                   FROM agricola.historico_fazenda hf
                   JOIN agricola.regiao_agricola ra ON ra.cod_regiaoagricola = hf.cod_regiaoagricola
                  WHERE hf.cod_fazenda = i.cod_fazenda
                    AND TRUNC(hf.data_inicio) <= TRUNC(b.data_apontamento)
                    AND (hf.data_fim IS NULL OR TRUNC(hf.data_fim) >= TRUNC(b.data_apontamento))
                  ORDER BY hf.data_inicio DESC
                  FETCH FIRST 1 ROW ONLY) AS campo_regiao,
                a.inicio,
                a.termino
           FROM agricola.irrigacaomotivoparada a
           INNER JOIN agricola.apontamento b
              ON a.cod_grupoempresa = b.cod_grupoempresa
             AND a.cod_empresa = b.cod_empresa
             AND a.cod_filial = b.cod_filial
             AND a.ano_apontamento = b.ano_apontamento
             AND a.nr_apontamento = b.nr_apontamento
           LEFT JOIN agricola.irrigacaoapontitem i
              ON i.cod_grupoempresa = a.cod_grupoempresa
             AND i.cod_empresa = a.cod_empresa
             AND i.cod_filial = a.cod_filial
             AND i.ano_apontamento = a.ano_apontamento
             AND i.nr_apontamento = a.nr_apontamento
             AND i.item_apontamento = a.item_apontamento
           LEFT JOIN laboratorio.motivo m
             ON m.cod_grupoempresa = a.cod_grupoempresa
            AND m.cod_empresa = a.cod_empresa
            AND m.cod_filial = a.cod_filial
            AND m.cod_motivo = a.cod_motivo
          WHERE b.tipo_apontamento = 'I'
            AND b.data_apontamento >= TO_DATE(:dataInicio, 'YYYY-MM-DD')
            AND b.data_apontamento < TO_DATE(:dataFim, 'YYYY-MM-DD') + 1
            AND (:codEquipamento IS NULL OR a.cod_insumo = :codEquipamento)`,
        bindsParadas,
      );

      const motivoHoras = new Map<string, number>();
      const equipHoras = new Map<number, number>();
      let horasParadasTotal = 0;
      for (const raw of (paradasResult.rows ?? []) as Record<string, unknown>[]) {
        const motivo = oracleText(raw, "motivo", "MOTIVO") || "Sem motivo";
        const codEq = oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO");
        const codFaz = oracleNumber(raw, "cod_fazenda", "COD_FAZENDA");
        const codTal = oracleNumber(raw, "cod_talhao", "COD_TALHAO");
        const zona = oracleNumber(raw, "zona", "ZONA");
        const campo = resolveCampo(codFaz, codTal, zona, oracleText(raw, "campo_regiao", "CAMPO_REGIAO"), campoMap, zonaCampo);
        const horas = hoursSpan(
          oracleText(raw, "inicio", "INICIO"),
          oracleText(raw, "termino", "TERMINO"),
        );
        if (horas <= 0) continue;
        // Horário de pico não representa indisponibilidade operacional e não
        // deve compor as horas paradas nem as horas totais do equipamento.
        if (isMotivoHorarioPico(motivo)) continue;
        if (!equipMatchesFiltro(codEq)) continue;
        if (!equipMatchesTipo(codEq)) continue;
        if (!paradaPertenceAoLocal(campoFiltro, codFazenda, campo, codFaz, codTalhao, codTal)) continue;
        if (!pertenceASelecao(codFazendas, codFaz) || !pertenceASelecao(codTalhoes, codTal)) continue;
        obterTalhao(codFaz, codTal).horasParadas += horas;
        motivoHoras.set(motivo, (motivoHoras.get(motivo) ?? 0) + horas);
        if (codEq != null) {
          equipHoras.set(codEq, (equipHoras.get(codEq) ?? 0) + horas);
        }
        horasParadasTotal += horas;
      }

      const paradasPorMotivo: IrrigacaoParadaMotivo[] = [...motivoHoras.entries()]
        .map(([motivo, horas]) => ({ motivo, horas: round3(horas) }))
        .sort((a, b) => b.horas - a.horas);

      const paradasPorEquipamento: IrrigacaoParadaEquip[] = [...equipHoras.entries()]
        .map(([cod, horas]) => ({ codEquipamento: cod, horas: round3(horas) }))
        .sort((a, b) => b.horas - a.horas);

      const horasTotaisPorEquipamento = horasTotaisControle(dataInicio, dataFim);
      for (const row of programadoRealizado) {
        row.hrsTrabalhadas = round3(apontPorEquip.get(row.codEquipamento)?.horas ?? 0);
        row.hrsParadas = round3(equipHoras.get(row.codEquipamento) ?? 0);
        // No Controle, as horas do equipamento representam o tempo total
        // registrado: operação mais parada no período filtrado.
        row.hrsProgramada = round3(row.hrsTrabalhadas + row.hrsParadas);
        row.efiHoras = ratio(row.hrsTrabalhadas, row.hrsProgramada);
      }

      const campos = [...new Set([...apontPorCampo.keys(), ...progPorCampo.keys()])]
        .filter((c) => c !== "Sem campo")
        .sort();
      const eficienciaPorCampo: IrrigacaoEficienciaCampo[] = campos.map((campo) => {
        const aplic = apontPorCampo.get(campo) ?? { area: 0, horas: 0, volume: 0, areaMm: 0 };
        const prog = progPorCampo.get(campo) ?? { area: 0, horas: 0 };
        let horasTotaisDoCampo = 0;
        const horasPorEquipamento = horasApontPorCampoEquip.get(campo);
        if (horasPorEquipamento) {
          for (const [codEquipamento, horasNoCampo] of horasPorEquipamento) {
            const horasDoEquipamento = apontPorEquip.get(codEquipamento)?.horas ?? 0;
            // Distribui o total fixo proporcionalmente às horas apontadas em cada campo.
            if (horasDoEquipamento > 0) horasTotaisDoCampo += horasTotaisPorEquipamento * horasNoCampo / horasDoEquipamento;
          }
        }
        return {
          campo,
          efiArea: ratio(aplic.area, prog.area),
          // O denominador segue a mesma regra por data da tabela por equipamento.
          efiHoras: ratio(aplic.horas, horasTotaisDoCampo),
        };
      });

      const periodosProgramados: IrrigacaoPeriodoProgramado[] = [...progPorPeriodo.values()]
        .map((row) => {
          let aplic = 0;
          for (const [dia, area] of areaPorDia) {
            if (dia >= row.dataInicio && dia <= row.dataFim) aplic += area;
          }
          return {
            dataInicio: row.dataInicio,
            dataFim: row.dataFim,
            areaProgramada: round4(row.area),
            areaAplicada: round2(aplic),
            eficiencia: ratio(aplic, row.area),
          };
        })
        .sort((a, b) => b.dataInicio.localeCompare(a.dataInicio));

      return {
        equipMeta,
        relatorioTalhoes: [...relatorioTalhoes.values()],
        programadoRealizado,
        totalAreaProg,
        totalAreaAplic,
        totalVolume,
        totalAreaVol,
        paradasPorMotivo,
        paradasPorEquipamento,
        horasParadasTotal,
        eficienciaPorCampo,
        periodosProgramados,
        campos,
        diasPorEquip,
      };
    }),
    gerarDisponibilidadeHorasCompleta(dataInicio, dataFim).catch((error) => {
      console.warn(
        "[irrigacao] falha na disponibilidade do equipamento.",
        error instanceof Error ? error.message : error,
      );
      return null;
    }),
  ]);

  for (const row of payload.programadoRealizado) {
    const disp = dispCompleta?.porEquip.get(row.codEquipamento);
    row.disponibilidade = disp?.disponibilidadePct ?? null;
    row.horasPotenciais = disp?.horasPotenciais ?? 0;
    row.horasOficina = disp?.horasOficina ?? 0;
  }

  const extraEquips = payload.programadoRealizado
    .filter((row) => !opcoesBase.equipamentos.some((eq) => eq.codEquipamento === row.codEquipamento))
    .map((row) => ({
      codEquipamento: row.codEquipamento,
      descricao: payload.equipMeta.get(row.codEquipamento)?.descricao || String(row.codEquipamento),
      tipo: payload.equipMeta.get(row.codEquipamento)?.tipo || row.tipo,
    }));

  return {
    filtros: { dataInicio, dataFim, codEquipamento, codEquipamentos, codFazenda, codTalhao, codFazendas, codTalhoes, campo: campoFiltro, tipoEquipamento: tipoFiltro },
    kpis: {
      areaProgramada: payload.totalAreaProg,
      areaAplicada: payload.totalAreaAplic,
      eficiencia: ratio(payload.totalAreaAplic, payload.totalAreaProg),
      mmHa: payload.totalAreaVol > 0 ? round2(payload.totalVolume / payload.totalAreaVol / 10) : null,
      volumeM3: payload.totalVolume,
    },
    programadoRealizado: payload.programadoRealizado,
    relatorioTalhoes: payload.relatorioTalhoes,
    paradasPorMotivo: payload.paradasPorMotivo,
    paradasPorEquipamento: payload.paradasPorEquipamento,
    eficienciaPorCampo: payload.eficienciaPorCampo,
    periodosProgramados: payload.periodosProgramados,
    opcoes: {
      equipamentos: extraEquips.length ? [...opcoesBase.equipamentos, ...extraEquips] : opcoesBase.equipamentos,
      fazendas: opcoesBase.fazendas,
      talhoes: opcoesBase.talhoes,
      campos: [...new Set([...opcoesBase.campos, ...payload.campos])].sort(),
      tipos: [...new Set([...opcoesBase.tipos, ...payload.programadoRealizado.map((row) => row.tipo)])]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    },
    horasParadasTotal: round3(payload.horasParadasTotal),
  };
}
