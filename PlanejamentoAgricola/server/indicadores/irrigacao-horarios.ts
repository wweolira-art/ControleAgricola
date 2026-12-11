import { oracleNumber, oracleText, withOracle } from "../oracle.js";

export type IrrigacaoHorarioDia = {
  codEquipamento: number;
  data: string;
  situacao: "Sem apontamento no dia" | "Intervalo de horário faltando" | "Apontado todo o dia";
  minutosTrabalhados: number;
  minutosParados: number;
  minutosFaltantes: number;
  minutosSobrepostos: number;
  intervalosFaltantes: string[];
  intervalosSobrepostos: string[];
  apontamentosSemHorario: number;
};

type Intervalo = { codEquipamento: number; data: string; inicio: string; termino: string; tipo: "trabalho" | "parada" };

function minuto(hora: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(hora.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h <= 24 && m < 60 && (h !== 24 || m === 0) ? h * 60 + m : null;
}

function diaSeguinte(data: string) {
  const date = new Date(`${data}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function hora(min: number) { return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`; }

function faixas(marcadores: Uint8Array, predicado: (valor: number) => boolean) {
  const intervalos: Array<{ texto: string; minutos: number }> = [];
  let inicio: number | null = null;
  for (let i = 0; i <= 1440; i++) {
    const ativo = i < 1440 && predicado(marcadores[i]);
    if (ativo && inicio === null) inicio = i;
    if (!ativo && inicio !== null) {
      intervalos.push({ texto: `${hora(inicio)}–${hora(i === 1440 ? 1439 : i)}`, minutos: i - inicio });
      inicio = null;
    }
  }
  return intervalos;
}

export function analisarHorariosIrrigacao(dataInicio: string, dataFim: string, equipamentos: number[], intervalos: Intervalo[]): IrrigacaoHorarioDia[] {
  const dias: string[] = [];
  for (let data = dataInicio; data <= dataFim; data = diaSeguinte(data)) dias.push(data);
  const grades = new Map<string, { minutos: Uint8Array; apontamentos: number; semHorario: number }>();
  for (const cod of equipamentos) for (const data of dias) grades.set(`${cod}|${data}`, { minutos: new Uint8Array(1440), apontamentos: 0, semHorario: 0 });

  for (const intervalo of intervalos) {
    const inicio = minuto(intervalo.inicio);
    const termino = minuto(intervalo.termino);
    const gradeOriginal = grades.get(`${intervalo.codEquipamento}|${intervalo.data}`);
    if (gradeOriginal) gradeOriginal.apontamentos++;
    if (inicio === null || termino === null || inicio === termino) {
      if (gradeOriginal) gradeOriginal.semHorario++;
      continue;
    }
    // 23:59 é o último minuto do dia; um apontamento que termina nele cobre
    // também esse minuto. Os demais términos seguem exclusivos para evitar
    // sobreposição artificial entre intervalos contíguos.
    const fim = termino < inicio || (termino === 0 && inicio > 0)
      ? termino + 1440 : termino === 1439 ? 1440 : termino;
    const bit = intervalo.tipo === "trabalho" ? 1 : 2;
    for (const [data, de, ate] of [[intervalo.data, inicio, Math.min(fim, 1440)], [diaSeguinte(intervalo.data), 0, fim - 1440]] as const) {
      const grade = grades.get(`${intervalo.codEquipamento}|${data}`);
      if (!grade || ate <= de) continue;
      grade.apontamentos++;
      for (let i = de; i < ate; i++) grade.minutos[i] |= bit;
    }
  }

  return equipamentos.flatMap((codEquipamento) => dias.map((data) => {
    const grade = grades.get(`${codEquipamento}|${data}`)!;
    let minutosTrabalhados = 0, minutosParados = 0, minutosSobrepostos = 0;
    for (const valor of grade.minutos) {
      if (valor & 1) minutosTrabalhados++;
      if (valor & 2) minutosParados++;
      if (valor === 3) minutosSobrepostos++;
    }
    const faltantes = faixas(grade.minutos, (v) => v === 0).filter((faixa) => faixa.minutos > 30);
    const minutosFaltantes = faltantes.reduce((total, faixa) => total + faixa.minutos, 0);
    return {
      codEquipamento, data,
      situacao: !grade.apontamentos ? "Sem apontamento no dia" : minutosFaltantes ? "Intervalo de horário faltando" : "Apontado todo o dia",
      minutosTrabalhados, minutosParados, minutosFaltantes, minutosSobrepostos,
      intervalosFaltantes: !grade.apontamentos
        ? ["00:00–11:59", "12:00–23:59"]
        : faltantes.map((faixa) => faixa.texto),
      intervalosSobrepostos: faixas(grade.minutos, (v) => v === 3).map((faixa) => faixa.texto),
      apontamentosSemHorario: grade.semHorario,
    };
  }));
}

export async function relatorioHorariosIrrigacao(dataInicio: string, dataFim: string, equipamentos: number[]): Promise<IrrigacaoHorarioDia[]> {
  const inicioDate = new Date(`${dataInicio}T00:00:00Z`);
  const fimDate = new Date(`${dataFim}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataInicio) || !/^\d{4}-\d{2}-\d{2}$/.test(dataFim)
      || !Number.isFinite(inicioDate.getTime()) || !Number.isFinite(fimDate.getTime())
      || dataInicio > dataFim || (fimDate.getTime() - inicioDate.getTime()) / 86400000 > 366
      || !equipamentos.length || equipamentos.length > 200
      || equipamentos.some((cod) => !Number.isSafeInteger(cod) || cod <= 0)) {
    throw new Error("Informe um período de até 367 dias e até 200 equipamentos válidos.");
  }
  const codigos = [...new Set(equipamentos)];
  const binds = Object.fromEntries(codigos.map((cod, i) => [`eq${i}`, cod]));
  const lista = codigos.map((_, i) => `:eq${i}`).join(",");
  const dataAnterior = new Date(inicioDate.getTime() - 86400000).toISOString().slice(0, 10);
  return withOracle(async (conn) => {
    const work = await conn.execute(
      `SELECT v.cod_equipamento, TO_CHAR(TRUNC(v.data), 'YYYY-MM-DD') AS dia,
              v.hora_inicio AS inicio, v.hora_termino AS termino
         FROM agricola.vw_apontamentoirrigacao v
        WHERE v.data >= TO_DATE(:dataAnterior, 'YYYY-MM-DD')
          AND v.data < TO_DATE(:dataFim, 'YYYY-MM-DD') + 1
          AND v.cod_equipamento IN (${lista})`,
      { ...binds, dataAnterior, dataFim },
    );
    const stops = await conn.execute(
      `SELECT a.cod_insumo AS cod_equipamento, TO_CHAR(TRUNC(b.data_apontamento), 'YYYY-MM-DD') AS dia,
              a.inicio, a.termino
         FROM agricola.irrigacaomotivoparada a
         JOIN agricola.apontamento b
           ON b.cod_grupoempresa = a.cod_grupoempresa AND b.cod_empresa = a.cod_empresa
          AND b.cod_filial = a.cod_filial AND b.ano_apontamento = a.ano_apontamento
          AND b.nr_apontamento = a.nr_apontamento
        WHERE b.tipo_apontamento = 'I'
          AND b.data_apontamento >= TO_DATE(:dataAnterior, 'YYYY-MM-DD')
          AND b.data_apontamento < TO_DATE(:dataFim, 'YYYY-MM-DD') + 1
          AND a.cod_insumo IN (${lista})`,
      { ...binds, dataAnterior, dataFim },
    );
    const converter = (rows: unknown[], tipo: Intervalo["tipo"]): Intervalo[] => (rows as Record<string, unknown>[]).map((raw) => ({
      codEquipamento: oracleNumber(raw, "cod_equipamento", "COD_EQUIPAMENTO") ?? 0,
      data: oracleText(raw, "dia", "DIA"),
      inicio: oracleText(raw, "inicio", "INICIO"),
      termino: oracleText(raw, "termino", "TERMINO"),
      tipo,
    }));
    return analisarHorariosIrrigacao(dataInicio, dataFim, codigos, [
      ...converter(work.rows ?? [], "trabalho"), ...converter(stops.rows ?? [], "parada"),
    ]);
  });
}
