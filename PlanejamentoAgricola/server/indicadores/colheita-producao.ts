import { montarConsumoAnalitico } from "./consumo-analitico.js";
import { selecionarProducaoMapa } from "../../src/lib/mapa-consumo.js";
import { listarEntradaCanaCaminhao } from "../colheita/entrada-cana-caminhao-list.js";
import { listarEntradaCanaMaquinaList } from "../colheita/entrada-cana-maquina-list.js";
import { listarTempoPatio } from "../colheita/entrada-cana-tempo-patio-list.js";
import { listarFazendaUsina } from "../colheita/fazenda-usina.js";
import { normalizePeriodoColheita } from "../colheita/periodo-colheita.js";
import { listarHorasMaquina, type HorasMaquinaRow } from "../colheita/horas-maquina.js";
import {
  deleteOrdsItem,
  diaUtcFromIso,
  postOrdsItem,
  putOrdsItem,
  scanOrdsCollection,
  invalidateOrdsPageCache,
  toNumber,
} from "../colheita/ords-common.js";
import {
  buscarParadaColheitaOrds,
  deletarParadaColheitaOrdsLocal,
  listarParadasColheitaOrdsLocal,
  mapParadaColheitaOrds,
  salvarParadaColheitaOrdsLocal,
} from "./parada-colheita-store.js";
import { db } from "../db.js";
import {
  enrichQualidadeImpureza,
  loadQualidadeColheita,
  type ColheitaQualidadeData,
} from "./colheita-qualidade.js";
import { oracleDate, oracleNumber, oracleText, runLimited, withOracle } from "../oracle.js";
import {
  gerarDisponibilidadeHorasCompleta,
  gerarDisponibilidadeHorasPorEquipamento,
  mergeDispHorasEquipamentos,
  type DispHorasEquip,
  type PeriodoVigenciaEquip,
} from "./disponibilidade-equipamentos.js";
import { anexarHorasRodadas } from "../../src/lib/colheita-horas-rodadas.js";
import {
  destinosParadaColheita,
  horasDisponiveisParaRodar,
  eficienciaHorasParaRodar,
  intervalosParadaProgramada,
  emptyHorasOperacao,
  horasOutrasAtividades,
  horasParadaProgramadaNoDia,
  repartirHorasOperacao,
  somarHorasOperacao,
  type HorasOperacaoPartes,
} from "../../src/lib/horas-operacao.js";
import { addIsoDays, calcularCapacidadeColhedoras, decomporNaoAtingimentoMeta } from "../../src/lib/capacidade-colhedoras.js";
import { COD_MATERIAIS_OLEO_HIDRAULICO } from "../../src/lib/consumo-oleo-hidraulico.js";
import { calcularHorasHorimetro, type LeituraHorimetro } from "./ctt-horimetro.js";
import { equipamentosCttComTag } from "./ctt-tags.js";

const TIPO_COLHEDORA = 81;
const TIPOS_TRANSBORDO = new Set([90, 93]);
/** Tratores de colheita (historico vigente) — alinhado ao rateio objeto 116. */
const TIPOS_TRATOR_COLHEITA = new Set([12, 93, 64, 6]);
const DEFAULT_COLHEITA_DIARIA_ORDS_URL =
  "https://g58645a2c384a96-bd1.adb.sa-saopaulo-1.oraclecloudapps.com/ords/admin/colheitadiaria/";
const DEFAULT_PARADA_COLHEITA_ORDS_URL =
  "https://g58645a2c384a96-bd1.adb.sa-saopaulo-1.oraclecloudapps.com/ords/admin/paradacolheita/";

/** Cards de disponibilidade por tipo vigente em historico_tipoequipamento. */
export const KPI_CATEGORIAS = [
  {
    id: "colhedora",
    label: "COLHEDORA",
    tipos: [81],
    classificacoes: [] as number[],
    icon: "colhedora.svg",
  },
  {
    id: "transbordo",
    label: "TRATOR TRANSBORDO",
    tipos: [93],
    classificacoes: [] as number[],
    icon: "transbordo.svg",
  },
  {
    id: "impl_transb",
    label: "IMPL. TRANSB",
    tipos: [90],
    classificacoes: [] as number[],
    icon: "impl-transb.svg",
  },
  {
    id: "cav_mecanico",
    label: "CAV. MECÂNICO",
    tipos: [30],
    classificacoes: [] as number[],
    icon: "cav-mecanico.svg",
  },
  {
    id: "reboque",
    label: "REBOQUE",
    tipos: [8],
    classificacoes: [] as number[],
    icon: "reboque.svg",
  },
] as const;

const TIPOS_KPI_FROTA = new Set(KPI_CATEGORIAS.flatMap((k) => k.tipos));

function kpiIdPorTipo(codTipo: number | null): (typeof KPI_CATEGORIAS)[number]["id"] | null {
  if (codTipo == null) return null;
  for (const k of KPI_CATEGORIAS) {
    if (k.tipos.includes(codTipo as (typeof k.tipos)[number])) return k.id;
  }
  return null;
}

/** OS aberta com tipo vigente (dtencerramento IS NULL + historico data_fim IS NULL).
 * Colhedora (tipo 81): O.S. com plano de prevenção não conta como parada. */
const SQL_OS_PARADO_VIGENTE = `EXISTS (
  SELECT 1
    FROM automotivo.ordemservico os
   WHERE os.dtencerramento IS NULL
     AND os.cod_equipamento = e.cod_equipamento
     AND (ht.cod_tipoequipamento <> ${TIPO_COLHEDORA} OR os.cod_planoprevencao IS NULL)
     AND EXISTS (
       SELECT 1
         FROM automotivo.historico_tipoequipamento b
        WHERE b.data_fim IS NULL
          AND b.cod_equipamento = os.cod_equipamento
          AND b.cod_tipoequipamento = ht.cod_tipoequipamento
     )
)`;

function codGrupoEmpresa() {
  return Number(process.env.COD_GRUPOEMPRESA || 1);
}

function colheitaDiariaOrdsUrl() {
  return (process.env.ORDS_COLHEITA_DIARIA_URL?.trim() || DEFAULT_COLHEITA_DIARIA_ORDS_URL).replace(/\/?$/, "/");
}

export function paradaColheitaOrdsUrl() {
  return (process.env.ORDS_PARADA_COLHEITA_URL?.trim() || DEFAULT_PARADA_COLHEITA_ORDS_URL).replace(/\/?$/, "/");
}

export async function gerarToneladasColheitaDiaria(dataInicio: string, dataFim: string) {
  const entrada = await listarEntradaCanaMaquinaList({ dataInicio, dataFim });
  const porDia = new Map<string, number>();
  for (const row of entrada.dados) {
    const dia = diaUtcFromIso(row.dataColheita);
    if (!dia) continue;
    porDia.set(dia, (porDia.get(dia) ?? 0) + (row.peso ?? 0));
  }
  return iterDias(dataInicio, dataFim).map((data) => ({
    data,
    toneladas: money(porDia.get(data) ?? 0),
    previsao: null,
    cotaDiaria: 0,
  }));
}
export async function gerarToneladasColheitaDiariaApi(dataInicio: string, dataFim: string) {
  const collected = await scanOrdsCollection(colheitaDiariaOrdsUrl(), {
    maxRows: 20_000,
    match: (item) => {
      const dia = diaUtcFromIso(item.data_colheita);
      return Boolean(dia && dia >= dataInicio && dia <= dataFim);
    },
    map: (item) => {
      const dia = diaUtcFromIso(item.data_colheita);
      const toneladas = toNumber(item.toneladas) ?? 0;
      const hora = toNumber(item.hora_colheita);
      const horasEfetivas = hora != null ? hora - 7 : null;
      const previsao = horasEfetivas != null && horasEfetivas > 0 ? (toneladas / horasEfetivas) * 24 : null;
      return dia
        ? {
            dia,
            toneladas,
            previsao,
            atr: toNumber(item.atr),
            cotaDiaria: toNumber(item.cotadiaria) ?? 0,
            metaDiaria: toNumber(item.meta ?? item.Meta ?? item.META) ?? 0,
          }
        : null;
    },
  });
  const porDia = new Map<string, { toneladas: number; previsao: number | null; atrW: number; atrPeso: number; cotaDiaria: number; metaDiaria: number }>();
  for (const row of collected.dados as Array<{
    dia: string;
    toneladas: number;
    previsao: number | null;
    atr: number | null;
    cotaDiaria: number;
    metaDiaria: number;
  }>) {
    const atual = porDia.get(row.dia) ?? { toneladas: 0, previsao: null, atrW: 0, atrPeso: 0, cotaDiaria: 0, metaDiaria: 0 };
    atual.toneladas += row.toneladas;
    atual.cotaDiaria += row.cotaDiaria ?? 0;
    atual.metaDiaria += row.metaDiaria ?? 0;
    if (row.previsao != null) atual.previsao = (atual.previsao ?? 0) + row.previsao;
    if (row.atr != null && row.toneladas > 0) {
      atual.atrW += row.atr * row.toneladas;
      atual.atrPeso += row.toneladas;
    }
    porDia.set(row.dia, atual);
  }
  return iterDias(dataInicio, dataFim).map((data) => ({
    data,
    toneladas: money(porDia.get(data)?.toneladas ?? 0),
    previsao: porDia.get(data)?.previsao == null ? null : money(porDia.get(data)!.previsao!),
    atr: porDia.get(data)?.atrPeso ? money(porDia.get(data)!.atrW / porDia.get(data)!.atrPeso) : null,
    cotaDiaria: money(porDia.get(data)?.cotaDiaria ?? 0),
    metaDiaria: money(porDia.get(data)?.metaDiaria ?? 0),
  }));
}

function money(n: number) {
  return Math.round((n || 0) * 100) / 100;
}

function isoTodayLocal() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function horasTrabalhadasColhedoraPorDia(rows: HorasMaquinaRow[], colhedoraIds: Set<number>) {
  const filtradas = rows.filter((row) => row.codEquipamento != null && colhedoraIds.has(row.codEquipamento));
  const comRodadas = anexarHorasRodadas(filtradas);
  const map = new Map<string, number>();
  for (const row of comRodadas) {
    const dia = diaUtcFromIso(row.data);
    if (!dia) continue;
    const horas = row.horasMotorRodadas;
    if (horas == null || !(horas > 0) || horas > 36) continue;
    map.set(dia, (map.get(dia) ?? 0) + horas);
  }
  return map;
}

function normalizeText(value: string | null | undefined) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

export type CategoriaEquip = "colhedora" | "trator" | "caminhao" | "transbordo" | "outros";

export function classificarEquipamento(descTipo: string | null, codTipo: number | null): CategoriaEquip {
  if (codTipo === TIPO_COLHEDORA) return "colhedora";
  if (codTipo != null && TIPOS_TRANSBORDO.has(codTipo)) return "transbordo";
  if (codTipo != null && TIPOS_TRATOR_COLHEITA.has(codTipo)) return "trator";
  const d = normalizeText(descTipo);
  if (d.includes("COLHED")) return "colhedora";
  if (d.includes("CAMINH")) return "caminhao";
  if (d.includes("TRANSBORD")) return "transbordo";
  if (d.includes("TRATOR")) return "trator";
  return "outros";
}

function letraTurno(value: string | null): "A" | "B" | "C" | null {
  const raw = String(value ?? "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!raw) return null;
  if (raw === "A" || raw === "1" || raw === "TURNO A" || raw === "TURNOA") return "A";
  if (raw === "B" || raw === "2" || raw === "TURNO B" || raw === "TURNOB") return "B";
  if (raw === "C" || raw === "3" || raw === "TURNO C" || raw === "TURNOC") return "C";
  const match = raw.match(/TURNO\s*([ABC])/);
  return match?.[1] === "A" || match?.[1] === "B" || match?.[1] === "C" ? match[1] : null;
}

function isColhedoraTipo(codTipo: number | null) {
  return codTipo === TIPO_COLHEDORA;
}

function isTratorColheitaTipo(codTipo: number | null) {
  return codTipo != null && TIPOS_TRATOR_COLHEITA.has(codTipo);
}

function pickTagFromCount(tagCount: Map<string, number>) {
  const tagPorEquip = new Map<number, string>();
  for (const [key, qtd] of tagCount) {
    const [codStr, tag] = key.split("::");
    const cod = Number(codStr);
    const prev = tagPorEquip.get(cod);
    const prevQtd = prev ? tagCount.get(`${cod}::${prev}`) ?? 0 : 0;
    if (!prev || qtd > prevQtd) tagPorEquip.set(cod, tag);
  }
  return tagPorEquip;
}

/** Normaliza TAG / número da máquina para comparação (ex.: "01" ≡ "1"). */
function normalizeTagKey(value: string | number | null | undefined): string | null {
  if (value == null) return null;
  const raw = String(value).trim().toUpperCase();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return String(Number(raw));
  return raw;
}

type EquipamentoTagVigencia = {
  tagNorm: string;
  tag: string;
  codEquipamento: number;
  dataInicial: string;
  dataFinal: string | null;
};

/**
 * Histórico de tag → equipamento (automotivo.equipamento_tag).
 * A mesma TAG pode apontar para equipamentos diferentes conforme DATA_INICIAL/DATA_FINAL.
 */
async function loadEquipamentoTags(): Promise<EquipamentoTagVigencia[]> {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT tag,
              cod_equipamento,
              data_inicial,
              data_final
         FROM automotivo.equipamento_tag
        WHERE cod_grupoempresa = :codGrupo
          AND tag IS NOT NULL`,
      { codGrupo: codGrupoEmpresa() },
    );
    const out: EquipamentoTagVigencia[] = [];
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const tag = oracleText(row, "tag", "TAG");
      const tagNorm = normalizeTagKey(tag);
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      const iniRaw = oracleDate(row, "data_inicial", "DATA_INICIAL");
      const fimRaw = oracleDate(row, "data_final", "DATA_FINAL");
      const dataInicial = iniRaw ? diaUtcFromIso(iniRaw) ?? String(iniRaw).slice(0, 10) : null;
      if (!tagNorm || cod == null || !dataInicial) continue;
      out.push({
        tagNorm,
        tag,
        codEquipamento: cod,
        dataInicial,
        dataFinal: fimRaw ? diaUtcFromIso(fimRaw) ?? String(fimRaw).slice(0, 10) : null,
      });
    }
    return out;
  });
}

type ConjuntoAutomotivoVigencia = { codTrator: number; codImplemento: number };

async function loadConjuntosAutomotivos(dataInicio: string, dataFim: string): Promise<ConjuntoAutomotivoVigencia[]> {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT DISTINCT r.cod_equipamento AS cod_trator,
                       r.cod_equipamento_impl AS cod_implemento
         FROM automotivo.rendimento r
        WHERE r.cod_equipamento_impl IS NOT NULL
          AND TRUNC(r.data_inicio) <= TRUNC(TO_DATE(:dataFim, 'YYYY-MM-DD'))
          AND TRUNC(NVL(r.data_fim, DATE '2999-12-31')) >= TRUNC(TO_DATE(:dataInicio, 'YYYY-MM-DD'))
          AND EXISTS (
                SELECT 1 FROM automotivo.historico_tipoequipamento ht
                 WHERE ht.cod_equipamento = r.cod_equipamento
                   AND ht.cod_tipoequipamento = 93
                   AND TRUNC(ht.data_inicio) <= TRUNC(TO_DATE(:dataFim, 'YYYY-MM-DD'))
                   AND TRUNC(NVL(ht.data_fim, DATE '2999-12-31')) >= TRUNC(TO_DATE(:dataInicio, 'YYYY-MM-DD'))
              )
          AND EXISTS (
                SELECT 1 FROM automotivo.historico_tipoequipamento hi
                 WHERE hi.cod_equipamento = r.cod_equipamento_impl
                   AND hi.cod_tipoequipamento = 90
                   AND TRUNC(hi.data_inicio) <= TRUNC(TO_DATE(:dataFim, 'YYYY-MM-DD'))
                   AND TRUNC(NVL(hi.data_fim, DATE '2999-12-31')) >= TRUNC(TO_DATE(:dataInicio, 'YYYY-MM-DD'))
              )`,
      { dataInicio, dataFim },
    );
    return ((result.rows ?? []) as Record<string, unknown>[])
      .map((row) => ({
        codTrator: oracleNumber(row, "cod_trator", "COD_TRATOR"),
        codImplemento: oracleNumber(row, "cod_implemento", "COD_IMPLEMENTO"),
      }))
      .filter((row): row is ConjuntoAutomotivoVigencia => row.codTrator != null && row.codImplemento != null);
  });
}

/** Resolve cod_equipamento pela TAG vigente na data de colheita. */
function resolveCodPorEquipamentoTag(
  tags: EquipamentoTagVigencia[],
  maquina: number | string | null | undefined,
  dataColheita: string | null | undefined,
): number | null {
  const key = normalizeTagKey(maquina);
  const dia = diaUtcFromIso(dataColheita ?? null);
  if (!key || !dia) return null;
  let best: EquipamentoTagVigencia | null = null;
  for (const row of tags) {
    if (row.tagNorm !== key) continue;
    if (dia < row.dataInicial) continue;
    if (row.dataFinal != null && dia > row.dataFinal) continue;
    if (!best || row.dataInicial > best.dataInicial) best = row;
  }
  return best?.codEquipamento ?? null;
}

function extractCaminhaoNumeroFromDesc(desc: string | null | undefined): string | null {
  if (!desc) return null;
  const match = String(desc).match(/(\d{5,6})\s*$/);
  return match ? match[1] : null;
}

/** Mapa número do caminhão (ORDS) → cod_equipamento (descrição ERP, ex.: "... 131861"). */
async function loadCaminhaoCodPorNumero(): Promise<Map<string, number>> {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT e.cod_equipamento, e.descricao
         FROM automotivo.equipamento e
        WHERE e.descricao IS NOT NULL`,
    );
    const map = new Map<string, number>();
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      const desc = oracleText(row, "descricao", "DESCRICAO");
      const num = extractCaminhaoNumeroFromDesc(desc);
      if (cod != null && num) map.set(num, cod);
    }
    return map;
  });
}

function resolveCodEquipamentoCaminhao(
  caminhao: number | string | null | undefined,
  data: string | null | undefined,
  tags: EquipamentoTagVigencia[],
  porNumero: Map<string, number>,
  ordsCod: number | null | undefined,
): number | null {
  if (ordsCod != null && Number.isFinite(ordsCod)) return ordsCod;
  const porTag = resolveCodPorEquipamentoTag(tags, caminhao, data);
  if (porTag != null) return porTag;
  if (caminhao == null) return null;
  return porNumero.get(String(caminhao).trim()) ?? null;
}

function pctDisponibilidade(total: number, parado: number) {
  if (!total) return null;
  return money(((total - parado) / total) * 100);
}

function iterDias(dataInicio: string, dataFim: string) {
  const out: string[] = [];
  const ini = new Date(`${dataInicio}T12:00:00`);
  const fim = new Date(`${dataFim}T12:00:00`);
  if (!Number.isFinite(ini.getTime()) || !Number.isFinite(fim.getTime())) return out;
  for (let cur = ini; cur <= fim; cur = new Date(cur.getTime() + 86400000)) {
    out.push(cur.toISOString().slice(0, 10));
  }
  return out;
}

function diasNoPeriodo(dataInicio: string, dataFim: string) {
  const ini = new Date(`${dataInicio}T12:00:00`);
  const fim = new Date(`${dataFim}T12:00:00`);
  if (!Number.isFinite(ini.getTime()) || !Number.isFinite(fim.getTime())) return 1;
  return Math.max(1, Math.round((fim.getTime() - ini.getTime()) / 86400000) + 1);
}

type EquipOracle = {
  codEquipamento: number;
  descricao: string | null;
  codTipoEquipamento: number | null;
  tipoDescricao: string | null;
  codFrente: number | null;
  frenteDescricao: string | null;
};

async function loadTiposEquipamentoPeriodo(dataInicio: string | null, dataFim: string | null) {
  const tipos = new Map<number, Set<number>>();
  const vigencias = new Map<number, Array<{ tipo: number; inicio: string; fim: string }>>();
  if (!dataInicio || !dataFim) return { tipos, vigencias };
  await withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT DISTINCT ht.cod_equipamento,
              ht.cod_tipoequipamento,
              TO_CHAR(ht.data_inicio, 'YYYY-MM-DD') AS inicio,
              TO_CHAR(ht.data_fim, 'YYYY-MM-DD') AS fim
         FROM automotivo.historico_tipoequipamento ht
         JOIN automotivo.equipamento e
           ON e.cod_equipamento = ht.cod_equipamento
        WHERE e.cod_grupoempresa = :codGrupo
          AND TRUNC(ht.data_inicio) <= TO_DATE(:dataFim, 'YYYY-MM-DD')
          AND TRUNC(NVL(ht.data_fim, TO_DATE(:dataFim, 'YYYY-MM-DD'))) >= TO_DATE(:dataInicio, 'YYYY-MM-DD')`,
      { codGrupo: codGrupoEmpresa(), dataInicio, dataFim },
    );
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      const tipo = oracleNumber(row, "cod_tipoequipamento", "COD_TIPOEQUIPAMENTO");
      if (cod == null || tipo == null) continue;
      const set = tipos.get(cod) ?? new Set<number>();
      set.add(tipo);
      tipos.set(cod, set);
      const lista = vigencias.get(cod) ?? [];
      lista.push({ tipo, inicio: oracleText(row, "inicio"), fim: oracleText(row, "fim") });
      vigencias.set(cod, lista);
    }
  });
  return { tipos, vigencias };
}

async function loadEquipamentosOracle(refDate: Date) {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT e.cod_equipamento,
              e.descricao,
              ht.cod_tipoequipamento,
              te.descricaotipoequipamento,
              ef.cod_frente,
              f.descricao AS frente_descricao
         FROM automotivo.equipamento e
         LEFT JOIN automotivo.historico_tipoequipamento ht
           ON ht.cod_equipamento = e.cod_equipamento
          AND ht.data_fim IS NULL
         LEFT JOIN automotivo.tipoequipamento te
           ON te.cod_tipoequipamento = ht.cod_tipoequipamento
         LEFT JOIN agricola.equipamento_frente ef
           ON ef.cod_equipamento = e.cod_equipamento
          AND TRUNC(:refDate) BETWEEN TRUNC(ef.data_inicio) AND TRUNC(NVL(ef.data_termino, SYSDATE))
         LEFT JOIN agricola.frente f
           ON f.cod_frente = ef.cod_frente
        WHERE e.cod_grupoempresa = :codGrupo
        ORDER BY e.cod_equipamento`,
      { refDate, codGrupo: codGrupoEmpresa() },
    );
    const map = new Map<number, EquipOracle>();
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      if (cod == null) continue;
      if (!map.has(cod)) {
        map.set(cod, {
          codEquipamento: cod,
          descricao: oracleText(row, "descricao", "DESCRICAO"),
          codTipoEquipamento: oracleNumber(row, "cod_tipoequipamento", "COD_TIPOEQUIPAMENTO"),
          tipoDescricao: oracleText(row, "descricaotipoequipamento", "DESCRICAOTIPEQUIPAMENTO"),
          codFrente: oracleNumber(row, "cod_frente", "COD_FRENTE"),
          frenteDescricao: oracleText(row, "frente_descricao", "FRENTE_DESCRICAO"),
        });
      }
    }
    return map;
  });
}

/** OS aberta (dtencerramento IS NULL) com tipo vigente no historico. */
async function loadParadosAbertos() {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT DISTINCT os.cod_equipamento
         FROM automotivo.ordemservico os
        WHERE os.cod_equipamento IS NOT NULL
          AND os.dtencerramento IS NULL
          AND EXISTS (
            SELECT 1
              FROM automotivo.historico_tipoequipamento b
             WHERE b.data_fim IS NULL
               AND b.cod_equipamento = os.cod_equipamento
          )
          AND (
            os.cod_planoprevencao IS NULL
            OR NOT EXISTS (
              SELECT 1
                FROM automotivo.historico_tipoequipamento b
               WHERE b.data_fim IS NULL
                 AND b.cod_equipamento = os.cod_equipamento
                 AND b.cod_tipoequipamento = ${TIPO_COLHEDORA}
            )
          )`,
    );
    const set = new Set<number>();
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      if (cod != null) set.add(cod);
    }
    return set;
  });
}

/** Frota KPI: tipo vigente + disponibilidade preenchida + parada por OS aberta. */
async function loadKpiFrotaDisponibilidade() {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT e.cod_equipamento,
              e.descricao,
              ht.cod_tipoequipamento,
              CASE WHEN ${SQL_OS_PARADO_VIGENTE} THEN 1 ELSE 0 END AS parado
         FROM automotivo.equipamento e
         JOIN automotivo.historico_tipoequipamento ht
           ON ht.cod_equipamento = e.cod_equipamento
          AND ht.data_fim IS NULL
        WHERE e.cod_grupoempresa = :codGrupo
          AND e.disponibilidade IS NOT NULL
          AND ht.cod_tipoequipamento IN (81, 90, 93, 30, 8)
        ORDER BY e.cod_equipamento`,
      { codGrupo: codGrupoEmpresa() },
    );
    const rows: Array<{ cod: number; descricao: string | null; tipo: number; parado: boolean }> = [];
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      const tipo = oracleNumber(row, "cod_tipoequipamento", "COD_TIPOEQUIPAMENTO");
      const parado = Number(oracleNumber(row, "parado", "PARADO") ?? 0) === 1;
      if (cod == null || tipo == null) continue;
      if (!TIPOS_KPI_FROTA.has(tipo)) continue;
      if (!kpiIdPorTipo(tipo)) continue;
      rows.push({
        cod,
        descricao: oracleText(row, "descricao", "DESCRICAO"),
        tipo,
        parado,
      });
    }
    return rows;
  });
}

async function loadEquipamentosTiposColheita(refDate: Date) {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT e.cod_equipamento,
              e.descricao,
              ht.cod_tipoequipamento,
              te.descricaotipoequipamento,
              ef.cod_frente,
              f.descricao AS frente_descricao
         FROM automotivo.equipamento e
         JOIN automotivo.historico_tipoequipamento ht
           ON ht.cod_equipamento = e.cod_equipamento
          AND ht.data_fim IS NULL
         LEFT JOIN automotivo.tipoequipamento te
           ON te.cod_tipoequipamento = ht.cod_tipoequipamento
         LEFT JOIN agricola.equipamento_frente ef
           ON ef.cod_equipamento = e.cod_equipamento
          AND TRUNC(:refDate) BETWEEN TRUNC(ef.data_inicio) AND TRUNC(NVL(ef.data_termino, SYSDATE))
         LEFT JOIN agricola.frente f
           ON f.cod_frente = ef.cod_frente
        WHERE e.cod_grupoempresa = :codGrupo
          AND e.disponibilidade IS NOT NULL
          AND ht.cod_tipoequipamento IN (81, 90, 93)
        ORDER BY e.cod_equipamento`,
      { refDate, codGrupo: codGrupoEmpresa() },
    );
    const map = new Map<number, EquipOracle>();
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      if (cod == null) continue;
      if (!map.has(cod)) {
        map.set(cod, {
          codEquipamento: cod,
          descricao: oracleText(row, "descricao", "DESCRICAO"),
          codTipoEquipamento: oracleNumber(row, "cod_tipoequipamento", "COD_TIPOEQUIPAMENTO"),
          tipoDescricao: oracleText(row, "descricaotipoequipamento", "DESCRICAOTIPEQUIPAMENTO"),
          codFrente: oracleNumber(row, "cod_frente", "COD_FRENTE"),
          frenteDescricao: oracleText(row, "frente_descricao", "FRENTE_DESCRICAO"),
        });
      }
    }
    return map;
  });
}

async function loadDisponibilidadeDiaria(dataInicio: string, dataFim: string) {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `WITH dias AS (
         SELECT TRUNC(TO_DATE(:dataInicio, 'YYYY-MM-DD')) + LEVEL - 1 AS dia
           FROM dual
        CONNECT BY TRUNC(TO_DATE(:dataInicio, 'YYYY-MM-DD')) + LEVEL - 1
               <= TRUNC(TO_DATE(:dataFim, 'YYYY-MM-DD'))
       ),
       equip_dia AS (
         SELECT d.dia,
                e.cod_equipamento,
                ht.cod_tipoequipamento
           FROM dias d
           JOIN automotivo.equipamento e
             ON e.cod_grupoempresa = :codGrupo
            AND e.disponibilidade IS NOT NULL
           JOIN automotivo.historico_tipoequipamento ht
             ON ht.cod_equipamento = e.cod_equipamento
            AND TRUNC(d.dia) BETWEEN TRUNC(ht.data_inicio) AND TRUNC(NVL(ht.data_fim, SYSDATE))
          WHERE ht.cod_tipoequipamento IN (81, 90, 93)
       ),
       marcado AS (
         SELECT ed.dia,
                ed.cod_equipamento,
                ed.cod_tipoequipamento,
                CASE
                  WHEN EXISTS (
                    SELECT 1
                      FROM automotivo.ordemservico os
                     WHERE os.cod_equipamento = ed.cod_equipamento
                       AND TRUNC(os.dtabertura) <= TRUNC(ed.dia)
                       AND (os.dtencerramento IS NULL OR TRUNC(os.dtencerramento) > TRUNC(ed.dia))
                       AND (ed.cod_tipoequipamento <> ${TIPO_COLHEDORA} OR os.cod_planoprevencao IS NULL)
                       AND EXISTS (
                         SELECT 1
                           FROM automotivo.historico_tipoequipamento b
                          WHERE b.cod_equipamento = os.cod_equipamento
                            AND TRUNC(ed.dia) BETWEEN TRUNC(b.data_inicio) AND TRUNC(NVL(b.data_fim, SYSDATE))
                            AND b.cod_tipoequipamento = ed.cod_tipoequipamento
                       )
                  ) THEN 1
                  ELSE 0
                END AS parado
           FROM equip_dia ed
       )
       SELECT TO_CHAR(dia, 'YYYY-MM-DD') AS dia_str,
              cod_tipoequipamento,
              COUNT(*) AS total,
              SUM(parado) AS parados
         FROM marcado
        GROUP BY dia, cod_tipoequipamento
        ORDER BY dia, cod_tipoequipamento`,
      { dataInicio, dataFim, codGrupo: codGrupoEmpresa() },
    );

    type Acc = { total: number; parado: number };
    const byDay = new Map<string, { colhedora: Acc; transbordo: Acc }>();
    for (const dia of iterDias(dataInicio, dataFim)) {
      byDay.set(dia, { colhedora: { total: 0, parado: 0 }, transbordo: { total: 0, parado: 0 } });
    }
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const dia = oracleText(row, "dia_str", "DIA_STR");
      const codTipo = oracleNumber(row, "cod_tipoequipamento", "COD_TIPOEQUIPAMENTO");
      const total = oracleNumber(row, "total", "TOTAL") ?? 0;
      const parados = oracleNumber(row, "parados", "PARADOS") ?? 0;
      if (!dia) continue;
      const acc = byDay.get(dia) ?? { colhedora: { total: 0, parado: 0 }, transbordo: { total: 0, parado: 0 } };
      if (codTipo === TIPO_COLHEDORA) {
        acc.colhedora.total += total;
        acc.colhedora.parado += parados;
      } else if (codTipo != null && TIPOS_TRANSBORDO.has(codTipo)) {
        acc.transbordo.total += total;
        acc.transbordo.parado += parados;
      }
      byDay.set(dia, acc);
    }

    return [...byDay.entries()].map(([data, acc]) => ({
      data,
      colhedora: {
        total: acc.colhedora.total,
        parado: acc.colhedora.parado,
        rodando: acc.colhedora.total - acc.colhedora.parado,
        disponibilidade: pctDisponibilidade(acc.colhedora.total, acc.colhedora.parado),
      },
      transbordo: {
        total: acc.transbordo.total,
        parado: acc.transbordo.parado,
        rodando: acc.transbordo.total - acc.transbordo.parado,
        disponibilidade: pctDisponibilidade(acc.transbordo.total, acc.transbordo.parado),
      },
      toneladaColhida: 0,
    }));
  });
}

function tonColhedoraPorDia(
  linhas: Array<{ dataColheita: string | null; peso: number | null; codEquipamento: number | null }>,
  equipOracle: Map<number, EquipOracle>,
) {
  const map = new Map<string, number>();
  for (const row of linhas) {
    if (row.codEquipamento == null) continue;
    const codTipo = equipOracle.get(row.codEquipamento)?.codTipoEquipamento ?? null;
    if (!isColhedoraTipo(codTipo)) continue;
    const dia = diaUtcFromIso(row.dataColheita);
    if (!dia) continue;
    map.set(dia, (map.get(dia) ?? 0) + (row.peso ?? 0));
  }
  return map;
}

type AbastecimentoDia = { litros: number; kmhs: number; valor: number; litrosPosto: number; kmhsPosto: number };

async function loadHorimetrosCtt(dataInicio: string, dataFim: string) {
  return withOracle(async (conn) => {
    const result = await conn.execute(`
      SELECT a.cod_equipamento, TO_CHAR(a.dtabastecimento, 'YYYY-MM-DD') dia, a.hora, a.km_hs leitura, 'automotivo' origem, 0 trator
        FROM automotivo.abastecimento a
       WHERE TRUNC(a.dtabastecimento) BETWEEN TO_DATE(:dataInicio, 'YYYY-MM-DD') AND TO_DATE(:dataFim, 'YYYY-MM-DD')
      UNION ALL
      SELECT p.cod_equipamento, TO_CHAR(p.data, 'YYYY-MM-DD') dia, p.hora_ini hora, p.km_ho leitura, 'posto' origem,
             CASE WHEN EXISTS (SELECT 1 FROM automotivo.historico_tipoequipamento ht
              WHERE ht.cod_equipamento = p.cod_equipamento AND ht.cod_tipoequipamento = 93
                AND TRUNC(ht.data_inicio) <= TRUNC(p.data)
                AND (ht.data_fim IS NULL OR TRUNC(ht.data_fim) >= TRUNC(p.data))) THEN 1 ELSE 0 END trator
        FROM posto.abastecimento p
       WHERE TRUNC(p.data) BETWEEN TO_DATE(:dataInicio, 'YYYY-MM-DD') AND TO_DATE(:dataFim, 'YYYY-MM-DD')
    `, { dataInicio, dataFim });
    const todas = new Map<number, LeituraHorimetro[]>(), postoTrator = new Map<number, LeituraHorimetro[]>();
    for (const raw of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO");
      const valor = oracleNumber(raw, "leitura", "LEITURA");
      if (cod == null || valor == null || valor <= 0) continue;
      const origem = oracleText(raw, "origem", "ORIGEM") === "posto" ? "posto" : "automotivo";
      const linha: LeituraHorimetro = { codEquipamento: cod, dia: oracleText(raw, "dia", "DIA"), hora: oracleText(raw, "hora", "HORA") || "", leitura: valor, origem };
      todas.set(cod, [...(todas.get(cod) ?? []), linha]);
      if (origem === "posto" && oracleNumber(raw, "trator", "TRATOR") === 1) postoTrator.set(cod, [...(postoTrator.get(cod) ?? []), linha]);
    }
    const calcular = (map: Map<number, LeituraHorimetro[]>) => new Map([...map].map(([cod, rows]) => [cod, calcularHorasHorimetro(rows)]));
    return { todas: calcular(todas), postoTrator: calcular(postoTrator) };
  });
}

async function loadAbastecimento(dataInicio: string, dataFim: string, somenteTipo93 = false,
  diario?: Map<string, AbastecimentoDia>) {
  const vigenciaTipo93 = (equipamento: string, data: string) => somenteTipo93 ? `
    AND EXISTS (
      SELECT 1 FROM automotivo.historico_tipoequipamento ht
       WHERE ht.cod_equipamento = ${equipamento}
         AND ht.cod_tipoequipamento = 93
         AND TRUNC(ht.data_inicio) <= TRUNC(${data})
         AND (ht.data_fim IS NULL OR TRUNC(ht.data_fim) >= TRUNC(${data}))
    )` : "";
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `WITH custos_mensais AS (
           SELECT cod_grupoempresa, cod_material, ano * 100 + mes AS competencia,
                  AVG(custo_medio) AS custo_medio
             FROM material.customedio
            WHERE custo_medio > 0
            GROUP BY cod_grupoempresa, cod_material, ano, mes
         ), custos_vigentes AS (
           SELECT custos_mensais.*,
                  LEAD(competencia, 1, 999999) OVER (
                    PARTITION BY cod_grupoempresa, cod_material ORDER BY competencia
                  ) AS proxima_competencia
             FROM custos_mensais
         )
       SELECT cod_equipamento, dia,
              SUM(NVL(qtdelitros, 0)) AS litros,
              SUM(NVL(kmhs_rodados, 0)) AS kmhs,
              SUM(NVL(valor, 0)) AS valor,
              SUM(CASE WHEN origem = 'posto' THEN NVL(qtdelitros, 0) ELSE 0 END) AS litros_posto,
              SUM(CASE WHEN origem = 'posto' THEN NVL(kmhs_rodados, 0) ELSE 0 END) AS kmhs_posto
         FROM (
           SELECT 'automotivo' AS origem,
                  TO_CHAR(a.dtabastecimento, 'YYYY-MM-DD') AS dia,
                  a.cod_equipamento,
                  a.qtdelitros,
                  a.kmhs_rodados,
                  a.qtdelitros * cm.custo_medio AS valor
             FROM automotivo.abastecimento a
             LEFT JOIN custos_vigentes cm
               ON cm.cod_grupoempresa = a.cod_grupoempresa
              AND cm.cod_material = a.cod_material
              AND EXTRACT(YEAR FROM a.dtabastecimento) * 100 + EXTRACT(MONTH FROM a.dtabastecimento) >= cm.competencia
              AND EXTRACT(YEAR FROM a.dtabastecimento) * 100 + EXTRACT(MONTH FROM a.dtabastecimento) < cm.proxima_competencia
            WHERE TRUNC(a.dtabastecimento) >= TO_DATE(:dataInicio, 'YYYY-MM-DD')
              AND TRUNC(a.dtabastecimento) <= TO_DATE(:dataFim, 'YYYY-MM-DD')
              ${vigenciaTipo93("a.cod_equipamento", "a.dtabastecimento")}
           UNION ALL
           SELECT 'posto' AS origem,
                  TO_CHAR(p.data, 'YYYY-MM-DD') AS dia,
                  p.cod_equipamento,
                  p.qtde_litros AS qtdelitros,
                  p.kmhs_rodados,
                  p.qtde_litros * cm.custo_medio AS valor
             FROM posto.abastecimento p
             LEFT JOIN custos_vigentes cm
               ON cm.cod_grupoempresa = p.cod_grupoempresa
              AND cm.cod_material = p.cod_material
              AND EXTRACT(YEAR FROM p.data) * 100 + EXTRACT(MONTH FROM p.data) >= cm.competencia
              AND EXTRACT(YEAR FROM p.data) * 100 + EXTRACT(MONTH FROM p.data) < cm.proxima_competencia
            WHERE TRUNC(p.data) >= TO_DATE(:dataInicio, 'YYYY-MM-DD')
              AND TRUNC(p.data) <= TO_DATE(:dataFim, 'YYYY-MM-DD')
              ${vigenciaTipo93("p.cod_equipamento", "p.data")}
         )
        GROUP BY cod_equipamento, dia`,
      { dataInicio, dataFim },
    );
    const map = new Map<number, AbastecimentoDia>();
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      if (cod == null) continue;
      const values: AbastecimentoDia = {
        litros: (oracleNumber(row, "litros", "LITROS") ?? 0),
        kmhs: (oracleNumber(row, "kmhs", "KMHS") ?? 0),
        valor: (oracleNumber(row, "valor", "VALOR") ?? 0),
        litrosPosto: (oracleNumber(row, "litros_posto", "LITROS_POSTO") ?? 0),
        kmhsPosto: (oracleNumber(row, "kmhs_posto", "KMHS_POSTO") ?? 0),
      };
      const dia = oracleText(row, "dia", "DIA");
      if (dia) diario?.set(`${dia}::${cod}`, values);
      const previous = map.get(cod);
      map.set(cod, {
        litros: (previous?.litros ?? 0) + values.litros,
        kmhs: (previous?.kmhs ?? 0) + values.kmhs,
        valor: (previous?.valor ?? 0) + values.valor,
        litrosPosto: (previous?.litrosPosto ?? 0) + values.litrosPosto,
        kmhsPosto: (previous?.kmhsPosto ?? 0) + values.kmhsPosto,
      });
    }
    for (const values of map.values()) {
      for (const key of Object.keys(values) as Array<keyof AbastecimentoDia>) values[key] = money(values[key]);
    }
    return map;
  });
}

async function loadLitrosOleoHidraulico(dataInicio: string, dataFim: string) {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT h.cod_equipamento,
              SUM(NVL(h.qtde_lubrificante, 0)) AS litros
         FROM automotivo.histlubrificacao h
        WHERE h.dt_lubrificacao IS NOT NULL
          AND h.cod_material IN (:codMaterialPrincipal, :codMaterialAdicional)
          AND TRUNC(h.dt_lubrificacao) BETWEEN TO_DATE(:dataInicio, 'YYYY-MM-DD') AND TO_DATE(:dataFim, 'YYYY-MM-DD')
        GROUP BY h.cod_equipamento`,
      { dataInicio, dataFim, codMaterialPrincipal: COD_MATERIAIS_OLEO_HIDRAULICO[0], codMaterialAdicional: COD_MATERIAIS_OLEO_HIDRAULICO[1] },
    );
    const map = new Map<number, number>();
    for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
      const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
      if (cod == null) continue;
      map.set(cod, money(oracleNumber(row, "litros", "LITROS") ?? 0));
    }
    return map;
  });
}

export type LinhaProducaoEquip = {
  equipTag: string;
  codEquipamento: number;
  toneladaColhida: number;
  litrosCombustivel: number;
  hrsMotor: number;
  hrsElevador: number | null;
  kmRodados: number | null;
  ltTon: number | null;
  ltHr: number | null;
  tonHrMotor: number | null;
  tonHrElevador: number | null;
  tonDia: number | null;
  kmLt: number | null;
  tonViagem: number | null;
  mediaDiaria: number | null;
  custoCombustivel: number;
  rsTon: number | null;
  litrosPosto: number;
  kmhsPosto: number;
  /** Horas do horímetro no abastecimento (kmhs_rodados). Base do L/h da colhedora. */
  kmhsAbastecimento: number;
  parado: boolean;
  viagens: number | null;
  horasPotenciais: number;
  horasOficina: number;
  horasPotenciaisConjunto?: number;
  horasOficinaConjunto?: number;
  disponibilidadeConjuntoPct?: number | null;
  disponibilidadePct: number | null;
  /** Dias do período cobertos por O.S. de manutenção com duração superior a 22 horas. */
  diasManutencao: number;
  producaoPorTurno: Array<{
    turno: "A" | "B" | "C";
    horasElevador: number;
    horasMotor: number;
    percentualHoras: number;
    toneladaColhida: number;
  }>;
  frenteKey?: string;
  frenteLabel?: string;
  litrosOleoHidraulico?: number;
};

type HorimetroDiff = { motor: number; elevador: number };

export function calcularHorasRodadasPorEquipamento(
  rows: HorasMaquinaRow[],
  filtros: { dataInicio?: string | null; dataFim?: string | null } = {},
) {
  const porEquip = new Map<number, HorasMaquinaRow[]>();
  for (const row of rows) {
    if (row.codEquipamento == null) continue;
    const leituras = porEquip.get(row.codEquipamento) ?? [];
    leituras.push(row);
    porEquip.set(row.codEquipamento, leituras);
  }

  const result = new Map<number, HorimetroDiff>();
  for (const [cod, leituras] of porEquip) {
    let motor = 0;
    let elevador = 0;
    const rodadas = anexarHorasRodadas(leituras);
    for (const row of rodadas) {
      const dia = diaUtcFromIso(row.data);
      if (filtros.dataInicio && (!dia || dia < filtros.dataInicio)) continue;
      if (filtros.dataFim && (!dia || dia > filtros.dataFim)) continue;
      motor += row.horasMotorRodadas ?? 0;
      elevador += row.horasElevadorRodadas ?? 0;
    }
    result.set(cod, {
      motor: money(motor),
      elevador: money(elevador),
    });
  }
  return result;
}

function buildLinha(
  cod: number,
  tag: string,
  parado: boolean,
  ton: number,
  abast: { litros: number; kmhs: number; valor?: number; litrosPosto?: number; kmhsPosto?: number } | undefined,
  horas: { motor: number; elevador: number } | undefined,
  viagens: number | null,
  dias: number,
  tableKind: "colhedora" | "trator" | "caminhao",
  disp?: DispHorasEquip | null,
): LinhaProducaoEquip {
  const litros = abast?.litros ?? 0;
  const hrsMotor = horas?.motor ?? 0;
  const hrsElevador = horas?.elevador ?? 0;
  const km = abast?.kmhs ?? 0;
  const valor = abast?.valor ?? 0;
  const litrosPosto = abast?.litrosPosto ?? 0;
  const kmhsPosto = abast?.kmhsPosto ?? 0;
  const kmhsAbastecimento = abast?.kmhs ?? 0;
  const ltHr =
    tableKind === "colhedora"
      ? kmhsAbastecimento > 0
        ? money(litros / kmhsAbastecimento)
        : null
      : kmhsPosto > 0
        ? money(litrosPosto / kmhsPosto)
        : null;
  const base: LinhaProducaoEquip = {
    equipTag: tag,
    codEquipamento: cod,
    toneladaColhida: money(ton),
    litrosCombustivel: money(litros),
    hrsMotor: money(hrsMotor),
    hrsElevador: tableKind === "colhedora" ? money(hrsElevador) : null,
    kmRodados: tableKind === "caminhao" ? money(km) : null,
    ltTon: ton > 0 ? money(litros / ton) : null,
    ltHr,
    tonHrMotor: hrsMotor > 0 ? money(ton / hrsMotor) : null,
    tonHrElevador: tableKind === "colhedora" && hrsElevador > 0 ? money(ton / hrsElevador) : null,
    tonDia: dias > 0 ? money(ton / dias) : null,
    kmLt: litros > 0 && tableKind === "caminhao" ? money(km / litros) : null,
    tonViagem: viagens && viagens > 0 && tableKind === "caminhao" ? money(ton / viagens) : null,
    mediaDiaria: dias > 0 && tableKind === "caminhao" ? money(ton / dias) : null,
    custoCombustivel: money(valor),
    rsTon: ton > 0 ? money(valor / ton) : null,
    litrosPosto: money(litrosPosto),
    kmhsPosto: money(kmhsPosto),
    kmhsAbastecimento: money(kmhsAbastecimento),
    parado,
    viagens,
    horasPotenciais: disp?.horasPotenciais ?? 0,
    horasOficina: disp?.horasOficina ?? 0,
    disponibilidadePct: disp?.disponibilidadePct ?? null,
    diasManutencao: 0,
    producaoPorTurno: [],
  };
  return base;
}

function sumLinhas(
  linhas: LinhaProducaoEquip[],
  tableKind: "colhedora" | "trator" | "caminhao",
  dias: number,
): LinhaProducaoEquip {
  const ton = linhas.reduce((a, r) => a + r.toneladaColhida, 0);
  const litros = linhas.reduce((a, r) => a + r.litrosCombustivel, 0);
  const hrsMotor = linhas.reduce((a, r) => a + r.hrsMotor, 0);
  const hrsElevador = linhas.reduce((a, r) => a + (r.hrsElevador ?? 0), 0);
  const km = linhas.reduce((a, r) => a + (r.kmRodados ?? 0), 0);
  const valor = linhas.reduce((a, r) => a + r.custoCombustivel, 0);
  const litrosPosto = linhas.reduce((a, r) => a + r.litrosPosto, 0);
  const kmhsPosto = linhas.reduce((a, r) => a + r.kmhsPosto, 0);
  const kmhsAbastecimento = linhas.reduce((a, r) => a + (r.kmhsAbastecimento ?? 0), 0);
  const viagens = linhas.reduce((a, r) => a + (r.viagens ?? 0), 0);
  const diasManutencao = linhas.reduce((a, r) => a + r.diasManutencao, 0);
  const disp = {
    horasPotenciais: linhas.reduce((a, r) => a + (r.horasPotenciais ?? 0), 0),
    horasOficina: linhas.reduce((a, r) => a + (r.horasOficina ?? 0), 0),
    disponibilidadePct: null as number | null,
  };
  const horasDisp = Math.max(disp.horasPotenciais - disp.horasOficina, 0);
  disp.disponibilidadePct =
    disp.horasPotenciais <= 0 ? (linhas.length ? 0 : null) : money((horasDisp / disp.horasPotenciais) * 100);
  const maquinasComElevador =
    tableKind === "colhedora" ? linhas.filter((row) => (row.hrsElevador ?? 0) > 0).length : 0;
  const diasTotal = tableKind === "colhedora" && maquinasComElevador > 0 ? dias * maquinasComElevador : dias;
  return {
    ...buildLinha(
      0,
      "Total",
      false,
      ton,
      { litros, kmhs: tableKind === "caminhao" ? km : kmhsAbastecimento, valor, litrosPosto, kmhsPosto },
      { motor: hrsMotor, elevador: hrsElevador },
      viagens || null,
      diasTotal,
      tableKind,
      disp,
    ),
    diasManutencao,
  };
}

function buildKpiCards(
  kpiFrota: Array<{ cod: number; descricao: string | null; tipo: number; parado: boolean }>,
) {
  const kpiAcc = new Map<string, { total: number; parado: number; rodando: number }>();
  const kpiEquipList = new Map<
    string,
    Array<{ codEquipamento: number; descricao: string | null; parado: boolean }>
  >();
  for (const k of KPI_CATEGORIAS) {
    kpiAcc.set(k.id, { total: 0, parado: 0, rodando: 0 });
    kpiEquipList.set(k.id, []);
  }
  for (const item of kpiFrota) {
    const kpiId = kpiIdPorTipo(item.tipo);
    if (!kpiId) continue;
    const acc = kpiAcc.get(kpiId)!;
    acc.total += 1;
    if (item.parado) acc.parado += 1;
    else acc.rodando += 1;
    kpiEquipList.get(kpiId)!.push({
      codEquipamento: item.cod,
      descricao: item.descricao,
      parado: item.parado,
    });
  }
  return KPI_CATEGORIAS.map((k) => {
    const acc = kpiAcc.get(k.id)!;
    const equipamentos = (kpiEquipList.get(k.id) ?? []).sort((a, b) =>
      String(a.descricao ?? a.codEquipamento).localeCompare(String(b.descricao ?? b.codEquipamento), "pt-BR"),
    );
    return {
      id: k.id,
      label: k.label,
      icon: k.icon,
      tipos: [...k.tipos],
      classificacoes: [...k.classificacoes],
      total: acc.total,
      parado: acc.parado,
      rodando: acc.rodando,
      disponibilidade: acc.total ? money((acc.rodando / acc.total) * 100) : null,
      equipamentos,
    };
  });
}

type FrenteCtx = {
  cod: number;
  categoria: CategoriaEquip;
  parado: boolean;
  frenteKey: string;
  frenteLabel: string;
};

function buildFrentes(ctxFrenteList: FrenteCtx[]) {
  type FrenteAcc = {
    codFrente: string;
    label: string;
    colhedora: { parado: number; rodando: number };
    transbordo: { parado: number; rodando: number };
  };
  const frentesMap = new Map<string, FrenteAcc>();
  for (const e of ctxFrenteList) {
    if (e.categoria !== "colhedora" && e.categoria !== "transbordo") continue;
    const acc =
      frentesMap.get(e.frenteKey) ??
      ({
        codFrente: e.frenteKey,
        label: e.frenteLabel,
        colhedora: { parado: 0, rodando: 0 },
        transbordo: { parado: 0, rodando: 0 },
      } satisfies FrenteAcc);
    const bucket = e.categoria === "colhedora" ? acc.colhedora : acc.transbordo;
    if (e.parado) bucket.parado += 1;
    else bucket.rodando += 1;
    frentesMap.set(e.frenteKey, acc);
  }

  return [...frentesMap.values()]
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"))
    .map((f) => {
      const totalColh = f.colhedora.parado + f.colhedora.rodando;
      const totalTrans = f.transbordo.parado + f.transbordo.rodando;
      const dispColh = totalColh ? money((f.colhedora.rodando / totalColh) * 100) : null;
      const dispTrans = totalTrans ? money((f.transbordo.rodando / totalTrans) * 100) : null;
      const totalGeral = totalColh + totalTrans;
      const dispGeral = totalGeral
        ? money(((f.colhedora.rodando + f.transbordo.rodando) / totalGeral) * 100)
        : null;
      return { ...f, dispColhedora: dispColh, dispTransbordo: dispTrans, dispGeral };
    });
}

const EMPTY_TABELAS = {
  colhedora: { linhas: [], totais: null },
  trator: { linhas: [], totais: null },
  caminhao: { linhas: [], totais: null },
};

type MotivoParadaLinha = { motivo: string; horas: number; qtd: number };
type MotivosParadaTabelas = {
  linhas: MotivoParadaLinha[];
  horasTotal: number;
  eventos?: ParadaColheitaEvento[];
};

export type ParadaColheitaEvento = {
  id: string | number | null;
  motivo: string;
  observacao?: string | null;
  inicio: string;
  fim: string;
  horas: number;
  maquina?: number | null;
  codEquipamento?: number | null;
  origem?: "api" | "local";
  localId?: number | null;
  apiId?: string | null;
  apiHref?: string | null;
  tempoPatioMedioMinutos?: number | null;
};

export type ParadasColheitaData = {
  filtros: { dataInicio: string; dataFim: string };
  resumo: { horasTotal: number; qtd: number; qtdMotivos: number };
  motivos: MotivoParadaLinha[];
  eventos: ParadaColheitaEvento[];
};

const EMPTY_MOTIVOS_PARADA: MotivosParadaTabelas = {
  linhas: [],
  horasTotal: 0,
  eventos: [],
};

function parseOrdsDateTime(value: unknown): Date | null {
  if (value == null || String(value).trim() === "") return null;
  const parsed = new Date(String(value));
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function horasSobrepostasPeriodo(inicio: Date, fim: Date, dataInicio: string, dataFim: string) {
  const pIni = new Date(`${dataInicio}T07:00:00`);
  const pFim = new Date(`${addIsoDays(dataFim, 1)}T07:00:00`);
  const start = Math.max(inicio.getTime(), pIni.getTime());
  const end = Math.min(fim.getTime(), pFim.getTime());
  if (end <= start) return 0;
  return (end - start) / 3600000;
}

function janelaDiaColheita(dia: string) {
  return {
    inicio: new Date(`${dia}T07:00:00`),
    fim: new Date(`${addIsoDays(dia, 1)}T07:00:00`),
  };
}

function horasEntreDatas(inicio: Date, fim: Date) {
  if (fim.getTime() <= inicio.getTime()) return 0;
  return (fim.getTime() - inicio.getTime()) / 3600000;
}

function isoDateLocal(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function splitEventoParadaPorDia(
  evento: ParadaColheitaEvento,
  dataInicio: string,
  dataFim: string,
): ParadaColheitaEvento[] {
  const inicio = parseOrdsDateTime(evento.inicio);
  const fim = parseOrdsDateTime(evento.fim);
  if (!inicio || !fim) return [evento];

  const pIni = new Date(`${dataInicio}T07:00:00`);
  const pFim = new Date(`${addIsoDays(dataFim, 1)}T07:00:00`);
  let cursor = new Date(Math.max(inicio.getTime(), pIni.getTime()));
  const fimCortado = new Date(Math.min(fim.getTime(), pFim.getTime()));
  if (fimCortado.getTime() <= cursor.getTime()) return [];

  const partes: ParadaColheitaEvento[] = [];
  while (cursor.getTime() < fimCortado.getTime()) {
    const dia = isoDateLocal(new Date(cursor.getTime() - 7 * 3600000));
    const fimDia = janelaDiaColheita(dia).fim;
    const parteFim = new Date(Math.min(fimDia.getTime(), fimCortado.getTime()));
    const horas = (parteFim.getTime() - cursor.getTime()) / 3600000;
    if (horas > 0) {
      partes.push({
        ...evento,
        id: partes.length === 0 ? evento.id : `${evento.id ?? evento.inicio}-${dia}`,
        inicio: cursor.toISOString(),
        fim: parteFim.toISOString(),
        horas,
      });
    }
    cursor = parteFim;
  }
  return partes;
}

async function loadMotivosParadaColheita(dataInicio: string, dataFim: string): Promise<MotivosParadaTabelas> {
  const data = await gerarParadasColheita(dataInicio, dataFim);
  return { linhas: data.motivos, horasTotal: data.resumo.horasTotal, eventos: data.eventos };
}

async function loadTempoPatioMedioPorDia(dataInicio: string, dataFim: string) {
  try {
    const tempoPatio = await listarTempoPatio({ dataInicio, dataFim });
    const patioPorDia = new Map<string, { minutos: number; qtd: number }>();
    for (const row of tempoPatio.dados) {
      const dia = diaUtcFromIso(row.data);
      if (!dia || row.tempoPatioMinutos == null || !(row.tempoPatioMinutos > 0)) continue;
      const acc = patioPorDia.get(dia) ?? { minutos: 0, qtd: 0 };
      acc.minutos += row.tempoPatioMinutos;
      acc.qtd += 1;
      patioPorDia.set(dia, acc);
    }
    return new Map([...patioPorDia].map(([dia, row]) => [dia, row.qtd ? money(row.minutos / row.qtd) : null]));
  } catch (err) {
    console.error("[paradas-colheita] tempo patio", err);
    return new Map<string, number | null>();
  }
}

type ParadaColheitaLocalInput = {
  apiId?: unknown;
  apiHref?: unknown;
  motivo?: unknown;
  observacao?: unknown;
  inicio?: unknown;
  fim?: unknown;
  maquina?: unknown;
  codEquipamento?: unknown;
};

function normalizeParadaLocalInput(input: ParadaColheitaLocalInput) {
  const apiId = String(input.apiId ?? "").trim();
  const apiHref = String(input.apiHref ?? "").trim();
  const motivo = String(input.motivo ?? "").trim();
  const observacao = String(input.observacao ?? "").trim();
  const inicio = parseOrdsDateTime(input.inicio);
  const fim = parseOrdsDateTime(input.fim);
  if (!motivo) throw new Error("Informe o motivo da parada.");
  if (!inicio || !fim) throw new Error("Informe início e fim válidos.");
  if (fim.getTime() <= inicio.getTime()) throw new Error("A data final deve ser maior que a data inicial.");
  return {
    apiId: apiId || null,
    apiHref: apiHref || null,
    motivo,
    observacao: observacao || null,
    inicio: inicio.toISOString(),
    fim: fim.toISOString(),
    maquina: toNumber(input.maquina),
    codEquipamento: toNumber(input.codEquipamento),
  };
}

function assertParadaApiHref(href: string | null) {
  if (!href) throw new Error("Link da parada na API não informado.");
  const base = paradaColheitaOrdsUrl();
  if (!href.startsWith(base)) throw new Error("Link da parada não pertence à API configurada.");
  return href;
}

function paradaPayload(row: ReturnType<typeof normalizeParadaLocalInput>) {
  return {
    datahorainicial: row.inicio,
    datahorafinal: row.fim,
    motivoparada: row.motivo,
    observacao: row.observacao,
    maquina: row.maquina,
    codequipamento: row.codEquipamento,
  };
}

function loadParadasLocais(dataInicio: string, dataFim: string): ParadaColheitaEvento[] {
  const rows = db
    .prepare(
      `SELECT id, api_id, motivo, observacao, inicio, fim, maquina, cod_equipamento
         FROM paradas_colheita_local
        WHERE fim > ?
          AND inicio < ?
          AND (api_id IS NULL OR TRIM(api_id) = '')
        ORDER BY inicio DESC, id DESC`,
    )
    .all(`${dataInicio}T00:00:00.000Z`, `${dataFim}T23:59:59.999Z`) as Array<{
    id: number;
    api_id: string | null;
    motivo: string;
    observacao: string | null;
    inicio: string;
    fim: string;
    maquina: number | null;
    cod_equipamento: number | null;
  }>;
  return rows
    .map((row) => {
      const inicio = parseOrdsDateTime(row.inicio);
      const fim = parseOrdsDateTime(row.fim);
      if (!inicio || !fim) return null;
      const horas = horasSobrepostasPeriodo(inicio, fim, dataInicio, dataFim);
      if (!(horas > 0)) return null;
      return {
        id: `local:${row.id}`,
        localId: row.id,
        apiId: row.api_id,
        origem: "local" as const,
        motivo: row.motivo,
        observacao: row.observacao,
        inicio: row.inicio,
        fim: row.fim,
        horas,
        maquina: row.maquina,
        codEquipamento: row.cod_equipamento,
      };
    })
    .filter((row): row is ParadaColheitaEvento => row != null);
}

export function salvarParadaColheitaLocal(input: ParadaColheitaLocalInput) {
  const row = normalizeParadaLocalInput(input);
  if (row.apiId) {
    db.prepare(`DELETE FROM paradas_colheita_local WHERE api_id = ?`).run(row.apiId);
  }
  const result = db
    .prepare(
      `INSERT INTO paradas_colheita_local (api_id, motivo, observacao, inicio, fim, maquina, cod_equipamento, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(row.apiId, row.motivo, row.observacao, row.inicio, row.fim, row.maquina, row.codEquipamento, new Date().toISOString());
  return {
    id: Number(result.lastInsertRowid),
    ...row,
    horas: money(horasEntreDatas(new Date(row.inicio), new Date(row.fim))),
  };
}

export function atualizarParadaColheitaLocal(id: number, input: ParadaColheitaLocalInput) {
  if (!Number.isFinite(id) || id <= 0) throw new Error("Parada local inválida.");
  const row = normalizeParadaLocalInput(input);
  const result = db
    .prepare(
      `UPDATE paradas_colheita_local
          SET api_id = ?, motivo = ?, observacao = ?, inicio = ?, fim = ?, maquina = ?, cod_equipamento = ?, updated_at = ?
        WHERE id = ?`,
    )
    .run(row.apiId, row.motivo, row.observacao, row.inicio, row.fim, row.maquina, row.codEquipamento, new Date().toISOString(), id);
  if (!result.changes) throw new Error("Parada local não encontrada.");
  return {
    id,
    ...row,
    horas: money(horasEntreDatas(new Date(row.inicio), new Date(row.fim))),
  };
}

export function deletarParadaColheitaLocal(id: number) {
  if (!Number.isFinite(id) || id <= 0) throw new Error("Parada local inválida.");
  const result = db.prepare(`DELETE FROM paradas_colheita_local WHERE id = ?`).run(id);
  if (!result.changes) throw new Error("Parada local não encontrada.");
  return { ok: true, id };
}

export async function salvarParadaColheitaApi(input: ParadaColheitaLocalInput) {
  const row = normalizeParadaLocalInput(input);
  if (row.apiHref) {
    const href = assertParadaApiHref(row.apiHref);
    await putOrdsItem(href, paradaPayload(row));
    salvarParadaColheitaOrdsLocal({
      chave: href, apiHref: href, apiId: row.apiId, motivo: row.motivo,
      observacao: row.observacao, inicio: row.inicio, fim: row.fim,
      maquina: row.maquina, codEquipamento: row.codEquipamento,
    });
    if (row.apiId) db.prepare(`DELETE FROM paradas_colheita_local WHERE api_id = ?`).run(row.apiId);
    return { ok: true, origem: "api", ...row, horas: money(horasEntreDatas(new Date(row.inicio), new Date(row.fim))) };
  }
  const created = await postOrdsItem(paradaColheitaOrdsUrl(), paradaPayload(row));
  invalidateOrdsPageCache(paradaColheitaOrdsUrl());
  const createdRow = created && typeof created === "object"
    ? mapParadaColheitaOrds(created as Record<string, unknown>) : null;
  const remoto = createdRow?.apiHref ? createdRow
    : await buscarParadaColheitaOrds(paradaColheitaOrdsUrl(), row);
  if (remoto) salvarParadaColheitaOrdsLocal(remoto);
  return {
    ok: true,
    origem: "api",
    response: created,
    ...row,
    horas: money(horasEntreDatas(new Date(row.inicio), new Date(row.fim))),
  };
}

export async function deletarParadaColheitaApi(input: { apiHref?: unknown }) {
  const href = assertParadaApiHref(String(input.apiHref ?? "").trim() || null);
  await deleteOrdsItem(href);
  deletarParadaColheitaOrdsLocal(href);
  return { ok: true };
}

export async function gerarParadasColheita(dataInicio: string, dataFim: string): Promise<ParadasColheitaData> {
  const tempoPatioMedioPorDia = await loadTempoPatioMedioPorDia(dataInicio, dataFim);
  const espelho = listarParadasColheitaOrdsLocal(dataInicio, dataFim);

  const eventosLocais = loadParadasLocais(dataInicio, dataFim);
  const apiIdsComOverride = new Set(eventosLocais.map((row) => row.apiId).filter((id): id is string => Boolean(id)));
  const eventosApi = espelho
    .map((row) => ({
      id: row.apiId, apiId: row.apiId, apiHref: row.apiHref,
      motivo: row.motivo, observacao: row.observacao,
      inicio: row.inicio, fim: row.fim,
      horas: horasSobrepostasPeriodo(new Date(row.inicio), new Date(row.fim), dataInicio, dataFim),
      maquina: row.maquina, codEquipamento: row.codEquipamento,
      origem: "api" as const, localId: null,
    }))
    .filter((row) => row.horas > 0)
    .filter((row) => !row.apiId || !apiIdsComOverride.has(row.apiId));
  const eventos = [...eventosApi, ...eventosLocais]
    .flatMap((row) => splitEventoParadaPorDia(row, dataInicio, dataFim))
    .map((row) => {
      const dia = diaUtcFromIso(row.inicio);
      return {
        ...row,
        tempoPatioMedioMinutos: dia ? (tempoPatioMedioPorDia.get(dia) ?? null) : null,
      };
    })
    .sort((a, b) => b.inicio.localeCompare(a.inicio));
  const buckets = new Map<string, { label: string; horas: number; qtd: number }>();
  for (const row of eventos) {
    const key = normalizeText(row.motivo).replace(/\s+/g, " ").trim() || "SEM MOTIVO";
    const acc = buckets.get(key) ?? { label: row.motivo, horas: 0, qtd: 0 };
    acc.horas += row.horas;
    acc.qtd += 1;
    if (row.motivo.length > acc.label.length) acc.label = row.motivo;
    buckets.set(key, acc);
  }

  const motivos = [...buckets.values()]
    .map((row) => ({ motivo: row.label, horas: money(row.horas), qtd: row.qtd }))
    .sort((a, b) => b.horas - a.horas || a.motivo.localeCompare(b.motivo, "pt-BR"));

  return {
    filtros: { dataInicio, dataFim },
    resumo: {
      horasTotal: money(motivos.reduce((acc, row) => acc + row.horas, 0)),
      qtd: eventos.length,
      qtdMotivos: motivos.length,
    },
    motivos,
    eventos: eventos.map((row) => ({ ...row, horas: money(row.horas) })),
  };
}

/** Snapshot da frota (Oracle) — não depende do período de datas. */
type EntradaMaquinaImpurezaCtx = {
  maquina: number | null;
  peso: number | null;
  impMineral: number | null;
  dataColheita: string | null;
  codEquipamento: number | null;
};

async function resolveEntradaMaquinaImpureza(
  dataInicio: string,
  dataFim: string,
  preload?: EntradaMaquinaImpurezaCtx[],
): Promise<EntradaMaquinaImpurezaCtx[]> {
  if (preload !== undefined) return preload;
  const [equipamentoTags, entradaMaquina] = await runLimited(
    [() => loadEquipamentoTags(), () => listarEntradaCanaMaquinaList({ dataInicio, dataFim })],
    2,
  );
  return entradaMaquina.dados.map((row) => {
    const codPorTag = resolveCodPorEquipamentoTag(equipamentoTags, row.maquina, row.dataColheita);
    return {
      maquina: row.maquina,
      peso: row.peso,
      impMineral: row.impMineral,
      dataColheita: row.dataColheita,
      codEquipamento: codPorTag ?? row.codEquipamento,
    };
  });
}

async function enrichQualidadeComEntradaMaquina(
  dataInicio: string,
  dataFim: string,
  qualidadeBase: ColheitaQualidadeData | null,
  entradaPreload?: EntradaMaquinaImpurezaCtx[],
  filtros: { codTipoEquipamento?: number; codEquipamentos?: number[] | null } = {},
): Promise<ColheitaQualidadeData | null> {
  const entradaMaquinaResolvida = await resolveEntradaMaquinaImpureza(dataInicio, dataFim, entradaPreload);
  const equipamentosTipo = await withOracle(async (connection) => {
    const result = await connection.execute(
      `SELECT DISTINCT cod_equipamento FROM automotivo.historico_tipoequipamento
        WHERE data_fim IS NULL AND cod_tipoequipamento = :codTipo`,
      { codTipo: filtros.codTipoEquipamento ?? TIPO_COLHEDORA },
    );
    return new Set(((result.rows ?? []) as Record<string, unknown>[])
      .map((row) => oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO")));
  });
  const selecionados = filtros.codEquipamentos?.length ? new Set(filtros.codEquipamentos) : null;
  const permitidos = new Set<number>([...equipamentosTipo].filter((cod): cod is number =>
    cod != null && (!selecionados || selecionados.has(cod)),
  ));

  const labelPorEquipQualidade = new Map<number, string>(
    (qualidadeBase?.equipamentosOpcoes ?? qualidadeBase?.porEquipamento ?? [])
      .filter((row) => row.codEquipamento != null)
      .map((row) => [row.codEquipamento as number, row.label]),
  );

  return enrichQualidadeImpureza(
    qualidadeBase,
    entradaMaquinaResolvida.map((row) => ({
      codEquipamento: row.codEquipamento,
      maquina: row.maquina,
      impMineral: row.impMineral,
      peso: row.peso,
    })),
    labelPorEquipQualidade,
    permitidos,
  );
}

export async function gerarQualidadeColheitaIndicadores(filtros: {
  codTipoEquipamento?: number;
  dataInicio?: string | null;
  dataFim?: string | null;
  codEquipamentos?: number[] | null;
}) {
  const dataInicio = filtros.dataInicio?.trim() || null;
  const dataFim = filtros.dataFim?.trim() || null;
  if (!dataInicio || !dataFim) {
    return loadQualidadeColheita({ dataInicio, dataFim });
  }

  const qualidadeBase = await loadQualidadeColheita({
    dataInicio,
    dataFim,
    codTipoEquipamento: filtros.codTipoEquipamento ?? TIPO_COLHEDORA,
    codEquipamentos: filtros.codEquipamentos,
  });
  return enrichQualidadeComEntradaMaquina(dataInicio, dataFim, qualidadeBase, undefined, filtros);
}

export async function gerarIndicadoresColheitaProducaoFrota(filtros: { refDate?: string | null } = {}) {
  const refDate = filtros.refDate?.trim()
    ? new Date(`${filtros.refDate}T12:00:00`)
    : new Date();

  const [equipColheita, kpiFrota, parados] = await runLimited(
    [
      () => loadEquipamentosTiposColheita(refDate),
      () => loadKpiFrotaDisponibilidade(),
      () => loadParadosAbertos(),
    ],
    2,
  );

  const ctxFrenteList: FrenteCtx[] = [...equipColheita.values()].map((oracle) => ({
    cod: oracle.codEquipamento,
    categoria: classificarEquipamento(oracle.tipoDescricao, oracle.codTipoEquipamento),
    parado: parados.has(oracle.codEquipamento),
    frenteKey: oracle.codFrente != null ? String(oracle.codFrente) : "sem-frente",
    frenteLabel:
      oracle.frenteDescricao?.trim() || (oracle.codFrente != null ? `Frente ${oracle.codFrente}` : "Sem frente"),
  }));

  const kpiCards = buildKpiCards(kpiFrota);
  const frentes = buildFrentes(ctxFrenteList);
  const resumoCategorias = ["colhedora", "transbordo", "trator", "caminhao"] as const;
  const categorias = resumoCategorias.map((cat) => {
    const items = ctxFrenteList.filter((e) => e.categoria === cat);
    const parado = items.filter((e) => e.parado).length;
    const rodando = items.length - parado;
    const total = items.length;
    return {
      categoria: cat,
      label:
        cat === "colhedora"
          ? "COLHEDORA"
          : cat === "transbordo"
            ? "TRANSBORDO"
            : cat === "trator"
              ? "TRATORES"
              : "CAMINHÃO",
      total,
      parado,
      rodando,
      disponibilidade: total ? money((rodando / total) * 100) : null,
    };
  });

  return {
    filtros: { dataInicio: null, dataFim: null, refDate: refDate.toISOString().slice(0, 10), dias: 0, diasColheitaColhedora: 0 },
    resumo: { categorias, kpiCards, truncadoEntrada: false, truncadoHoras: false },
    frentes,
    disponibilidadeDiaria: [],
    desempenhoDiario: [],
    horasOperacaoDiaria: [],
    horasOperacaoPorEquipamento: [],
    horasOperacaoDiariaTrator: [],
    horasOperacaoPorEquipamentoTrator: [],
    tabelas: EMPTY_TABELAS,
    qualidade: null,
    motivosParada: EMPTY_MOTIVOS_PARADA,
  };
}

export async function gerarProducaoConsumoTalhoes(dataInicio: string, dataFim: string) {
  const periodo = normalizePeriodoColheita(dataInicio, dataFim);
  const [entrada, entradaCaminhao, tags, caminhaoCodPorNumero] = await Promise.all([
    listarEntradaCanaMaquinaList({ dataFim: periodo.dataFim }),
    listarEntradaCanaCaminhao({ dataFim: periodo.dataFim }),
    loadEquipamentoTags(),
    loadCaminhaoCodPorNumero(),
  ]);
  const rowsMaquina = entrada.dados.flatMap(row => {
    const codEquipamento = resolveCodPorEquipamentoTag(tags, row.maquina, row.dataColheita) ?? row.codEquipamento;
    return codEquipamento == null ? [] : [{
      data: diaUtcFromIso(row.dataColheita), codEquipamento,
      fazenda: row.fazenda?.trim() ?? "", talhao: row.talhao, toneladas: row.peso ?? 0,
    }];
  });
  const rowsCaminhao = entradaCaminhao.dados.flatMap(row => {
    const codEquipamento = resolveCodEquipamentoCaminhao(
      row.caminhao,
      row.data,
      tags,
      caminhaoCodPorNumero,
      row.codEquipamento,
    );
    return codEquipamento == null ? [] : [{
      data: diaUtcFromIso(row.data), codEquipamento,
      fazenda: row.fazenda?.trim() ?? "", talhao: row.talhao, toneladas: row.pesoLiquido ?? 0,
    }];
  });
  return {
    filtros: periodo,
    dados: selecionarProducaoMapa([...rowsMaquina, ...rowsCaminhao], periodo.dataInicio, periodo.dataFim),
  };
}

export async function gerarIndicadoresColheitaProducao(filtros: {
  dataInicio?: string | null;
  dataFim?: string | null;
  refDate?: string | null;
  codTipoEquipamento?: number | null;
  codEquipamentos?: number[] | null;
  modo?: "completo" | "producao-total" | "entrada" | "horas" | "ctt" | null;
} = {}) {
  const rawInicio = filtros.dataInicio?.trim() || null;
  const rawFim = filtros.dataFim?.trim() || null;
  const periodo =
    rawInicio && rawFim ? normalizePeriodoColheita(rawInicio, rawFim) : { dataInicio: rawInicio, dataFim: rawFim };
  const dataInicio = periodo.dataInicio;
  const dataFim = periodo.dataFim;
  const codTipoEquipamento = filtros.codTipoEquipamento ?? TIPO_COLHEDORA;
  const refDate = filtros.refDate?.trim()
    ? new Date(`${filtros.refDate}T12:00:00`)
    : dataFim
      ? new Date(`${dataFim}T12:00:00`)
      : new Date();
  const dias = dataInicio && dataFim ? diasNoPeriodo(dataInicio, dataFim) : 1;
  const modoLeve = filtros.modo === "producao-total";
  const vistaEntrada = filtros.modo === "entrada";
  const vistaHoras = filtros.modo === "horas";
  const vistaCtt = filtros.modo === "ctt";
  const dataInicioHoras = dataInicio && vistaCtt ? addIsoDays(dataInicio, -1) : dataInicio;
  const emptyParadas: ParadasColheitaData = {
    filtros: { dataInicio: dataInicio ?? "", dataFim: dataFim ?? "" },
    resumo: { horasTotal: 0, qtd: 0, qtdMotivos: 0 },
    motivos: [],
    eventos: [],
  };
  const [entradaMaquina, entradaCaminhao, horas, paradasColheita, tempoPatio] = await runLimited(
    [
      () =>
        dataInicio && dataFim
          ? listarEntradaCanaMaquinaList({ dataInicio, dataFim })
          : Promise.resolve({ dados: [], resumo: { truncado: false } }),
      () =>
        dataInicio && dataFim && !vistaHoras
          ? listarEntradaCanaCaminhao({ dataInicio, dataFim })
          : Promise.resolve({ dados: [], resumo: { truncado: false } }),
      () => listarHorasMaquina({ dataInicio: dataInicioHoras, dataFim }),
      () =>
        dataInicio && dataFim && !vistaEntrada && !vistaCtt
          ? gerarParadasColheita(dataInicio, dataFim).catch((err) => {
              console.error("[colheita-producao] motivos de parada", err);
              return emptyParadas;
            })
          : Promise.resolve(emptyParadas),
      () =>
        dataInicio && dataFim && !vistaHoras && !vistaCtt
          ? listarTempoPatio({ dataInicio, dataFim }).catch((err) => {
              console.error("[colheita-producao] tempo patio", err);
              return { dados: [] };
            })
          : Promise.resolve({ dados: [] }),
    ],
    2,
  );

  const [equipOracle, equipColheita, kpiFrota, parados, { tipos: tiposPeriodo, vigencias: vigenciasTipo }] = await runLimited(
    [
      () => loadEquipamentosOracle(refDate),
      () => (modoLeve ? Promise.resolve(new Map()) : loadEquipamentosTiposColheita(refDate)),
      () => (modoLeve ? Promise.resolve([]) : loadKpiFrotaDisponibilidade()),
      () => loadParadosAbertos(),
      () => loadTiposEquipamentoPeriodo(dataInicio, dataFim),
    ],
    2,
  );

  const motivosParada = {
    linhas: paradasColheita.motivos,
    horasTotal: paradasColheita.resumo.horasTotal,
    eventos: paradasColheita.eventos,
  };
  const abastecimentoDiario = new Map<string, AbastecimentoDia>();
  const abastecimentoDiarioTrator = new Map<string, AbastecimentoDia>();
  const [abastecimento, abastecimentoTrator, equipamentoTags, caminhaoCodPorNumero, disponibilidadeDiaria, qualidadeBase, dispHoras, conjuntosAutomotivos] =
    await runLimited(
      [
        () =>
          dataInicio && dataFim && !modoLeve && !vistaHoras
            ? loadAbastecimento(dataInicio, dataFim, false, abastecimentoDiario)
            : Promise.resolve(new Map()),
        () =>
          dataInicio && dataFim && !modoLeve && !vistaHoras
            ? loadAbastecimento(dataInicio, dataFim, true, abastecimentoDiarioTrator)
            : Promise.resolve(new Map()),
        () => loadEquipamentoTags(),
        () => (vistaHoras ? Promise.resolve(new Map()) : loadCaminhaoCodPorNumero()),
        () =>
          dataInicio && dataFim && !modoLeve && !vistaEntrada && !vistaHoras && !vistaCtt
            ? loadDisponibilidadeDiaria(dataInicio, dataFim)
            : Promise.resolve([]),
        () =>
          dataInicio && dataFim && !modoLeve && !vistaEntrada && !vistaHoras
            ? loadQualidadeColheita({
                dataInicio,
                dataFim,
                codTipoEquipamento,
              })
            : Promise.resolve(null),
        () =>
          dataInicio && dataFim && !vistaEntrada
            ? gerarDisponibilidadeHorasCompleta(dataInicio, dataFim)
            : Promise.resolve({
                porEquip: new Map<number, DispHorasEquip>(),
                porEquipNasVigencias: () => new Map<number, DispHorasEquip>(),
                dailyFor: () => new Map<string, { horasPotenciais: number; horasOficina: number }>(),
                dailyOficinaPorEquip: () => new Map<string, number>(),
                manutencaoJanelasProgramadas: () => new Map<string, number>(),
              }),
        () => vistaCtt && dataInicio && dataFim ? loadConjuntosAutomotivos(dataInicio, dataFim) : Promise.resolve([]),
      ],
      2,
    );
  const dispPorEquip = dispHoras.porEquip;
  const horimetrosCtt = vistaCtt && dataInicio && dataFim ? await loadHorimetrosCtt(dataInicio, dataFim) : null;
  const vigenciasTagPorEquip = new Map<number, PeriodoVigenciaEquip[]>();
  for (const tag of equipamentoTags) {
    const periodos = vigenciasTagPorEquip.get(tag.codEquipamento) ?? [];
    periodos.push({ inicio: tag.dataInicial, fim: tag.dataFinal });
    vigenciasTagPorEquip.set(tag.codEquipamento, periodos);
  }
  const dispCttPorEquip = vistaCtt && dataInicio && dataFim
    ? dispHoras.porEquipNasVigencias([...vigenciasTagPorEquip.keys()], vigenciasTagPorEquip)
    : dispPorEquip;
  const dispCttBasePorEquip = new Map(dispPorEquip);
  if (vistaCtt) {
    for (const cod of vigenciasTagPorEquip.keys()) dispCttBasePorEquip.delete(cod);
    for (const [cod, disp] of dispCttPorEquip) dispCttBasePorEquip.set(cod, disp);
  }

  /** Entrada máquina ORDS com cod_equipamento resolvido por equipamento_tag na data da colheita. */
  const entradaMaquinaResolvida = entradaMaquina.dados.map((row) => {
    const codPorTag = resolveCodPorEquipamentoTag(equipamentoTags, row.maquina, row.dataColheita);
    return {
      maquina: row.maquina,
      fazenda: row.fazenda,
      talhao: row.talhao,
      peso: row.peso,
      impMineral: row.impMineral,
      dataColheita: row.dataColheita,
      codPorTag,
      codEquipamento: codPorTag ?? row.codEquipamento,
    };
  });

  const qualidade =
    !modoLeve && dataInicio && dataFim
      ? await enrichQualidadeComEntradaMaquina(dataInicio, dataFim, qualidadeBase, entradaMaquinaResolvida, { codTipoEquipamento })
      : null;

  const tonMaquinaPorEquip = new Map<number, number>();
  const equipMaquinaAssociados = new Set<number>();
  const tagMaquinaCount = new Map<string, number>();

  for (const row of entradaMaquinaResolvida) {
    if (row.codEquipamento == null) continue;
    const cod = row.codEquipamento;
    equipMaquinaAssociados.add(cod);
    tonMaquinaPorEquip.set(cod, money((tonMaquinaPorEquip.get(cod) ?? 0) + (row.peso ?? 0)));
    const tag = row.maquina != null ? `${row.maquina}-${cod}` : String(cod);
    const tagKey = `${cod}::${tag}`;
    tagMaquinaCount.set(tagKey, (tagMaquinaCount.get(tagKey) ?? 0) + 1);
  }

  const tonCaminhaoPorEquip = new Map<number, number>();
  const equipCaminhaoAssociados = new Set<number>();
  const tagCaminhaoCount = new Map<string, number>();
  const viagensPorEquip = new Map<number, number>();

  const entradaCaminhaoResolvida = entradaCaminhao.dados.map((row) => ({
    ...row,
    codEquipamento: resolveCodEquipamentoCaminhao(
      row.caminhao,
      row.data,
      equipamentoTags,
      caminhaoCodPorNumero,
      row.codEquipamento,
    ),
  }));

  for (const row of entradaCaminhaoResolvida) {
    if (row.codEquipamento == null) continue;
    const cod = row.codEquipamento;
    equipCaminhaoAssociados.add(cod);
    tonCaminhaoPorEquip.set(cod, money((tonCaminhaoPorEquip.get(cod) ?? 0) + (row.pesoLiquido ?? 0)));
    viagensPorEquip.set(cod, (viagensPorEquip.get(cod) ?? 0) + 1);
    const tag = row.caminhao != null ? `${row.caminhao}-${cod}` : String(cod);
    const tagKey = `${cod}::${tag}`;
    tagCaminhaoCount.set(tagKey, (tagCaminhaoCount.get(tagKey) ?? 0) + 1);
  }

  const tagMaquinaPorEquip = pickTagFromCount(tagMaquinaCount);
  const tagCaminhaoPorEquip = pickTagFromCount(tagCaminhaoCount);

  const horasPorEquip = calcularHorasRodadasPorEquipamento(horas.dados, { dataInicio, dataFim });
  const horasTurnoPorEquipamento = new Map<
    number,
    Record<"A" | "B" | "C", { elevador: number; motor: number }>
  >();
  for (const row of anexarHorasRodadas(horas.dados)) {
    const dia = diaUtcFromIso(row.data);
    const turno = letraTurno(row.turno);
    const horasElevador = row.horasElevadorRodadas;
    if (
      row.codEquipamento == null ||
      !dia ||
      (dataInicio && dia < dataInicio) ||
      (dataFim && dia > dataFim) ||
      !turno ||
      horasElevador == null ||
      !(horasElevador > 0) ||
      horasElevador > 36
    ) {
      continue;
    }
    const acumulado = horasTurnoPorEquipamento.get(row.codEquipamento) ?? {
      A: { elevador: 0, motor: 0 },
      B: { elevador: 0, motor: 0 },
      C: { elevador: 0, motor: 0 },
    };
    acumulado[turno].elevador += horasElevador;
    const horasMotor = row.horasMotorRodadas;
    if (horasMotor != null && horasMotor > 0 && horasMotor <= 36) acumulado[turno].motor += horasMotor;
    horasTurnoPorEquipamento.set(row.codEquipamento, acumulado);
  }

  const equipAtivos = new Set<number>([
    ...equipMaquinaAssociados,
    ...equipCaminhaoAssociados,
    ...horasPorEquip.keys(),
    ...abastecimento.keys(),
  ]);

  type EquipCtx = {
    cod: number;
    /** cod_equipamento ERP principal para metadados (frente, tipo). */
    codMetricas: number | null;
    /** Todos os cod_equipamento do período (tag reatribuída via equipamento_tag). */
    codMetricasList?: number[];
    categoria: CategoriaEquip;
    parado: boolean;
    frenteKey: string;
    frenteLabel: string;
    tag: string;
    ton: number;
  };

  const buildCtxFromAssociados = (
    associados: Set<number>,
    tonMap: Map<number, number>,
    tagMap: Map<number, string>,
    tipoFilter: (codTipo: number | null) => boolean,
  ): EquipCtx[] => {
    const out: EquipCtx[] = [];
    for (const cod of associados) {
      const oracle = equipOracle.get(cod);
      const codTipo = oracle?.codTipoEquipamento ?? null;
      if (!tipoFilter(codTipo)) continue;
      out.push({
        cod,
        codMetricas: cod,
        categoria: classificarEquipamento(oracle?.tipoDescricao ?? null, codTipo),
        parado: parados.has(cod),
        frenteKey: oracle?.codFrente != null ? String(oracle.codFrente) : "sem-frente",
        frenteLabel:
          oracle?.frenteDescricao?.trim() || (oracle?.codFrente != null ? `Frente ${oracle.codFrente}` : "Sem frente"),
        tag: String(cod),
        ton: tonMap.get(cod) ?? 0,
      });
    }
    return out.sort((a, b) => a.tag.localeCompare(b.tag, "pt-BR", { numeric: true }));
  };

  const codsComTipoNoPeriodo = (cods: Iterable<number>, codTipo: number) => {
    for (const cod of cods) {
      if (tiposPeriodo.get(cod)?.has(codTipo)) return true;
    }
    return false;
  };

  /** Tratores: só equipamentos com TAG vigente em equipamento_tag. */
  const buildCtxTratorFromEntradaMaquina = (): EquipCtx[] => {
    type MaquinaAgg = { ton: number; cods: Set<number> };
    const porMaquina = new Map<number, MaquinaAgg>();

    for (const row of entradaMaquinaResolvida) {
      if (row.maquina == null || row.codPorTag == null) continue;
      const ton = row.peso ?? 0;
      const prev = porMaquina.get(row.maquina) ?? { ton: 0, cods: new Set<number>() };
      prev.ton = money(prev.ton + ton);
      prev.cods.add(row.codPorTag);
      porMaquina.set(row.maquina, prev);
    }

    const isTratorGrupo = (cods: Set<number>) => {
      if (!cods.size) return false;
      if (!codsComTipoNoPeriodo(cods, 93)) return false;
      for (const cod of cods) {
        const oracle = equipOracle.get(cod);
        const codTipo = oracle?.codTipoEquipamento ?? null;
        if (isColhedoraTipo(codTipo)) continue;
        if (classificarEquipamento(oracle?.tipoDescricao ?? null, codTipo) === "caminhao") continue;
        return true;
      }
      return false;
    };

    const primaryCodTrator = (cods: Set<number>): number | null => {
      for (const cod of cods) {
        if (tiposPeriodo.get(cod)?.has(93)) return cod;
      }
      for (const cod of cods) {
        const oracle = equipOracle.get(cod);
        const codTipo = oracle?.codTipoEquipamento ?? null;
        if (isColhedoraTipo(codTipo)) continue;
        if (classificarEquipamento(oracle?.tipoDescricao ?? null, codTipo) === "caminhao") continue;
        return cod;
      }
      return null;
    };

    const out: EquipCtx[] = [];

    const pushTratorAgg = (associado: number, ton: number, cods: Set<number>) => {
      if (!isTratorGrupo(cods)) return;
      const codList = [...cods];
      const primaryCod = primaryCodTrator(cods);
      const oracle = primaryCod != null ? equipOracle.get(primaryCod) : null;
      const codTipo = oracle?.codTipoEquipamento ?? null;
      const codEquipamento = primaryCod ?? associado;
      out.push({
        cod: codEquipamento,
        codMetricas: primaryCod,
        codMetricasList: codList.length ? codList : undefined,
        categoria: primaryCod != null ? classificarEquipamento(oracle?.tipoDescricao ?? null, codTipo) : "trator",
        parado: codList.some((c) => parados.has(c)),
        frenteKey: oracle?.codFrente != null ? String(oracle.codFrente) : "sem-frente",
        frenteLabel:
          oracle?.frenteDescricao?.trim() || (oracle?.codFrente != null ? `Frente ${oracle.codFrente}` : "Sem frente"),
        tag: String(codEquipamento),
        ton,
      });
    };

    for (const [maquina, agg] of porMaquina) {
      pushTratorAgg(maquina, agg.ton, agg.cods);
    }

    return out.sort((a, b) => a.tag.localeCompare(b.tag, "pt-BR", { numeric: true }));
  };

  const ctxColhedoraList = buildCtxFromAssociados(
    equipMaquinaAssociados,
    tonMaquinaPorEquip,
    tagMaquinaPorEquip,
    (_codTipo) => true,
  ).filter((e) =>
    codsComTipoNoPeriodo([e.cod, ...(e.codMetricasList ?? []), ...(e.codMetricas != null ? [e.codMetricas] : [])], TIPO_COLHEDORA),
  );
  const colhedoraPorCodMetricas = new Map<number, { codEquipamento: number; equipTag: string }>();
  for (const colhedora of ctxColhedoraList) {
    colhedoraPorCodMetricas.set(colhedora.cod, { codEquipamento: colhedora.cod, equipTag: colhedora.tag });
    for (const cod of colhedora.codMetricasList ?? []) {
      colhedoraPorCodMetricas.set(cod, { codEquipamento: colhedora.cod, equipTag: colhedora.tag });
    }
    if (colhedora.codMetricas != null) {
      colhedoraPorCodMetricas.set(colhedora.codMetricas, { codEquipamento: colhedora.cod, equipTag: colhedora.tag });
    }
  }
  const toneladasColhedoraPorDiaEquip = new Map<
    string,
    { data: string; codEquipamento: number; equipTag: string; toneladaColhida: number }
  >();

  const toneladasColheitaDiaria = new Map<string, number>();
  const toneladasColhedoraDiaria = new Map<string, number>();
  const primeiroDiaProducaoPorEquipamento = new Map<number, string>();
  let primeiroDiaColheitaColhedora: string | null = null;
  for (const row of entradaMaquinaResolvida) {
    const dia = diaUtcFromIso(row.dataColheita);
    if (!dia) continue;
    if (dataInicio && dia < dataInicio) continue;
    if (dataFim && dia > dataFim) continue;
    const peso = row.peso ?? 0;
    if (peso > 0 && row.codEquipamento != null) {
      const primeiroDia = primeiroDiaProducaoPorEquipamento.get(row.codEquipamento);
      if (!primeiroDia || dia < primeiroDia) primeiroDiaProducaoPorEquipamento.set(row.codEquipamento, dia);
    }
    toneladasColheitaDiaria.set(dia, (toneladasColheitaDiaria.get(dia) ?? 0) + peso);
    const isColhedoraNoPeriodo = row.codEquipamento != null && tiposPeriodo.get(row.codEquipamento)?.has(TIPO_COLHEDORA);
    if (isColhedoraNoPeriodo) {
      toneladasColhedoraDiaria.set(dia, (toneladasColhedoraDiaria.get(dia) ?? 0) + peso);
      const colhedora = row.codEquipamento != null ? colhedoraPorCodMetricas.get(row.codEquipamento) : null;
      if (colhedora) {
        const key = `${dia}::${colhedora.codEquipamento}`;
        const atual =
          toneladasColhedoraPorDiaEquip.get(key) ??
          {
            data: dia,
            codEquipamento: colhedora.codEquipamento,
            equipTag: colhedora.equipTag,
            toneladaColhida: 0,
          };
        atual.toneladaColhida = money(atual.toneladaColhida + peso);
        toneladasColhedoraPorDiaEquip.set(key, atual);
      }
    }
    if (peso > 0 && isColhedoraNoPeriodo && (!primeiroDiaColheitaColhedora || dia < primeiroDiaColheitaColhedora)) {
      primeiroDiaColheitaColhedora = dia;
    }
  }
  const producaoDiariaPorEquipamento = [...toneladasColhedoraPorDiaEquip.values()].sort((a, b) =>
    a.data === b.data
      ? a.equipTag.localeCompare(b.equipTag, "pt-BR", { numeric: true })
      : a.data.localeCompare(b.data),
  );
  const diasColheitaColhedora =
    primeiroDiaColheitaColhedora && dataFim ? diasNoPeriodo(primeiroDiaColheitaColhedora, dataFim) : dias;
  const ctxTratorList = buildCtxTratorFromEntradaMaquina();
  const caminhoesComTagNoPeriodo = new Set(
    equipamentoTags
      .filter((item) =>
        (!dataFim || item.dataInicial <= dataFim)
        && (!dataInicio || item.dataFinal == null || item.dataFinal >= dataInicio),
      )
      .map((item) => item.codEquipamento),
  );
  const ctxCaminhaoList = buildCtxFromAssociados(
    equipCaminhaoAssociados,
    tonCaminhaoPorEquip,
    tagCaminhaoPorEquip,
    () => true,
  ).filter((item) => caminhoesComTagNoPeriodo.has(item.cod));

  if (vistaCtt && dataInicio && dataFim) {
    const listas = { colhedora: ctxColhedoraList, trator: ctxTratorList, caminhao: ctxCaminhaoList };
    for (const { cod, categoria } of equipamentosCttComTag(equipamentoTags, vigenciasTipo, dataInicio, dataFim)) {
      const lista = listas[categoria];
      if (lista.some((item) => item.cod === cod || item.codMetricas === cod || item.codMetricasList?.includes(cod))) continue;
      const oracle = equipOracle.get(cod);
      if (!oracle) continue;
      lista.push({
        cod, codMetricas: cod, categoria, parado: parados.has(cod),
        frenteKey: oracle.codFrente != null ? String(oracle.codFrente) : "sem-frente",
        frenteLabel: oracle.frenteDescricao?.trim() || (oracle.codFrente != null ? `Frente ${oracle.codFrente}` : "Sem frente"),
        tag: String(cod), ton: 0,
      });
    }
  }

  // Série usada para comparar os períodos de produção sem repetir consultas da safra.
  const producaoDiariaPorCategoria = new Map<string, { data: string; categoria: "colhedora" | "trator" | "caminhao"; codEquipamento: number; equipTag: string; toneladas: number }>();
  if (vistaEntrada) {
    const colhedoras = new Map(ctxColhedoraList.map((item) => [item.cod, item]));
    const tratores = new Map<number, EquipCtx>();
    for (const item of ctxTratorList) for (const cod of item.codMetricasList ?? [item.cod]) tratores.set(cod, item);
    const caminhoes = new Map(ctxCaminhaoList.map((item) => [item.cod, item]));
    const adicionar = (data: string | null, categoria: "colhedora" | "trator" | "caminhao", item: EquipCtx | undefined, valor: number) => {
      if (!data || !item || !Number.isFinite(valor)) return;
      const key = `${categoria}::${item.cod}::${data}`;
      const anterior = producaoDiariaPorCategoria.get(key);
      producaoDiariaPorCategoria.set(key, { data, categoria, codEquipamento: item.cod, equipTag: item.tag, toneladas: money((anterior?.toneladas ?? 0) + valor) });
    };
    for (const row of entradaMaquinaResolvida) {
      const data = diaUtcFromIso(row.dataColheita), cod = row.codEquipamento;
      if (cod == null) continue;
      adicionar(data, "colhedora", colhedoras.get(cod), row.peso ?? 0);
      if (row.codPorTag != null) adicionar(data, "trator", tratores.get(row.codPorTag), row.peso ?? 0);
    }
    for (const row of entradaCaminhaoResolvida) {
      if (row.codEquipamento != null) adicionar(diaUtcFromIso(row.data), "caminhao", caminhoes.get(row.codEquipamento), row.pesoLiquido ?? 0);
    }
  }

  const ctxList: EquipCtx[] = [];
  for (const cod of equipAtivos) {
    const oracle = equipOracle.get(cod);
    const categoria = classificarEquipamento(oracle?.tipoDescricao ?? null, oracle?.codTipoEquipamento ?? null);
    const ton = (tonMaquinaPorEquip.get(cod) ?? 0) + (tonCaminhaoPorEquip.get(cod) ?? 0);
    if (ton <= 0 && !horasPorEquip.has(cod) && !abastecimento.has(cod)) continue;
    ctxList.push({
      cod,
      codMetricas: cod,
      categoria,
      parado: parados.has(cod),
      frenteKey: oracle?.codFrente != null ? String(oracle.codFrente) : "sem-frente",
      frenteLabel: oracle?.frenteDescricao?.trim() || (oracle?.codFrente != null ? `Frente ${oracle.codFrente}` : "Sem frente"),
      tag: String(cod),
      ton,
    });
  }

  const ctxFrenteList: EquipCtx[] = [...equipColheita.values()].map((oracle) => ({
    cod: oracle.codEquipamento,
    codMetricas: oracle.codEquipamento,
    categoria: classificarEquipamento(oracle.tipoDescricao, oracle.codTipoEquipamento),
    parado: parados.has(oracle.codEquipamento),
    frenteKey: oracle.codFrente != null ? String(oracle.codFrente) : "sem-frente",
    frenteLabel: oracle.frenteDescricao?.trim() || (oracle.codFrente != null ? `Frente ${oracle.codFrente}` : "Sem frente"),
    tag: tagMaquinaPorEquip.get(oracle.codEquipamento) ?? String(oracle.codEquipamento),
    ton: tonMaquinaPorEquip.get(oracle.codEquipamento) ?? 0,
  }));

  const mergeAbastecimento = (cods: number[]) => {
    let litros = 0;
    let kmhs = 0;
    let valor = 0;
    let litrosPosto = 0;
    let kmhsPosto = 0;
    for (const cod of cods) {
      const abast = abastecimentoTrator.get(cod);
      if (!abast) continue;
      litros += abast.litros;
      kmhs += abast.kmhs;
      valor += abast.valor ?? 0;
      litrosPosto += abast.litrosPosto ?? 0;
      kmhsPosto += abast.kmhsPosto ?? 0;
    }
    if (!litros && !kmhs && !valor && !litrosPosto && !kmhsPosto) return undefined;
    return { litros, kmhs, valor, litrosPosto, kmhsPosto };
  };

  const mergeHoras = (cods: number[]) => {
    let motor = 0;
    let elevador = 0;
    for (const cod of cods) {
      const horasEquip = horasPorEquip.get(cod);
      if (!horasEquip) continue;
      motor += horasEquip.motor;
      elevador += horasEquip.elevador;
    }
    if (!motor && !elevador) return undefined;
    return { motor, elevador };
  };

  const metricasCods = (e: EquipCtx) =>
    e.codMetricasList?.length ? e.codMetricasList : e.codMetricas != null ? [e.codMetricas] : [e.cod];

  const distribuirProducaoPorTurno = (cods: number[], toneladaPorHora: number | null) => {
    const horasPorTurno: Record<"A" | "B" | "C", { elevador: number; motor: number }> = {
      A: { elevador: 0, motor: 0 },
      B: { elevador: 0, motor: 0 },
      C: { elevador: 0, motor: 0 },
    };
    for (const cod of cods) {
      const horas = horasTurnoPorEquipamento.get(cod);
      if (!horas) continue;
      horasPorTurno.A.elevador += horas.A.elevador;
      horasPorTurno.A.motor += horas.A.motor;
      horasPorTurno.B.elevador += horas.B.elevador;
      horasPorTurno.B.motor += horas.B.motor;
      horasPorTurno.C.elevador += horas.C.elevador;
      horasPorTurno.C.motor += horas.C.motor;
    }
    const turnos = (["A", "B", "C"] as const).filter((turno) => horasPorTurno[turno].elevador > 0);
    const totalHoras = turnos.reduce((total, turno) => total + horasPorTurno[turno].elevador, 0);
    if (!(totalHoras > 0) || toneladaPorHora == null || !(toneladaPorHora > 0)) return [];
    return turnos.map((turno) => {
      const tonelada = money(horasPorTurno[turno].elevador * toneladaPorHora);
      return {
        turno,
        horasElevador: money(horasPorTurno[turno].elevador),
        horasMotor: money(horasPorTurno[turno].motor),
        percentualHoras: money((horasPorTurno[turno].elevador / totalHoras) * 100),
        toneladaColhida: tonelada,
      };
    });
  };

  const oleoPorEquip =
    vistaCtt && dataInicio && dataFim
      ? await loadLitrosOleoHidraulico(dataInicio, dataFim).catch((err) => {
          console.error("[colheita-producao] oleo hidraulico ctt", err);
          return null;
        })
      : null;

  // Conta os dias cobertos no período por O.S. cuja duração total seja maior
  // que 22 horas. O Set evita dobrar um dia quando houver O.S. sobrepostas.
  const diasManutencaoPorEquipamento = new Map<number, Set<string>>();
  if (dataInicio && dataFim && "intervalosManutencao" in dispHoras) {
    for (const intervalo of dispHoras.intervalosManutencao()) {
      const duracaoHoras = (intervalo.fim.getTime() - intervalo.inicio.getTime()) / 3_600_000;
      if (!Number.isFinite(duracaoHoras) || duracaoHoras <= 22) continue;
      const inicio = diaUtcFromIso(intervalo.inicio.toISOString());
      const fim = diaUtcFromIso(intervalo.fim.toISOString());
      if (!inicio || !fim) continue;
      const primeiroDia = inicio < dataInicio ? dataInicio : inicio;
      const ultimoDia = fim > dataFim ? dataFim : fim;
      if (primeiroDia > ultimoDia) continue;
      const diasEmManutencao = diasManutencaoPorEquipamento.get(intervalo.codEquipamento) ?? new Set<string>();
      for (let dia = primeiroDia; dia <= ultimoDia; dia = addIsoDays(dia, 1)) diasEmManutencao.add(dia);
      diasManutencaoPorEquipamento.set(intervalo.codEquipamento, diasEmManutencao);
    }
  }

  const montarTabelaFromCtx = (
    items: EquipCtx[],
    tableKind: "colhedora" | "trator" | "caminhao",
  ) => {
    const linhas = items.map((e) => {
      const cods = metricasCods(e);
      const codLookup = e.codMetricas ?? e.cod;
      const diasManutencao = new Set(cods.flatMap((cod) => [...(diasManutencaoPorEquipamento.get(cod) ?? [])])).size;
      const linha = buildLinha(
        e.cod,
        e.tag,
        e.parado,
        e.ton,
        tableKind === "trator" ? mergeAbastecimento(cods) : abastecimento.get(codLookup),
        tableKind === "trator" && cods.length > 1 ? mergeHoras(cods) : horasPorEquip.get(codLookup),
        viagensPorEquip.get(codLookup) ?? null,
        dias,
        tableKind,
        mergeDispHorasEquipamentos(tableKind === "trator" && vistaCtt ? dispCttBasePorEquip : dispPorEquip, cods),
      );
      if (horimetrosCtt && (tableKind === "colhedora" || tableKind === "trator")) {
        const base = tableKind === "trator" ? abastecimentoTrator : abastecimento;
        const leituras = tableKind === "trator" ? horimetrosCtt.postoTrator : horimetrosCtt.todas;
        const abastecidos = cods.filter((cod) => (tableKind === "trator" ? base.get(cod)?.litrosPosto ?? 0 : base.get(cod)?.litros ?? 0) > 0);
        const valores = abastecidos.map((cod) => leituras.get(cod));
        const horasPeriodo = valores.length && valores.every((v) => v != null && v > 0)
          ? money(valores.reduce<number>((s, v) => s + (v ?? 0), 0)) : 0;
        if (tableKind === "trator") linha.kmhsPosto = horasPeriodo;
        else linha.kmhsAbastecimento = horasPeriodo;
        const litros = tableKind === "trator" ? linha.litrosPosto : linha.litrosCombustivel;
        linha.ltHr = horasPeriodo > 0 ? money(litros / horasPeriodo) : null;
      }
      const implementosVinculados = tableKind === "trator"
        ? conjuntosAutomotivos.filter((vinculo) => cods.includes(vinculo.codTrator) || vinculo.codTrator === e.cod)
        : [];
      const codigosConjunto = tableKind === "trator"
        ? [...new Set([
            ...cods,
            e.cod,
            ...implementosVinculados.map((vinculo) => vinculo.codImplemento),
          ])]
        : [];
      const disponibilidadeConjunto = tableKind === "trator"
        ? mergeDispHorasEquipamentos(vistaCtt ? dispCttBasePorEquip : dispPorEquip, codigosConjunto)
        : null;
      return {
        ...linha,
        horasPotenciaisConjunto: disponibilidadeConjunto?.horasPotenciais ?? linha.horasPotenciais,
        horasOficinaConjunto: disponibilidadeConjunto?.horasOficina ?? linha.horasOficina,
        disponibilidadeConjuntoPct: disponibilidadeConjunto?.disponibilidadePct ?? linha.disponibilidadePct,
        frenteKey: e.frenteKey,
        frenteLabel: e.frenteLabel,
        diasManutencao: tableKind === "colhedora" ? diasManutencao : 0,
        producaoPorTurno:
          tableKind === "colhedora" ? distribuirProducaoPorTurno(cods, linha.tonHrElevador) : [],
        litrosOleoHidraulico:
          oleoPorEquip == null
            ? undefined
            : cods.reduce((acc, cod) => acc + (oleoPorEquip.get(cod) ?? 0), 0),
      };
    });
    return { linhas, totais: linhas.length ? sumLinhas(linhas, tableKind, dias) : null };
  };

  // A visão CTT mostra exclusivamente as três tabelas abaixo. Antes deste
  // retorno ela também montava as séries diárias de horas, paradas e produção
  // usadas pelas outras visões de Desempenho e Produção. Em períodos longos
  // isso gerava um JSON muito grande, que era baixado e processado pela TV sem
  // nunca ser exibido, deixando a tela travada ao término da consulta.
  const tabelas = {
    colhedora: montarTabelaFromCtx(ctxColhedoraList, "colhedora"),
    trator: montarTabelaFromCtx(ctxTratorList, "trator"),
    caminhao: montarTabelaFromCtx(ctxCaminhaoList, "caminhao"),
  };

  if (vistaCtt) {
    return {
      filtros: { dataInicio, dataFim, refDate: refDate.toISOString().slice(0, 10), dias, diasColheitaColhedora },
      resumo: {
        categorias: [],
        kpiCards: [],
        truncadoEntrada: Boolean(entradaMaquina.resumo.truncado || entradaCaminhao.resumo.truncado),
        truncadoHoras: horas.resumo.truncado,
      },
      frentes: [],
      disponibilidadeDiaria: [],
      desempenhoDiario: [],
      producaoDiariaPorEquipamento: [],
      horasOperacaoDiaria: [],
      horasOperacaoDiariaPorEquipamento: [],
      horasOperacaoPorEquipamento: [],
      horasOperacaoDiariaTrator: [],
      horasOperacaoDiariaPorEquipamentoTrator: [],
      horasOperacaoPorEquipamentoTrator: [],
      tabelas,
      qualidade,
      motivosParada: EMPTY_MOTIVOS_PARADA,
    };
  }

  const resumoCategorias = ["colhedora", "transbordo", "trator", "caminhao"] as const;
  const resumo = resumoCategorias.map((cat) => {
    const items =
      cat === "colhedora"
        ? ctxColhedoraList
        : cat === "trator"
          ? ctxTratorList
          : cat === "caminhao"
            ? ctxCaminhaoList
            : ctxFrenteList.filter((e) => e.categoria === cat);
    const parado = items.filter((e) => e.parado).length;
    const rodando = items.length - parado;
    const total = items.length;
    const disponibilidade = total ? money((rodando / total) * 100) : null;
    return {
      categoria: cat,
      label:
        cat === "colhedora"
          ? "COLHEDORA"
          : cat === "transbordo"
            ? "TRANSBORDO"
            : cat === "trator"
              ? "TRATORES"
              : "CAMINHÃO",
      total,
      parado,
      rodando,
      disponibilidade,
    };
  });

  const kpiCards = buildKpiCards(kpiFrota);
  const frentes = buildFrentes(
    ctxFrenteList.map((e) => ({
      cod: e.cod,
      categoria: e.categoria,
      parado: e.parado,
      frenteKey: e.frenteKey,
      frenteLabel: e.frenteLabel,
    })),
  );

  const disponibilidadeComTon = disponibilidadeDiaria.map((row) => ({
    ...row,
    toneladaColhida: money(toneladasColheitaDiaria.get(row.data) ?? 0),
  }));

  const tratorIds = new Set<number>();
  for (const item of ctxTratorList) {
    tratorIds.add(item.cod);
    if (item.codMetricas != null) tratorIds.add(item.codMetricas);
    for (const cod of item.codMetricasList ?? []) tratorIds.add(cod);
  }
  const horasTratorRodadas = anexarHorasRodadas(
    horas.dados.filter((row) => {
      if (row.codEquipamento == null) return false;
      if (tratorIds.has(row.codEquipamento)) return true;
      return classificarEquipamento(
        equipOracle.get(row.codEquipamento)?.tipoDescricao ?? null,
        equipOracle.get(row.codEquipamento)?.codTipoEquipamento ?? null,
      ) === "trator";
    }),
  );
  const horasTurnoPorDia = new Map<string, { A: number; B: number; C: number }>();
  for (const row of horasTratorRodadas) {
    const dia = diaUtcFromIso(row.data);
    if (!dia) continue;
    if (dataInicio && dia < dataInicio) continue;
    if (dataFim && dia > dataFim) continue;
    const horasDia = row.horasMotorRodadas;
    if (horasDia == null || !(horasDia > 0) || horasDia > 36) continue;
    const turno = letraTurno(row.turno);
    if (!turno) continue;
    const acc = horasTurnoPorDia.get(dia) ?? { A: 0, B: 0, C: 0 };
    acc[turno] += horasDia;
    horasTurnoPorDia.set(dia, acc);
  }
  const viagensPorDia = new Map<string, number>();
  for (const row of entradaCaminhaoResolvida) {
    const dia = diaUtcFromIso(row.data);
    if (!dia) continue;
    if (dataInicio && dia < dataInicio) continue;
    if (dataFim && dia > dataFim) continue;
    viagensPorDia.set(dia, (viagensPorDia.get(dia) ?? 0) + 1);
  }
  const patioPorDia = new Map<string, { minutos: number; qtd: number }>();
  for (const row of tempoPatio.dados) {
    const dia = diaUtcFromIso(row.data);
    if (!dia || row.tempoPatioMinutos == null || !(row.tempoPatioMinutos > 0)) continue;
    const acc = patioPorDia.get(dia) ?? { minutos: 0, qtd: 0 };
    acc.minutos += row.tempoPatioMinutos;
    acc.qtd += 1;
    patioPorDia.set(dia, acc);
  }
  const diasSerie = new Set<string>([
    ...toneladasColhedoraDiaria.keys(),
    ...horasTurnoPorDia.keys(),
    ...viagensPorDia.keys(),
    ...patioPorDia.keys(),
  ]);
  const desempenhoDiario = [...diasSerie]
    .sort((a, b) => a.localeCompare(b))
    .map((dia) => {
      const horasDia = horasTurnoPorDia.get(dia) ?? { A: 0, B: 0, C: 0 };
      const patio = patioPorDia.get(dia);
      return {
        data: dia,
        toneladas: money(toneladasColhedoraDiaria.get(dia) ?? 0),
        viagens: viagensPorDia.get(dia) ?? 0,
        horasTratorA: money(horasDia.A),
        horasTratorB: money(horasDia.B),
        horasTratorC: money(horasDia.C),
        tempoPatioMinutos: patio?.minutos ?? 0,
        tempoPatioQtd: patio?.qtd ?? 0,
      };
    });

  const collectIds = (items: EquipCtx[]) => {
    const ids = new Set<number>();
    for (const item of items) {
      ids.add(item.cod);
      if (item.codMetricas != null) ids.add(item.codMetricas);
      for (const cod of item.codMetricasList ?? []) ids.add(cod);
    }
    return ids;
  };
  const isEquipTratorHoras = (cod: number) => {
    const oracle = equipOracle.get(cod);
    const tipo = oracle?.codTipoEquipamento ?? null;
    if (isColhedoraTipo(tipo)) return false;
    const cat = classificarEquipamento(oracle?.tipoDescricao ?? null, tipo);
    if (cat === "caminhao") return false;
    return cat === "trator" || cat === "transbordo" || isTratorColheitaTipo(tipo);
  };
  const ctxHorasTratorList = (() => {
    const out = [...ctxTratorList];
    const seen = collectIds(out);
    for (const row of horas.dados) {
      const cod = row.codEquipamento;
      if (cod == null || seen.has(cod) || !isEquipTratorHoras(cod)) continue;
      if (!tiposPeriodo.get(cod)?.has(93)) continue;
      seen.add(cod);
      const oracle = equipOracle.get(cod);
      out.push({
        cod,
        codMetricas: cod,
        categoria: classificarEquipamento(oracle?.tipoDescricao ?? null, oracle?.codTipoEquipamento ?? null),
        parado: parados.has(cod),
        frenteKey: oracle?.codFrente != null ? String(oracle.codFrente) : "sem-frente",
        frenteLabel:
          oracle?.frenteDescricao?.trim() || (oracle?.codFrente != null ? `Frente ${oracle.codFrente}` : "Sem frente"),
        tag: String(cod),
        ton: 0,
      });
    }
    return out.sort((a, b) => a.tag.localeCompare(b.tag, "pt-BR", { numeric: true }));
  })();
  const colhedoraIds = collectIds(ctxColhedoraList);
  const tratorHorasIds = collectIds(ctxHorasTratorList);
  const oficinaDiaEquip =
    dispHoras.dailyOficinaPorEquip?.(new Set([...colhedoraIds, ...tratorHorasIds])) ?? new Map<string, number>();
  const manutencaoJanelas =
    dispHoras.manutencaoJanelasProgramadas?.(new Set([...colhedoraIds, ...tratorHorasIds])) ??
    new Map<string, number>();
  const manutencaoIntervalos = new Map<number, Array<{ inicio: Date; fim: Date }>>();
  for (const intervalo of ("intervalosManutencao" in dispHoras ? dispHoras.intervalosManutencao() : [])) {
    const lista = manutencaoIntervalos.get(intervalo.codEquipamento) ?? [];
    lista.push(intervalo);
    manutencaoIntervalos.set(intervalo.codEquipamento, lista);
  }

  const montarHorasOperacaoGrupo = (ctxList: EquipCtx[], ids: Set<number>, kind: "colhedora" | "trator") => {
    if (!ctxList.length) return { diaria: [], diariaPorEquipamento: [], porEquipamento: [] };
    const horasRodadas = anexarHorasRodadas(
      horas.dados.filter((row) => row.codEquipamento != null && ids.has(row.codEquipamento)),
    );
    const horasDiaEquip = new Map<string, { elevador: number; motor: number }>();
    for (const row of horasRodadas) {
      const dia = diaUtcFromIso(row.data);
      if (!dia || row.codEquipamento == null) continue;
      const key = `${dia}::${row.codEquipamento}`;
      const acc = horasDiaEquip.get(key) ?? { elevador: 0, motor: 0 };
      const elevador = row.horasElevadorRodadas;
      if (elevador != null && elevador > 0 && elevador <= 36) acc.elevador += elevador;
      const motor = row.horasMotorRodadas;
      if (motor != null && motor > 0 && motor <= 36) acc.motor += motor;
      horasDiaEquip.set(key, acc);
    }
    const grupoCods = ctxList.map((e) => e.cod);
    const paradaDiaEquip = new Map<string, number>();
    const paradaIntervalos = new Map<string, Array<{ inicio: Date; fim: Date }>>();
    if (dataInicio && dataFim) {
      for (const evento of paradasColheita.eventos) {
        const ini = new Date(evento.inicio);
        const fim = new Date(evento.fim);
        if (!Number.isFinite(ini.getTime()) || !Number.isFinite(fim.getTime())) continue;
        const destinos = destinosParadaColheita(
          evento,
          evento.codEquipamento ??
            resolveCodPorEquipamentoTag(equipamentoTags, evento.maquina, diaUtcFromIso(evento.inicio)),
          grupoCods,
        );
        for (let dia = dataInicio; dia <= dataFim; dia = addIsoDays(dia, 1)) {
          const janela = janelaDiaColheita(dia);
          const start = Math.max(ini.getTime(), janela.inicio.getTime());
          const end = Math.min(fim.getTime(), janela.fim.getTime());
          const horasDia = end > start ? (end - start) / 3600000 : 0;
          if (!(horasDia > 0)) continue;
          for (const cod of destinos) {
            const key = `${dia}::${cod}`;
            paradaDiaEquip.set(key, (paradaDiaEquip.get(key) ?? 0) + horasDia);
            const intervalos = paradaIntervalos.get(key) ?? [];
            intervalos.push({ inicio: new Date(start), fim: new Date(end) });
            paradaIntervalos.set(key, intervalos);
          }
        }
      }
    }
    const diasHoras = new Set<string>();
    if (dataInicio && dataFim) {
      for (let dia = dataInicio; dia <= dataFim; dia = addIsoDays(dia, 1)) diasHoras.add(dia);
    }
    const partesPorDia = new Map<string, HorasOperacaoPartes>();
    const partesPorEquip = new Map<number, HorasOperacaoPartes[]>();
    const partesPorDiaEquip = new Map<string, HorasOperacaoPartes>();
    const horasRodadasPorDiaEquip = new Map<string, { elevador: number; motor: number }>();
    for (const e of ctxList) {
      const lookupCods = [...new Set([e.cod, ...metricasCods(e)])];
      let primeiroDiaProducao: string | undefined;
      for (const cod of lookupCods) {
        const diaProducao = primeiroDiaProducaoPorEquipamento.get(cod);
        if (diaProducao && (!primeiroDiaProducao || diaProducao < primeiroDiaProducao)) primeiroDiaProducao = diaProducao;
      }
      for (const dia of diasHoras) {
        if (!primeiroDiaProducao || dia < primeiroDiaProducao) continue;
        const codsDoDia = kind === "trator" ? lookupCods.filter((cod) =>
          vigenciasTipo.get(cod)?.some(({ tipo, inicio, fim }) => tipo === 93 && inicio <= dia && (!fim || dia <= fim)),
        ) : lookupCods;
        if (!codsDoDia.length) continue;
        let elevador = 0;
        let motor = 0;
        let parada = 0;
        let manutencao = 0;
        let manutencaoProgramada = 0;
        for (const cod of codsDoDia) {
          const key = `${dia}::${cod}`;
          const horasAcc = horasDiaEquip.get(key);
          if (horasAcc) {
            elevador += horasAcc.elevador;
            motor += horasAcc.motor;
          }
          parada += paradaDiaEquip.get(key) ?? 0;
          manutencao += oficinaDiaEquip.get(key) ?? 0;
          manutencaoProgramada += manutencaoJanelas.get(key) ?? 0;
        }
        const partes = repartirHorasOperacao({
          disponiveis: 24,
          efetivas: kind === "colhedora" ? elevador : motor,
          outras: kind === "colhedora" ? horasOutrasAtividades(motor, elevador) : 0,
          parada,
          manutencao,
          paradaProgramada: horasParadaProgramadaNoDia(manutencaoProgramada),
        });
        const janelaOperacional = janelaDiaColheita(dia);
        partes.horasDisponiveisRodar = horasDisponiveisParaRodar(24, janelaOperacional, [
          ...intervalosParadaProgramada(janelaOperacional),
          ...codsDoDia.flatMap((cod) => [
            ...(paradaIntervalos.get(`${dia}::${cod}`) ?? []),
            ...(manutencaoIntervalos.get(cod) ?? []),
          ]),
        ]);
        partesPorDia.set(dia, somarHorasOperacao([partesPorDia.get(dia) ?? emptyHorasOperacao(), partes]));
        partesPorDiaEquip.set(`${dia}::${e.cod}`, partes);
        horasRodadasPorDiaEquip.set(`${dia}::${e.cod}`, { elevador: money(elevador), motor: money(motor) });
        const lista = partesPorEquip.get(e.cod) ?? [];
        lista.push(partes);
        partesPorEquip.set(e.cod, lista);
      }
    }
    const toRow = (data: string, partes: HorasOperacaoPartes) => ({
      data,
      horasPotenciais: partes.horasDisponiveis,
      horasDisponiveis: partes.horasDisponiveis,
      horasDisponiveisRodar: partes.horasDisponiveisRodar ?? 0,
      horasEfetivas: partes.horasEfetivas,
      horasOutrasAtividades: partes.horasOutrasAtividades,
      horasManutencao: partes.horasManutencao,
      horasParada: partes.horasParada,
      horasParadaProgramada: partes.horasParadaProgramada,
      horasSemRegistro: partes.horasSemRegistro,
      eficiencia: eficienciaHorasParaRodar(partes.horasEfetivas, partes.horasDisponiveisRodar),
    });
    return {
      diaria: [...diasHoras]
        .sort((a, b) => a.localeCompare(b))
        .map((dia) => toRow(dia, partesPorDia.get(dia) ?? emptyHorasOperacao())),
      diariaPorEquipamento: ctxList
        .flatMap((e) =>
          [...diasHoras]
            .sort((a, b) => a.localeCompare(b))
            .map((dia) => ({
              equipTag: e.tag,
              codEquipamento: e.cod,
              horasMotorRodadas: horasRodadasPorDiaEquip.get(`${dia}::${e.cod}`)?.motor ?? 0,
              horasElevadorRodadas: horasRodadasPorDiaEquip.get(`${dia}::${e.cod}`)?.elevador ?? 0,
              ...toRow(dia, partesPorDiaEquip.get(`${dia}::${e.cod}`) ?? emptyHorasOperacao()),
            })),
        )
        .sort((a, b) =>
          a.data === b.data
            ? a.equipTag.localeCompare(b.equipTag, "pt-BR", { numeric: true })
            : a.data.localeCompare(b.data),
        ),
      porEquipamento: ctxList
        .map((e) => {
          const partes = somarHorasOperacao(partesPorEquip.get(e.cod) ?? []);
          const row = toRow("", partes);
          return {
            equipTag: e.tag,
            codEquipamento: e.cod,
            horasPotenciais: row.horasPotenciais,
            horasDisponiveis: row.horasDisponiveis,
            horasDisponiveisRodar: row.horasDisponiveisRodar,
            horasEfetivas: row.horasEfetivas,
            horasOutrasAtividades: row.horasOutrasAtividades,
            horasManutencao: row.horasManutencao,
            horasParada: row.horasParada,
            horasParadaProgramada: row.horasParadaProgramada,
            horasSemRegistro: row.horasSemRegistro,
            eficiencia: row.eficiencia,
          };
        })
        .sort((a, b) => a.equipTag.localeCompare(b.equipTag, "pt-BR", { numeric: true })),
    };
  };

  // A última produção anterior serve apenas para localizar o consumo sem
  // produção no dia. Suas toneladas não entram no período consultado.
  const anterioresPorEquipamento = new Map<number, { data: string; rows: typeof entradaMaquinaResolvida }>();
  if (dataInicio && !modoLeve && !vistaHoras && !vistaEntrada) {
    const anteriores = await listarEntradaCanaMaquinaList({ dataFim: addIsoDays(dataInicio, -1) });
    for (const row of anteriores.dados) {
      const data = diaUtcFromIso(row.dataColheita);
      const codPorTag = resolveCodPorEquipamentoTag(equipamentoTags, row.maquina, row.dataColheita);
      const codEquipamento = codPorTag ?? row.codEquipamento;
      if (!data || codEquipamento == null || !((row.peso ?? 0) > 0)) continue;
      const atual = anterioresPorEquipamento.get(codEquipamento);
      if (atual && atual.data > data) continue;
      const grupo = atual?.data === data ? atual : { data, rows: [] };
      grupo.rows.push({ ...row, codPorTag, codEquipamento });
      anterioresPorEquipamento.set(codEquipamento, grupo);
    }
  }
  const producaoConsumoFazendas = new Map<string, {
    data: string | null; codEquipamento: number; fazenda: string; talhao: number | null;
    toneladas: number; somenteReferencia: boolean;
  }>();
  for (const [rows, somenteReferencia] of [
    [entradaMaquinaResolvida, false],
    [[...anterioresPorEquipamento.values()].flatMap(grupo => grupo.rows), true],
  ] as const) for (const row of rows) {
    if (row.codEquipamento == null || !((row.peso ?? 0) > 0)) continue;
    const fazenda = row.fazenda?.trim() ?? "";
    const data = diaUtcFromIso(row.dataColheita);
    const key = `${data ?? ""}::${row.codEquipamento}::${fazenda}::${row.talhao ?? ""}`;
    const atual = producaoConsumoFazendas.get(key) ?? { data, codEquipamento: row.codEquipamento, fazenda, talhao: row.talhao, toneladas: 0, somenteReferencia };
    atual.toneladas += row.peso ?? 0;
    producaoConsumoFazendas.set(key, atual);
  }

  const consumoAnalitico = !modoLeve && !vistaHoras && !vistaEntrada && dataInicio && dataFim
    ? montarConsumoAnalitico({
        dias: iterDias(dataInicio, dataFim),
        equipamentos: ([
          ["colhedora", ctxColhedoraList], ["trator", ctxTratorList], ["caminhao", ctxCaminhaoList],
        ] as const).flatMap(([grupo, items]) => items.map(item => ({
          grupo, codEquipamento: item.cod, equipamento: item.tag, codigos: metricasCods(item),
        }))),
        abastecimento: abastecimentoDiario,
        abastecimentoTrator: abastecimentoDiarioTrator,
        producaoMaquina: entradaMaquinaResolvida.map(row => ({ data: diaUtcFromIso(row.dataColheita), codEquipamento: row.codEquipamento, toneladas: row.peso ?? 0, fazenda: row.fazenda })),
        producaoCaminhao: entradaCaminhaoResolvida.map(row => ({ data: diaUtcFromIso(row.data), codEquipamento: row.codEquipamento, toneladas: row.pesoLiquido ?? 0, fazenda: row.fazenda })),
      })
    : [];

  const horasColhedora = montarHorasOperacaoGrupo(ctxColhedoraList, colhedoraIds, "colhedora");
  const horasTrator = montarHorasOperacaoGrupo(ctxHorasTratorList, tratorHorasIds, "trator");
  const horasOperacaoDiaria = horasColhedora.diaria;
  const horasOperacaoDiariaPorEquipamento = horasColhedora.diariaPorEquipamento;
  const horasOperacaoPorEquipamento = horasColhedora.porEquipamento;
  const horasOperacaoDiariaTrator = horasTrator.diaria;
  const horasOperacaoDiariaPorEquipamentoTrator = horasTrator.diariaPorEquipamento;
  const horasOperacaoPorEquipamentoTrator = horasTrator.porEquipamento;

  return {
    filtros: { dataInicio, dataFim, refDate: refDate.toISOString().slice(0, 10), dias, diasColheitaColhedora },
    resumo: {
      categorias: resumo,
      kpiCards,
      truncadoEntrada: Boolean(entradaMaquina.resumo.truncado || entradaCaminhao.resumo.truncado),
      truncadoHoras: horas.resumo.truncado,
    },
    frentes,
    disponibilidadeDiaria: disponibilidadeComTon,
    desempenhoDiario,
    producaoDiariaPorEquipamento,
    producaoDiariaPorCategoria: [...producaoDiariaPorCategoria.values()],
    horasOperacaoDiaria,
    horasOperacaoDiariaPorEquipamento,
    horasOperacaoPorEquipamento,
    horasOperacaoDiariaTrator,
    horasOperacaoDiariaPorEquipamentoTrator,
    horasOperacaoPorEquipamentoTrator,
    tabelas,
    consumoAnalitico,
    producaoConsumoFazendas: [...producaoConsumoFazendas.values()],
    qualidade,
    motivosParada,
  };
}

const TIPO_COLHEITA_KEYS = ["MECANIZADA_PROPRIA", "MECANIZADA_FORNECEDOR", "MANUAL_PROPRIA", "MANUAL_FORNECEDOR"] as const;

export type RelatorioDiarioTipoKey = (typeof TIPO_COLHEITA_KEYS)[number];

const TIPO_COLHEITA_LABELS: Record<RelatorioDiarioTipoKey, string> = {
  MECANIZADA_PROPRIA: "MECANIZADA PRÓPRIA",
  MECANIZADA_FORNECEDOR: "MECANIZADA FORNECEDOR",
  MANUAL_PROPRIA: "MANUAL PRÓPRIA",
  MANUAL_FORNECEDOR: "MANUAL FORNECEDOR",
};

function normalizeTipoColheitaRelatorio(value: string | null | undefined) {
  const raw = normalizeText(value);
  if (raw.includes("MANUAL") || raw.includes("INTEIRA")) return "MANUAL" as const;
  return "MECANIZADA" as const;
}

function grupoFromFazenda(fazenda: string | null | undefined) {
  const raw = String(fazenda ?? "").trim();
  if (!raw) return { key: "SEM GRUPO", label: "SEM GRUPO" };
  const dotted = raw.match(/^(\d{2})[.\-\/](\d{2})[.\-\/](\d{2,})/);
  if (dotted) {
    const label = `${dotted[1]}-${dotted[2]}-${dotted[3]}`;
    return { key: label, label };
  }
  const code = raw.match(/^(\d+)/);
  const nome = raw.replace(/^\d+\s*[-–]\s*/, "").trim();
  const key = code?.[1] ?? raw;
  return { key, label: nome && nome !== raw ? `${key} ${nome}` : key };
}

type QualidadeAcc = { peso: number; mineralW: number; mineralPeso: number; vegetalW: number; vegetalPeso: number; umidadeW: number; umidadePeso: number; atrW: number; atrPeso: number };

function emptyQualidade(): QualidadeAcc {
  return { peso: 0, mineralW: 0, mineralPeso: 0, vegetalW: 0, vegetalPeso: 0, umidadeW: 0, umidadePeso: 0, atrW: 0, atrPeso: 0 };
}

function addQualidade(acc: QualidadeAcc, peso: number, mineral: number | null, atr: number | null) {
  if (!(peso > 0)) return;
  acc.peso += peso;
  if (mineral != null && Number.isFinite(mineral)) {
    acc.mineralW += mineral * peso;
    acc.mineralPeso += peso;
  }
  if (atr != null && Number.isFinite(atr)) {
    acc.atrW += atr * peso;
    acc.atrPeso += peso;
  }
}

function avgQualidade(acc: QualidadeAcc) {
  return {
    impMineral: acc.mineralPeso > 0 ? money(acc.mineralW / acc.mineralPeso) : null,
    impVegetal: acc.vegetalPeso > 0 ? money(acc.vegetalW / acc.vegetalPeso) : null,
    umidade: acc.umidadePeso > 0 ? money(acc.umidadeW / acc.umidadePeso) : null,
    atr: acc.atrPeso > 0 ? money(acc.atrW / acc.atrPeso) : null,
  };
}

function tipoKey(mecanizada: boolean, propria: boolean): RelatorioDiarioTipoKey {
  if (mecanizada && propria) return "MECANIZADA_PROPRIA";
  if (mecanizada && !propria) return "MECANIZADA_FORNECEDOR";
  if (!mecanizada && propria) return "MANUAL_PROPRIA";
  return "MANUAL_FORNECEDOR";
}

export type IndicadorPrincipalLinha = {
  frente: string;
  data: string | null;
  cotaUsina: number | null;
  realizado: number | null;
  colhedoras: number;
  horasMaquina: number | null;
  produtividadeHistorica: number | null;
  capacidadeNecessaria: number | null;
  capacidadeEstimada: number | null;
  diferenca: number | null;
  percentualCota: number | null;
  capacidadeSuficiente: boolean | null;
  status: string;
  estimativaInconsistente: boolean;
  naoAtingimento: {
    gap: number;
    atingiu: boolean;
    realizado: number;
    cota: number;
    causas: Array<{ chave: "capacidade" | "execucao"; label: string; toneladas: number; pct: number }>;
  };
};

function montarIndicadorPrincipalLinha(input: {
  frente: string;
  data: string | null;
  cota: number;
  realizado: number;
  colhedoras: number;
  horas: number;
  produtividade: number | null;
  hoje: string;
}): IndicadorPrincipalLinha {
  const alvo = input.cota > 0 ? money(input.cota) : null;
  const realizado = money(input.realizado);
  const horasDisp = input.horas > 0 ? money(input.horas) : null;
  const prod =
    input.produtividade != null && Number.isFinite(input.produtividade) && input.produtividade > 0
      ? money(input.produtividade)
      : null;
  const capacidadeNecessaria = alvo != null && horasDisp ? money(alvo / horasDisp) : null;
  const capacidadeEstimada = prod != null && horasDisp ? money(prod * horasDisp) : null;
  const diferenca =
    capacidadeEstimada != null && alvo != null ? money(capacidadeEstimada - alvo) : null;
  const percentualCota =
    capacidadeEstimada != null && alvo != null ? money((capacidadeEstimada / alvo) * 100) : null;
  const capacidadeSuficiente =
    capacidadeEstimada != null && alvo != null ? capacidadeEstimada >= alvo : null;
  const estimativaInconsistente = Boolean(
    input.data &&
      input.data < input.hoje &&
      capacidadeEstimada != null &&
      realizado > capacidadeEstimada,
  );
  let status = "Não informado";
  if (capacidadeSuficiente === true) status = "Capacidade suficiente";
  else if (capacidadeSuficiente === false) status = "Capacidade insuficiente";
  return {
    frente: input.frente,
    data: input.data,
    cotaUsina: alvo,
    realizado,
    colhedoras: input.colhedoras,
    horasMaquina: horasDisp,
    produtividadeHistorica: prod,
    capacidadeNecessaria,
    capacidadeEstimada,
    diferenca,
    percentualCota,
    capacidadeSuficiente,
    status,
    estimativaInconsistente,
    naoAtingimento: decomporNaoAtingimentoMeta({
      cota: alvo,
      realizado,
      capacidadeEstimada,
    }),
  };
}

export async function gerarRelatorioDiarioProducao(filtros: {
  data?: string | null;
  dataInicio?: string | null;
  safraInicio?: string | null;
}) {
  const data = filtros.data?.trim() || null;
  if (!data) {
    const err = new Error("Informe a data do relatório.");
    (err as Error & { status?: number }).status = 400;
    throw err;
  }
  const safraInicioSolicitado = filtros.safraInicio?.trim() && filtros.safraInicio.trim() <= data ? filtros.safraInicio.trim() : data;
  const periodoInicioSolicitado =
    filtros.dataInicio?.trim() && filtros.dataInicio.trim() <= data ? filtros.dataInicio.trim() : data;
  const diaria = await gerarToneladasColheitaDiariaApi(safraInicioSolicitado, data);
  const diariaRows = diaria as Array<{
    data: string;
    toneladas: number;
    previsao: number | null;
    atr: number | null;
    cotaDiaria?: number;
    metaDiaria?: number;
  }>;
  const dataReferencia =
    diariaRows.some((row) => row.data === data && row.toneladas > 0)
      ? data
      : [...diariaRows]
          .filter((row) => row.data >= periodoInicioSolicitado && row.data <= data && row.toneladas > 0)
          .sort((a, b) => b.data.localeCompare(a.data))[0]?.data ?? data;
  const safraInicio =
    filtros.safraInicio?.trim() && filtros.safraInicio.trim() <= dataReferencia ? filtros.safraInicio.trim() : dataReferencia;
  const periodoInicio =
    periodoInicioSolicitado <= dataReferencia ? periodoInicioSolicitado : dataReferencia;
  const diariaPeriodo = dataReferencia === data ? diariaRows : await gerarToneladasColheitaDiariaApi(safraInicio, dataReferencia);

  const lookbackStart = addIsoDays(periodoInicio, -21);
  const horasInicio =
    safraInicio && safraInicio > lookbackStart ? safraInicio : lookbackStart;
  const horasFetchInicio = addIsoDays(horasInicio, -1);

  const [entradaMaquina, entradaCaminhao, fazendas, horasMaquina] = await runLimited(
    [
      () => listarEntradaCanaMaquinaList({ dataInicio: safraInicio, dataFim: dataReferencia }),
      () => listarEntradaCanaCaminhao({ dataInicio: periodoInicio, dataFim: dataReferencia }),
      () => listarFazendaUsina(),
      () =>
        listarHorasMaquina({
          dataInicio: horasFetchInicio,
          dataFim: dataReferencia,
          codTipoEquipamento: TIPO_COLHEDORA,
        }),
    ],
    2,
  );
  const [equipOracle, equipamentoTags, dispPorEquip] = await runLimited(
    [
      () => loadEquipamentosOracle(new Date(`${dataReferencia}T12:00:00`)),
      () => loadEquipamentoTags(),
      () => gerarDisponibilidadeHorasPorEquipamento(periodoInicio, dataReferencia),
    ],
    2,
  );

  let moagemDia = 0;
  let cotaUsina = 0;
  let metaDiariaTotal = 0;
  let moagemAcumulada = 0;
  let diasSafra = 0;
  let atrDiaW = 0;
  let atrDiaPeso = 0;
  const diasComMoagem = new Set<string>();
  const diasColheitaPeriodo = new Set<string>();
  for (const row of diariaPeriodo as Array<{
    data: string;
    toneladas: number;
    previsao: number | null;
    atr: number | null;
    cotaDiaria?: number;
    metaDiaria?: number;
  }>) {
    if (row.toneladas > 0) {
      diasComMoagem.add(row.data);
      moagemAcumulada += row.toneladas;
    }
    if (row.data < periodoInicio || row.data > dataReferencia) continue;
    moagemDia += row.toneladas;
    if (row.toneladas > 0) diasColheitaPeriodo.add(row.data);
    cotaUsina += row.cotaDiaria ?? 0;
    metaDiariaTotal += row.metaDiaria ?? 0;
    if (row.atr != null && row.toneladas > 0) {
      atrDiaW += row.atr * row.toneladas;
      atrDiaPeso += row.toneladas;
    }
  }
  diasSafra = diasComMoagem.size;
  moagemDia = money(moagemDia);
  moagemAcumulada = money(moagemAcumulada);
  cotaUsina = money(cotaUsina);
  metaDiariaTotal = money(metaDiariaTotal);

  const colhedorasHistorico = new Set<number>();
  for (const row of horasMaquina.dados) {
    if (row.codEquipamento != null && row.codTipoEquipamento === TIPO_COLHEDORA) {
      colhedorasHistorico.add(row.codEquipamento);
    }
  }
  for (const [cod, meta] of equipOracle) {
    if (isColhedoraTipo(meta.codTipoEquipamento)) colhedorasHistorico.add(cod);
  }
  const horasPorDia = horasTrabalhadasColhedoraPorDia(horasMaquina.dados, colhedorasHistorico);

  const colhedorasPeriodo = new Set<number>();
  for (const row of horasMaquina.dados) {
    const dia = diaUtcFromIso(row.data);
    if (!dia || dia < periodoInicio || dia > dataReferencia) continue;
    if (row.codEquipamento != null && row.codTipoEquipamento === TIPO_COLHEDORA) {
      colhedorasPeriodo.add(row.codEquipamento);
    }
  }
  for (const row of entradaMaquina.dados) {
    const dia = diaUtcFromIso(row.dataColheita);
    if (!dia || dia < periodoInicio || dia > dataReferencia) continue;
    const codPorTag = resolveCodPorEquipamentoTag(equipamentoTags, row.maquina, row.dataColheita);
    const codEquipamento = codPorTag ?? row.codEquipamento;
    if (codEquipamento != null && isColhedoraTipo(equipOracle.get(codEquipamento)?.codTipoEquipamento ?? null)) {
      colhedorasPeriodo.add(codEquipamento);
    }
  }
  const dispIds = colhedorasPeriodo.size ? [...colhedorasPeriodo] : [...colhedorasHistorico];
  const dispColhedoras = mergeDispHorasEquipamentos(dispPorEquip, dispIds);
  const horasMaquinaDisponiveis = Math.max(0, dispColhedoras.horasPotenciais - dispColhedoras.horasOficina);
  const capacidade = calcularCapacidadeColhedoras({
    toneladasPorDia: (diariaPeriodo as Array<{ data: string; toneladas: number }>).map((row) => ({
      dia: row.data,
      toneladas: row.toneladas,
    })),
    horasTrabalhadasPorDia: [...horasPorDia.entries()].map(([dia, horas]) => ({ dia, horas })),
    periodoInicio,
    periodoFim: dataReferencia,
    horasMaquinaDisponiveis,
    realizado: moagemDia,
    hoje: isoTodayLocal(),
  });
  const previsao24h = capacidade.capacidadeEstimada ?? 0;

  let canaPropria = 0;
  const tipos = new Map<RelatorioDiarioTipoKey, QualidadeAcc>();
  for (const key of TIPO_COLHEITA_KEYS) tipos.set(key, emptyQualidade());
  const gruposDia = new Map<string, { label: string; toneladas: number }>();
  const grupoDias = new Map<string, Set<string>>();
  const grupoAcumulado = new Map<string, number>();
  let raioW = 0;
  let raioPeso = 0;

  const raioByLabel = new Map<string, number>();
  const raioByNome = new Map<string, number>();
  for (const row of fazendas.dados) {
    const label = String(row.descricaoUsina ?? "").trim();
    if (!label || row.raio == null) continue;
    raioByLabel.set(normalizeText(label), row.raio);
    const nome = normalizeText(label.replace(/^\d+[.\-\s]+/, ""));
    if (nome) raioByNome.set(nome, row.raio);
  }
  const resolveRaioFazenda = (fazenda: string | null) => {
    const label = String(fazenda ?? "").trim();
    if (!label) return null;
    const exact = raioByLabel.get(normalizeText(label));
    if (exact != null) return exact;
    const nome = normalizeText(label.replace(/^\d+[.\-\s]+/, ""));
    if (nome && raioByNome.has(nome)) return raioByNome.get(nome) ?? null;
    for (const [key, raio] of raioByNome) {
      if (nome.includes(key) || key.includes(nome)) return raio;
    }
    return null;
  };

  for (const row of entradaMaquina.dados) {
    const dia = diaUtcFromIso(row.dataColheita);
    if (!dia) continue;
    const peso = row.peso ?? 0;
    if (!(peso > 0)) continue;
    const codPorTag = resolveCodPorEquipamentoTag(equipamentoTags, row.maquina, row.dataColheita);
    const codEquipamento = codPorTag ?? row.codEquipamento;
    const isColhedora = codEquipamento != null && equipOracle.get(codEquipamento)?.codTipoEquipamento === TIPO_COLHEDORA;
    if (!isColhedora) continue;
    const grupo = grupoFromFazenda(row.fazenda);
    grupoAcumulado.set(grupo.key, (grupoAcumulado.get(grupo.key) ?? 0) + peso);
    const dias = grupoDias.get(grupo.key) ?? new Set<string>();
    dias.add(dia);
    grupoDias.set(grupo.key, dias);
    if (dia < periodoInicio || dia > dataReferencia) continue;
    canaPropria += peso;
    const mecanizada = normalizeTipoColheitaRelatorio(row.tipoColheita) === "MECANIZADA";
    const acc = tipos.get(tipoKey(mecanizada, true))!;
    addQualidade(acc, peso, row.impMineral, null);
    const g = gruposDia.get(grupo.key) ?? { label: grupo.label, toneladas: 0 };
    g.toneladas += peso;
    gruposDia.set(grupo.key, g);
    const raio = resolveRaioFazenda(row.fazenda);
    if (raio != null) {
      raioW += raio * peso;
      raioPeso += peso;
    }
  }
  const caminhaoTipo = { MECANIZADA: 0, MANUAL: 0 };
  for (const row of entradaCaminhao.dados) {
    const peso = row.pesoLiquido ?? 0;
    if (!(peso > 0)) continue;
    const mecanizada = normalizeTipoColheitaRelatorio(row.tipoColheita) === "MECANIZADA";
    caminhaoTipo[mecanizada ? "MECANIZADA" : "MANUAL"] += peso;
    const acc = tipos.get(tipoKey(mecanizada, false))!;
    addQualidade(acc, peso, null, row.atr);
    const grupo = grupoFromFazenda(row.fazenda);
    const g = gruposDia.get(grupo.key) ?? { label: grupo.label, toneladas: 0 };
    g.toneladas += peso;
    gruposDia.set(grupo.key, g);
  }

  canaPropria = money(canaPropria);
  const canaFornecedor = money(cotaUsina);
  const canaFornecedorResidual = money(Math.max(0, moagemDia - canaPropria));

  const propriaMec = tipos.get("MECANIZADA_PROPRIA")!.peso;
  const propriaMan = tipos.get("MANUAL_PROPRIA")!.peso;
  let fornMec = Math.max(0, caminhaoTipo.MECANIZADA - propriaMec);
  let fornMan = Math.max(0, caminhaoTipo.MANUAL - propriaMan);
  const fornecedorAlocado = fornMec + fornMan;
  if (canaFornecedorResidual > 0 && fornecedorAlocado < canaFornecedorResidual - 0.01) {
    const residual = canaFornecedorResidual - fornecedorAlocado;
    if (fornMec + fornMan > 0) {
      const shareMec = fornMec / (fornMec + fornMan);
      fornMec += residual * shareMec;
      fornMan += residual * (1 - shareMec);
    } else if (propriaMan > propriaMec) {
      fornMan += residual;
    } else {
      fornMec += residual;
    }
  }
  tipos.get("MECANIZADA_FORNECEDOR")!.peso = money(fornMec);
  tipos.get("MANUAL_FORNECEDOR")!.peso = money(fornMan);

  const tiposPeso = TIPO_COLHEITA_KEYS.reduce((acc, key) => acc + tipos.get(key)!.peso, 0);
  const residualGrupo = money(Math.max(0, moagemDia - [...gruposDia.values()].reduce((acc, row) => acc + row.toneladas, 0)));
  if (residualGrupo > 0.01) {
    const current = gruposDia.get("FORNECEDOR") ?? { label: "FORNECEDOR", toneladas: 0 };
    current.toneladas += residualGrupo;
    gruposDia.set("FORNECEDOR", current);
  }

  const totalTipos = tiposPeso > 0 ? tiposPeso : moagemDia;
  const tiposColheita = TIPO_COLHEITA_KEYS.map((key) => {
    const acc = tipos.get(key)!;
    const qualidade = avgQualidade(acc);
    const toneladas = money(acc.peso);
    return {
      key,
      label: TIPO_COLHEITA_LABELS[key],
      toneladas,
      percentual: totalTipos > 0 ? money((toneladas / totalTipos) * 100) : 0,
      ...qualidade,
    };
  });
  const totalQualidade = emptyQualidade();
  for (const key of TIPO_COLHEITA_KEYS) {
    const acc = tipos.get(key)!;
    totalQualidade.peso += acc.peso;
    totalQualidade.mineralW += acc.mineralW;
    totalQualidade.mineralPeso += acc.mineralPeso;
    totalQualidade.atrW += acc.atrW;
    totalQualidade.atrPeso += acc.atrPeso;
  }
  if (atrDiaPeso > 0 && totalQualidade.atrPeso <= 0) {
    totalQualidade.atrW = atrDiaW;
    totalQualidade.atrPeso = atrDiaPeso;
  }
  const totalRow = {
    key: "TOTAL" as const,
    label: "TOTAL",
    toneladas: money(totalTipos || moagemDia),
    percentual: 100,
    ...avgQualidade(totalQualidade),
  };

  const gruposTon = [...gruposDia.entries()]
    .map(([key, row]) => ({ key, label: row.label, toneladas: money(row.toneladas) }))
    .filter((row) => row.toneladas > 0)
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR", { numeric: true }));
  const gruposTotal = gruposTon.reduce((acc, row) => acc + row.toneladas, 0);
  const grupos = gruposTon.map((row) => ({
    ...row,
    previsao24h: gruposTotal > 0 ? money((row.toneladas / gruposTotal) * previsao24h) : 0,
  }));

  const featured =
    [...gruposTon].sort((a, b) => b.toneladas - a.toneladas)[0] ??
    null;
  const featuredKey = featured?.key ?? null;
  const diasGrupo = featuredKey ? grupoDias.get(featuredKey)?.size ?? 0 : 0;
  const acumuladoGrupo = featuredKey ? money(grupoAcumulado.get(featuredKey) ?? featured?.toneladas ?? 0) : 0;
  const mediaDiaGrupo =
    diasColheitaPeriodo.size > 0 ? money(moagemDia / diasColheitaPeriodo.size) : 0;

  const frotaKpi = {
    necessidadeFrota: colhedorasPeriodo.size || colhedorasHistorico.size,
    frotaDisponivel: colhedorasPeriodo.size || colhedorasHistorico.size,
    pctDisponibilidadeFrota: null as number | null,
  };
  const pctCapacidadeCota =
    cotaUsina > 0 && capacidade.capacidadeEstimada != null
      ? money((capacidade.capacidadeEstimada / cotaUsina) * 100)
      : null;
  const margemDeficit =
    capacidade.capacidadeEstimada != null ? money(capacidade.capacidadeEstimada - cotaUsina) : null;
  const pctMoagemReal = cotaUsina > 0 ? money((moagemDia / cotaUsina) * 100) : null;
  const pctPropria = moagemDia > 0 ? money((canaPropria / moagemDia) * 100) : null;
  const pctFornecedor = moagemDia > 0 ? money((canaFornecedor / moagemDia) * 100) : null;

  const hoje = isoTodayLocal();
  const diariaPorDia = new Map(
    (diariaPeriodo as Array<{ data: string; toneladas: number; cotaDiaria?: number }>).map((row) => [row.data, row]),
  );
  const diasIndicador: string[] = [];
  for (let dia = periodoInicio; dia <= dataReferencia; dia = addIsoDays(dia, 1)) {
    diasIndicador.push(dia);
  }
  const colhedorasIndicador = frotaKpi.frotaDisponivel > 0 ? frotaKpi.frotaDisponivel : colhedorasPeriodo.size;
  const horasDiaIndicador =
    diasIndicador.length > 0 ? money(horasMaquinaDisponiveis / Math.max(1, diasIndicador.length)) : 0;
  const indicadorPrincipal = diasIndicador.map((dia, index) => {
    const row = diariaPorDia.get(dia);
    return montarIndicadorPrincipalLinha({
      frente: `Frente ${String(index + 1).padStart(2, "0")}`,
      data: dia,
      cota: row?.cotaDiaria ?? 0,
      realizado: row?.toneladas ?? 0,
      colhedoras: colhedorasIndicador,
      horas: horasDiaIndicador,
      produtividade: capacidade.produtividadeHistoricaTh,
      hoje,
    });
  });
  if (diasIndicador.length > 1) {
    indicadorPrincipal.push(
      montarIndicadorPrincipalLinha({
        frente: "TOTAL",
        data: null,
        cota: cotaUsina,
        realizado: moagemDia,
        colhedoras: colhedorasIndicador,
        horas: horasMaquinaDisponiveis,
        produtividade: capacidade.produtividadeHistoricaTh,
        hoje,
      }),
    );
  }

  return {
    filtros: { data: dataReferencia, dataInicio: periodoInicio, dataSolicitada: data, safraInicio },
    kpis: {
      moagemReal: moagemDia,
      metaDiariaTotal,
      pctMoagemReal,
      canaPropria,
      pctPropria,
      canaFornecedor,
      pctFornecedor,
      previsao24h,
      produtividadeHistoricaTh: capacidade.produtividadeHistoricaTh,
      horasMaquinaDisponiveis: capacidade.horasMaquinaDisponiveis,
      capacidadeEstimada: capacidade.capacidadeEstimada,
      pctCapacidadeCota,
      margemDeficit,
      capacidadeInconsistente: capacidade.capacidadeInconsistente,
      diasHistoricosUsados: capacidade.diasHistoricosUsados,
      raioMedio: raioPeso > 0 ? money(raioW / raioPeso) : null,
      ...frotaKpi,
    },
    tiposColheita,
    indicadorPrincipal,
    total: totalRow,
    grupos,
    gruposTotal: {
      toneladas: money(gruposTotal || moagemDia),
      previsao24h,
    },
    rodape: {
      diasSafra,
      moagemAcumulada,
      grupoDestaque: featured?.label ?? null,
      diasColheitaGrupo: diasGrupo,
      mediaDiaGrupo,
      acumuladoGrupo,
    },
  };
}
