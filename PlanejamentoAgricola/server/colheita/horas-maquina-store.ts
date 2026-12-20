import { db } from "../db.js";
import { diaUtcFromIso, fetchOrdsPage, ORDS_PAGE_SIZE, parseDataDia, toNumber } from "./ords-common.js";

export type HorasMaquinaLocalRow = {
  id: number;
  cod_equipamento: number | null;
  data: string | null;
  data_iso: string | null;
  hora_motor: number | null;
  horas_elevador: number | null;
  horas_motor_rodadas: number | null;
  horas_elevador_rodadas: number | null;
  turno: string | null;
};

const CAMPOS = "id, cod_equipamento, data, data_iso, hora_motor, horas_elevador, horas_motor_rodadas, horas_elevador_rodadas, turno";

function normalizar(raw: Record<string, unknown>): HorasMaquinaLocalRow | null {
  const id = toNumber(raw.id);
  if (id == null || !Number.isSafeInteger(id) || id <= 0) return null;
  const data = raw.data == null ? null : String(raw.data);
  return {
    id,
    cod_equipamento: toNumber(raw.cod_equipamento),
    data,
    data_iso: diaUtcFromIso(data),
    hora_motor: toNumber(raw.hora_motor),
    horas_elevador: toNumber(raw.horas_elevador),
    horas_motor_rodadas: toNumber(raw.horas_motor_rodadas),
    horas_elevador_rodadas: toNumber(raw.horas_elevador_rodadas),
    turno: raw.turno == null ? null : String(raw.turno).trim(),
  };
}

export function listarHorasMaquinaLocais(filtros: { dataInicio?: string | null; dataFim?: string | null; equipamento?: string | null }) {
  const clausulas: string[] = [];
  const binds: Record<string, string | number> = {};
  if (filtros.dataInicio) { clausulas.push("data_iso >= @dataInicio"); binds.dataInicio = filtros.dataInicio; }
  if (filtros.dataFim) { clausulas.push("data_iso <= @dataFim"); binds.dataFim = filtros.dataFim; }
  if (filtros.equipamento) {
    const cod = Number(filtros.equipamento);
    if (!Number.isSafeInteger(cod)) return [];
    clausulas.push("cod_equipamento = @equipamento"); binds.equipamento = cod;
  }
  const where = clausulas.length ? `WHERE ${clausulas.join(" AND ")}` : "";
  return db.prepare(`SELECT ${CAMPOS} FROM horas_maquina_local ${where} ORDER BY data_iso DESC, cod_equipamento, id`).all(binds) as HorasMaquinaLocalRow[];
}

export function listarHorasMaquinaAntesLocal(data: string, equipamentos: number[]) {
  const codigos = [...new Set(equipamentos.filter((cod) => Number.isSafeInteger(cod) && cod > 0))];
  if (!codigos.length) return [];
  const placeholders = codigos.map(() => "?").join(",");
  return db.prepare(`SELECT ${CAMPOS} FROM horas_maquina_local
    WHERE data_iso <= ? AND cod_equipamento IN (${placeholders})
    ORDER BY data_iso DESC, turno DESC, id DESC`).all(data, ...codigos) as HorasMaquinaLocalRow[];
}

export function salvarHorasMaquinaLocal(raw: Record<string, unknown>) {
  const row = normalizar(raw);
  if (!row) throw new Error("A ORDS não retornou um identificador válido para o lançamento de horas.");
  db.prepare(`INSERT INTO horas_maquina_local (${CAMPOS}, origem, atualizado_em)
    VALUES (@id, @cod_equipamento, @data, @data_iso, @hora_motor, @horas_elevador,
      @horas_motor_rodadas, @horas_elevador_rodadas, @turno, 'local', @atualizado_em)
    ON CONFLICT(id) DO UPDATE SET cod_equipamento=excluded.cod_equipamento,
      data=excluded.data, data_iso=excluded.data_iso, hora_motor=excluded.hora_motor,
      horas_elevador=excluded.horas_elevador, horas_motor_rodadas=excluded.horas_motor_rodadas,
      horas_elevador_rodadas=excluded.horas_elevador_rodadas, turno=excluded.turno,
      origem='local', atualizado_em=excluded.atualizado_em`)
    .run({ ...row, atualizado_em: new Date().toISOString() });
}

export function excluirHorasMaquinaLocal(id: number) {
  return db.transaction(()=>{
    const row=db.prepare(`SELECT id,data_iso,turno,cod_equipamento FROM horas_maquina_local WHERE id=?`).get(id) as
      {id:number;data_iso:string|null;turno:string|null;cod_equipamento:number|null}|undefined;
    if(!row) throw Object.assign(new Error("Lançamento local não encontrado."),{status:404});
    registrarExclusao(row);
    db.prepare("DELETE FROM horas_maquina_local WHERE id=?").run(id);
  })();
}

function registrarExclusao(row:{id:number;data_iso:string|null;turno:string|null;cod_equipamento:number|null}) {
  db.prepare(`INSERT OR REPLACE INTO horas_maquina_exclusoes_locais
    (id,data_iso,turno,cod_equipamento) VALUES (@id,@data_iso,@turno,@cod_equipamento)`).run(row);
}

/** Grava no SQLite. IDs negativos são reservados aos lançamentos criados localmente. */
export function salvarHorasMaquinaSomenteLocal(payload:Record<string,unknown>, idSolicitado?:number|null) {
  const data=String(payload.data??"").slice(0,10);
  const turno=String(payload.turno??"").trim().toUpperCase();
  const cod=toNumber(payload.cod_equipamento);
  if(!parseDataDia(data) ||
    !["A","B"].includes(turno) || cod==null || !Number.isSafeInteger(cod) || cod<=0)
    throw Object.assign(new Error("Informe data, turno e equipamento válidos."),{status:400});
  return db.transaction(()=>{
    type Chave={id:number;data_iso:string|null;turno:string|null;cod_equipamento:number|null};
    const porChave=db.prepare(`SELECT id,data_iso,turno,cod_equipamento FROM horas_maquina_local
      WHERE data_iso=? AND UPPER(TRIM(turno))=? AND cod_equipamento=?
      ORDER BY (origem='local') DESC,id DESC LIMIT 1`).get(data,turno,cod) as Chave|undefined;
    const anterior=idSolicitado!=null
      ? db.prepare("SELECT id,data_iso,turno,cod_equipamento FROM horas_maquina_local WHERE id=?").get(idSolicitado) as Chave|undefined
      : porChave;
    if(idSolicitado!=null && !anterior) throw Object.assign(new Error("Lançamento local não encontrado."),{status:404});
    if(porChave && anterior && porChave.id!==anterior.id)
      throw Object.assign(new Error("Já existe lançamento para esse equipamento, data e turno."),{status:409});
    if(anterior && (anterior.data_iso!==data || anterior.turno?.toUpperCase()!==turno || anterior.cod_equipamento!==cod))
      registrarExclusao(anterior);
    const id=anterior?.id??(db.prepare(`SELECT MIN(0,COALESCE(MIN(id),0))-1 id FROM (
      SELECT id FROM horas_maquina_local UNION ALL SELECT id FROM horas_maquina_exclusoes_locais)`).get() as {id:number}).id;
    const row={id,cod_equipamento:cod,data:String(payload.data),data_iso:data,turno,
      hora_motor:toNumber(payload.hora_motor),horas_elevador:toNumber(payload.horas_elevador),
      horas_motor_rodadas:toNumber(payload.horas_motor_rodadas),
      horas_elevador_rodadas:toNumber(payload.horas_elevador_rodadas),atualizado_em:new Date().toISOString()};
    db.prepare(`INSERT INTO horas_maquina_local (${CAMPOS},origem,atualizado_em)
      VALUES (@id,@cod_equipamento,@data,@data_iso,@hora_motor,@horas_elevador,@horas_motor_rodadas,
        @horas_elevador_rodadas,@turno,'local',@atualizado_em)
      ON CONFLICT(id) DO UPDATE SET cod_equipamento=excluded.cod_equipamento,data=excluded.data,
        data_iso=excluded.data_iso,turno=excluded.turno,hora_motor=excluded.hora_motor,
        horas_elevador=excluded.horas_elevador,horas_motor_rodadas=excluded.horas_motor_rodadas,
        horas_elevador_rodadas=excluded.horas_elevador_rodadas,origem='local',atualizado_em=excluded.atualizado_em`).run(row);
    db.prepare(`DELETE FROM horas_maquina_exclusoes_locais WHERE data_iso=? AND UPPER(TRIM(turno))=? AND cod_equipamento=?`)
      .run(data,turno,cod);
    return {id,acao:anterior?"update":"create"};
  })();
}

/** Lê todas as páginas ORDS em uma tabela temporária; só troca a cópia após leitura completa. */
export async function sincronizarHorasMaquinaLocal(baseUrl: string) {
  db.exec(`CREATE TEMP TABLE IF NOT EXISTS horas_maquina_import_stage (
    id INTEGER PRIMARY KEY, cod_equipamento INTEGER, data TEXT, data_iso TEXT,
    hora_motor REAL, horas_elevador REAL, horas_motor_rodadas REAL,
    horas_elevador_rodadas REAL, turno TEXT
  ); DELETE FROM horas_maquina_import_stage;`);
  const insert = db.prepare(`INSERT OR REPLACE INTO horas_maquina_import_stage (${CAMPOS})
    VALUES (@id, @cod_equipamento, @data, @data_iso, @hora_motor, @horas_elevador,
      @horas_motor_rodadas, @horas_elevador_rodadas, @turno)`);
  let paginasOrds = 0;
  let offset = 0;
  let final = false;
  while (!final) {
    const offsets = Array.from({ length: 4 }, (_, i) => offset + i * ORDS_PAGE_SIZE);
    const paginas = await Promise.all(offsets.map((n) => fetchOrdsPage(`${baseUrl}?offset=${n}&limit=${ORDS_PAGE_SIZE}`)));
    db.transaction(() => {
      for (const pagina of paginas) {
        const items = Array.isArray(pagina.items) ? pagina.items : [];
        if (!items.length && pagina.hasMore) throw new Error("A ORDS retornou uma página vazia antes do fim; a cópia local foi mantida.");
        for (const item of items) {
          const row = normalizar(item);
          if (row) insert.run(row);
        }
        paginasOrds++;
        if (!pagina.hasMore) break;
      }
    })();
    final = paginas.some((pagina) => !pagina.hasMore);
    offset += 4 * ORDS_PAGE_SIZE;
  }
  const importados = (db.prepare("SELECT COUNT(*) AS n FROM horas_maquina_import_stage").get() as { n: number }).n;
  if (!importados) throw new Error("A ORDS não retornou lançamentos válidos; a cópia local foi mantida.");
  db.transaction(() => {
    db.prepare("DELETE FROM horas_maquina_local WHERE origem = 'ords'").run();
    db.exec(`INSERT OR IGNORE INTO horas_maquina_local (${CAMPOS}, origem, atualizado_em)
      SELECT ${CAMPOS}, 'ords', datetime('now') FROM horas_maquina_import_stage s
      WHERE NOT EXISTS (SELECT 1 FROM horas_maquina_local l WHERE l.origem='local'
        AND l.data_iso=s.data_iso AND UPPER(TRIM(l.turno))=UPPER(TRIM(s.turno)) AND l.cod_equipamento=s.cod_equipamento)
      AND NOT EXISTS (SELECT 1 FROM horas_maquina_exclusoes_locais e WHERE e.id=s.id
        OR (e.data_iso=s.data_iso AND UPPER(TRIM(e.turno))=UPPER(TRIM(s.turno)) AND e.cod_equipamento=s.cod_equipamento));
      DELETE FROM horas_maquina_import_stage;`);
  })();
  return { importados, paginasOrds };
}
