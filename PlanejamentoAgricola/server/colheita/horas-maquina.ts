import { oracleNumber, oracleText, withOracle } from "../oracle.js";
import { parsePeriodoOpcional, toNumber } from "./ords-common.js";
import { listarHorasMaquinaLocais, type HorasMaquinaLocalRow } from "./horas-maquina-store.js";

const DEFAULT_ORDS_URL =
  "https://g58645a2c384a96-bd1.adb.sa-saopaulo-1.oraclecloudapps.com/ords/admin/horasmotorelevador/";

export function horasMaquinaOrdsUrl() {
  const fromEnv = process.env.ORDS_HORAS_MAQUINA_URL?.trim() || process.env.HORAS_MAQUINA_ORDS_URL?.trim();
  return (fromEnv || DEFAULT_ORDS_URL).replace(/\/?$/, "/");
}

function codGrupoEmpresa() {
  return Number(process.env.COD_GRUPOEMPRESA || 1);
}

export async function listarTiposHorasMaquina() {
  return withOracle(async (conn) => {
    const result = await conn.execute(
      `SELECT DISTINCT ht.cod_tipoequipamento,
              NVL(TRIM(te.descricaotipoequipamento), 'Tipo ' || ht.cod_tipoequipamento) AS label
         FROM automotivo.historico_tipoequipamento ht
         JOIN automotivo.equipamento e ON e.cod_equipamento = ht.cod_equipamento
         LEFT JOIN automotivo.tipoequipamento te ON te.cod_tipoequipamento = ht.cod_tipoequipamento
        WHERE e.cod_grupoempresa = :codGrupo
        ORDER BY label`,
      { codGrupo: codGrupoEmpresa() },
    );
    return ((result.rows ?? []) as Record<string, unknown>[])
      .map((row) => ({ codTipoEquipamento: oracleNumber(row, "cod_tipoequipamento"), label: oracleText(row, "label") }))
      .filter((row): row is { codTipoEquipamento: number; label: string } => row.codTipoEquipamento != null);
  });
}

export interface HorasMaquinaRow {
  id: number | null;
  codEquipamento: number | null;
  data: string | null;
  horaMotor: number | null;
  horasElevador: number | null;
  horasMotorRodadas?: number | null;
  horasElevadorRodadas?: number | null;
  turno: string | null;
  codTipoEquipamento?: number | null;
  tipoDescricao?: string | null;
}

export function mapHorasMaquinaLocal(row: HorasMaquinaLocalRow): HorasMaquinaRow {
  return {
    id: row.id,
    codEquipamento: row.cod_equipamento,
    data: row.data,
    horaMotor: row.hora_motor,
    horasElevador: row.horas_elevador,
    horasMotorRodadas: row.horas_motor_rodadas,
    horasElevadorRodadas: row.horas_elevador_rodadas,
    turno: row.turno,
  };
}

function matchBusca(row: HorasMaquinaRow, busca: string | null) {
  if (!busca) return true;
  const q = busca.toLowerCase();
  const blob = [row.id, row.codEquipamento, row.turno, row.horaMotor, row.horasElevador]
    .filter((v) => v != null && v !== "")
    .join(" ")
    .toLowerCase();
  return blob.includes(q);
}

async function loadTiposPorEquipamento(codigos: number[]) {
  const map = new Map<number, { codTipoEquipamento: number | null; tipoDescricao: string | null }>();
  const unique = [...new Set(codigos)].filter((n) => Number.isFinite(n));
  if (!unique.length) return map;

  const CHUNK = 400;
  await withOracle(async (conn) => {
    for (let offset = 0; offset < unique.length; offset += CHUNK) {
      const slice = unique.slice(offset, offset + CHUNK);
      const binds: Record<string, number> = { codGrupo: codGrupoEmpresa() };
      const placeholders: string[] = [];
      slice.forEach((cod, i) => {
        const key = `c${i}`;
        binds[key] = cod;
        placeholders.push(`:${key}`);
      });

      const result = await conn.execute(
        `SELECT e.cod_equipamento,
                ht.cod_tipoequipamento,
                te.descricaotipoequipamento
           FROM automotivo.equipamento e
           LEFT JOIN automotivo.historico_tipoequipamento ht
             ON ht.cod_equipamento = e.cod_equipamento
            AND ht.data_fim IS NULL
           LEFT JOIN automotivo.tipoequipamento te
             ON te.cod_tipoequipamento = ht.cod_tipoequipamento
          WHERE e.cod_grupoempresa = :codGrupo
            AND e.cod_equipamento IN (${placeholders.join(", ")})`,
        binds,
      );

      for (const row of (result.rows ?? []) as Record<string, unknown>[]) {
        const cod = oracleNumber(row, "cod_equipamento", "COD_EQUIPAMENTO");
        if (cod == null || map.has(cod)) continue;
        map.set(cod, {
          codTipoEquipamento: oracleNumber(row, "cod_tipoequipamento", "COD_TIPOEQUIPAMENTO"),
          tipoDescricao: oracleText(row, "descricaotipoequipamento", "DESCRICAOTIPEQUIPAMENTO"),
        });
      }
    }
  });

  return map;
}

export async function listarHorasMaquina(filtros: {
  busca?: string | null;
  dataInicio?: string | null;
  dataFim?: string | null;
  equipamento?: string | null;
  codTipoEquipamento?: number | null;
  limit?: number | null;
} = {}) {
  const busca = filtros.busca?.trim() || null;
  const { dataInicio, dataFim } = parsePeriodoOpcional(filtros);
  const equipamento = filtros.equipamento?.trim() || null;
  const codTipoFiltro =
    filtros.codTipoEquipamento != null && Number.isFinite(Number(filtros.codTipoEquipamento))
      ? Number(filtros.codTipoEquipamento)
      : null;
  const userLimit = toNumber(filtros.limit);
  const maxRows = userLimit != null && userLimit > 0 ? userLimit : Number.MAX_SAFE_INTEGER;

  let dados = listarHorasMaquinaLocais({ dataInicio, dataFim, equipamento })
    .map(mapHorasMaquinaLocal)
    .filter((row) => matchBusca(row, busca));

  const codigos = dados
    .map((r) => r.codEquipamento)
    .filter((v): v is number => v != null && Number.isFinite(v));
  const tipoMap = await loadTiposPorEquipamento(codigos).catch(
    ()=>new Map<number,{codTipoEquipamento:number|null;tipoDescricao:string|null}>(),
  );

  dados = dados.map((row) => {
    const tipo = row.codEquipamento != null ? tipoMap.get(row.codEquipamento) : undefined;
    return {
      ...row,
      codTipoEquipamento: tipo?.codTipoEquipamento ?? null,
      tipoDescricao: tipo?.tipoDescricao ?? null,
    };
  });

  const tiposMap = new Map<number, string>();
  for (const row of dados) {
    if (row.codTipoEquipamento == null) continue;
    if (!tiposMap.has(row.codTipoEquipamento)) {
      tiposMap.set(
        row.codTipoEquipamento,
        row.tipoDescricao?.trim() || `Tipo ${row.codTipoEquipamento}`,
      );
    }
  }
  const tipos = [...tiposMap.entries()]
    .map(([codTipoEquipamento, label]) => ({ codTipoEquipamento, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));

  if (codTipoFiltro != null) {
    dados = dados.filter((row) => row.codTipoEquipamento === codTipoFiltro);
  }

  dados = dados.sort((a, b) => {
    const da = String(a.data || "");
    const db = String(b.data || "");
    if (da !== db) return db.localeCompare(da);
    return (a.codEquipamento || 0) - (b.codEquipamento || 0);
  });

  const totalFiltrado = dados.length;
  dados = dados.slice(0, maxRows);

  const equipamentos = new Set(dados.map((r) => r.codEquipamento).filter((v) => v != null));

  return {
    filtros: {
      busca,
      dataInicio,
      dataFim,
      equipamento,
      codTipoEquipamento: codTipoFiltro,
      tipos,
      limit: maxRows,
    },
    resumo: {
      totalLinhas: dados.length,
      paginasOrds: 0,
      qtdEquipamentos: equipamentos.size,
      truncado: totalFiltrado > dados.length,
    },
    dados,
  };
}
