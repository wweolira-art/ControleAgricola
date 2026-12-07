import type { Express, Request, Response, NextFunction } from "express";
import { db } from "./db.js";
import { readBearerToken, verifySessionToken } from "./auth.js";
import { canAccessPermission, canEditPermission, siteGroupPermissionKey } from "./permissions.js";
import { withOracle } from "./oracle.js";

const base = "nativeTab:indicadores:controle-multas";
function gate(req: Request, res: Response, next: NextFunction) {
  const user = verifySessionToken(readBearerToken(req.headers.authorization));
  if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
  const permissions = user.permissions ?? [];
  if (!permissions.length || permissions.includes("admin")) return next();
  const group = db.prepare("SELECT id FROM external_site_groups WHERE native_key='indicadores' LIMIT 1").get() as { id: number } | undefined;
  const groupKey = group ? siteGroupPermissionKey(group.id) : "";
  const keys = db.prepare("SELECT permission_key FROM user_permissions WHERE user_id=? AND permission_key LIKE 'nativeTab:indicadores:%'").all(user.id) as { permission_key: string }[];
  const scoped = keys.some(k => !k.permission_key.endsWith(":edit"));
  if (!canAccessPermission(permissions, base) && !(groupKey && !scoped && canAccessPermission(permissions, groupKey))) return res.status(403).json({ error: "Sem acesso ao Controle de Multas." });
  if (req.method !== "GET" && !canEditPermission(permissions, base) && !(groupKey && !scoped && canEditPermission(permissions, groupKey))) return res.status(403).json({ error: "Acesso somente para consulta." });
  next();
}

export function registerMultasRoutes(app: Express) {
  db.exec(`CREATE TABLE IF NOT EXISTS multas (id INTEGER PRIMARY KEY, data TEXT NOT NULL, hora TEXT NOT NULL DEFAULT '', infracao TEXT NOT NULL, gravidade TEXT NOT NULL DEFAULT '', pontos REAL NOT NULL DEFAULT 0, valor REAL NOT NULL DEFAULT 0, matricula TEXT NOT NULL DEFAULT '', motorista TEXT NOT NULL DEFAULT '', veiculo TEXT NOT NULL DEFAULT '', vencimento TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Pendente')`);
  db.exec(`CREATE TABLE IF NOT EXISTS multas_infracoes (id INTEGER PRIMARY KEY, artigo TEXT NOT NULL, nome TEXT NOT NULL, valor REAL NOT NULL DEFAULT 0, gravidade TEXT NOT NULL DEFAULT '', pontos INTEGER NOT NULL DEFAULT 0, suspende TEXT NOT NULL DEFAULT '')`);
  db.exec(`CREATE TABLE IF NOT EXISTS multas_funcionarios (id INTEGER PRIMARY KEY, matricula TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, cpf TEXT NOT NULL DEFAULT '', empresa TEXT NOT NULL DEFAULT '', cargo TEXT NOT NULL DEFAULT '')`);
  const colunas = db.prepare("PRAGMA table_info(multas)").all() as {name:string}[];
  if (!colunas.some(c => c.name === "oracle_numero")) db.exec("ALTER TABLE multas ADD COLUMN oracle_numero TEXT NOT NULL DEFAULT ''");
  if (!colunas.some(c => c.name === "infracao_codigo")) db.exec("ALTER TABLE multas ADD COLUMN infracao_codigo TEXT NOT NULL DEFAULT ''");
  const buscarMultas = `SELECT m.*, COALESCE((SELECT c.nome FROM multas_infracoes c WHERE m.infracao_codigo<>'' AND TRIM(c.artigo)=m.infracao_codigo COLLATE NOCASE ORDER BY c.id LIMIT 1), m.infracao) AS infracao FROM multas m`;
  const path = "/api/indicadores/controle-multas";
  app.use(path, gate);
  app.get(path, async (_req, res) => {
    const rows = db.prepare(`${buscarMultas} ORDER BY m.data DESC, m.id DESC`).all() as Array<Record<string, unknown>>;
    const ids = [...new Set(rows.map(r => String(r.oracle_numero ?? "")).filter(v => /^D:\d+$/.test(v)).map(v => Number(v.slice(2))))];
    const financeiros = new Map<number, {status:string; data:string | null}>();
    let falha = false;
    if (ids.length) try {
      await withOracle(async conn => {
        for (let offset = 0; offset < ids.length; offset += 500) {
          const binds: Record<string, number> = {};
          const placeholders = ids.slice(offset, offset + 500).map((id, i) => { binds[`id${i}`] = id; return `:id${i}`; });
          const result = await conn.execute(`SELECT d.ID_DEBVEICULO, COUNT(p.DOCUMENTO) AS TITULOS, SUM(CASE WHEN p.CONFIRMAPAGAMENTO='S' AND p.DATAPGTO IS NOT NULL THEN 1 ELSE 0 END) AS PAGOS, MAX(TO_CHAR(p.DATAPGTO,'YYYY-MM-DD')) AS DATA_PAGAMENTO FROM AUTOMOTIVO.DEBITOS_VEICULO d JOIN AUTOMOTIVO.TIPO_DEBITOS_VEICULO t ON t.ID_TPDEBIVEIC=d.ID_TPDEBIVEIC LEFT JOIN FINANCEIRO.PARCELASCONTASPAGAR p ON p.COD_GRUPOEMPRESA=d.COD_GRUPOEMPRESA AND p.COD_EMPRESA=d.COD_EMPRESA AND p.COD_FILIAL=d.COD_FILIAL AND p.COD_TIPOCONTASPAGAR=t.COD_TIPOCONTASPAGAR AND p.COD_FORNECEDOR=d.COD_FORNECEDOR AND p.DOCUMENTO=d.DOCUMENTO AND p.PARCELA=d.PARCELA AND p.PAGARRECEBER='P' AND NVL(p.PROVISAO,'N')='N' AND NVL(p.COD_SITUACAO,1) NOT IN (9,32) WHERE d.ID_TPDEBIVEIC=7 AND d.ID_DEBVEICULO IN (${placeholders.join(",")}) GROUP BY d.ID_DEBVEICULO`, binds);
          for (const item of (result.rows ?? []) as Record<string, unknown>[]) {
            const total = Number(item.TITULOS), pagos = Number(item.PAGOS);
            financeiros.set(Number(item.ID_DEBVEICULO), {status:total !== 1 ? (total ? "Título financeiro ambíguo" : "Título financeiro não encontrado") : pagos === 1 ? "Paga" : "Pendente", data:typeof item.DATA_PAGAMENTO === "string" && total === 1 && pagos === 1 ? item.DATA_PAGAMENTO : null});
          }
        }
      });
    } catch { falha = true; }
    return res.json(rows.map(row => { const match = /^D:(\d+)$/.exec(String(row.oracle_numero ?? "")); const info = match ? financeiros.get(Number(match[1])) : null; return {...row, status_financeiro: match ? (falha ? "Oracle indisponível" : info?.status ?? "Débito não encontrado") : null, data_pagamento_financeiro:info?.data ?? null}; }));
  });
  app.get(`${path}/oracle`, async (req, res) => {
    const equipamento = String(req.query.equipamento ?? "").trim();
    if (!/^\d{1,12}$/.test(equipamento)) return res.status(400).json({error:"Informe o código numérico do equipamento."});
    try {
      const result = await withOracle(c => c.execute(`SELECT TO_CHAR(d.ID_DEBVEICULO) AS ID_DEBITO, d.COD_EQUIPAMENTO, TO_CHAR(d.DT_LANCAMENTO,'YYYY-MM-DD') AS DATA_LANCAMENTO, TO_CHAR(d.DT_VENCIMENTO,'YYYY-MM-DD') AS VENCIMENTO, d.VALOR, d.SITUACAO, d.PARCELA, d.COD_FORNECEDOR, d.OPCAO_PAGAMENTO, d.NUMERO_INTEGRACAO, d.DOCUMENTO FROM AUTOMOTIVO.DEBITOS_VEICULO d WHERE d.COD_EQUIPAMENTO=:equipamento AND d.ID_TPDEBIVEIC=7 ORDER BY d.DT_VENCIMENTO DESC, d.ID_DEBVEICULO DESC`, {equipamento:Number(equipamento)}));
      return res.json(result.rows ?? []);
    } catch (e) { return res.status(503).json({error:`Não foi possível consultar multas no Oracle: ${e instanceof Error ? e.message : "erro de conexão"}`}); }
  });
  app.get(`${path}/infracoes`, (_req, res) => res.json(db.prepare("SELECT * FROM multas_infracoes ORDER BY nome, artigo").all()));
  app.get(`${path}/funcionarios`, (_req, res) => res.json(db.prepare("SELECT * FROM multas_funcionarios ORDER BY nome, matricula").all()));
  const saveFuncionario = (req: Request, res: Response) => {
    const b = req.body ?? {};
    const texto = (v: unknown) => String(v ?? "").trim().slice(0, 200);
    const matricula = texto(b.matricula), nome = texto(b.nome), cpf = texto(b.cpf), empresa = texto(b.empresa), cargo = texto(b.cargo);
    if (!matricula || !nome) return res.status(400).json({ error: "Informe a matrícula e o nome do funcionário." });
    const params = [matricula, nome, cpf, empresa, cargo];
    const id = req.params.id ? Number(req.params.id) : null;
    if (id !== null && (!Number.isInteger(id) || id <= 0)) return res.status(400).json({ error: "Funcionário inválido." });
    const existente = db.prepare("SELECT id FROM multas_funcionarios WHERE matricula = ? AND id != ?").get(matricula, id ?? 0);
    if (existente) return res.status(409).json({ error: "Já existe um funcionário com essa matrícula." });
    if (id !== null) {
      const result = db.prepare("UPDATE multas_funcionarios SET matricula=?,nome=?,cpf=?,empresa=?,cargo=? WHERE id=?").run(...params, id);
      if (!result.changes) return res.status(404).json({ error: "Funcionário não encontrado." });
      return res.json(db.prepare("SELECT * FROM multas_funcionarios WHERE id=?").get(id));
    }
    const result = db.prepare("INSERT INTO multas_funcionarios(matricula,nome,cpf,empresa,cargo) VALUES(?,?,?,?,?)").run(...params);
    return res.status(201).json(db.prepare("SELECT * FROM multas_funcionarios WHERE id=?").get(result.lastInsertRowid));
  };
  app.post(`${path}/funcionarios`, saveFuncionario);
  app.put(`${path}/funcionarios/:id`, saveFuncionario);
  const saveInfracao = (req: Request, res: Response) => {
    const b = req.body ?? {}, artigo = String(b.artigo ?? "").trim().slice(0,100), nome = String(b.nome ?? "").trim().slice(0,500), valor = Number(b.valor), pontos = Number(b.pontos);
    if (!artigo || !nome || !Number.isFinite(valor) || valor < 0 || !Number.isInteger(pontos) || pontos < 0 || !["", "Leve", "Média", "Grave", "Gravíssima"].includes(b.gravidade) || !["", "Sim", "Não"].includes(b.suspende)) return res.status(400).json({ error: "Confira os dados da infração." });
    const params = [artigo,nome,valor,b.gravidade,pontos,b.suspende];
    const id = req.params.id ? Number(req.params.id) : null;
    if (id !== null && (!Number.isInteger(id) || id <= 0)) return res.status(400).json({error:"Infração inválida."});
    if (db.prepare("SELECT 1 FROM multas_infracoes WHERE TRIM(artigo)=? COLLATE NOCASE AND id<>? LIMIT 1").get(artigo,id ?? 0)) return res.status(409).json({error:"Já existe uma infração com esse código."});
    if (req.params.id) {
      const atual = db.prepare("SELECT artigo FROM multas_infracoes WHERE id=?").get(id) as {artigo:string} | undefined;
      if (!atual) return res.status(404).json({ error: "Infração não encontrada." });
      const codigoAnterior = atual.artigo.trim();
      if (codigoAnterior.toLowerCase() !== artigo.toLowerCase() && db.prepare("SELECT 1 FROM multas_infracoes WHERE TRIM(artigo)=? COLLATE NOCASE AND id<>? LIMIT 1").get(codigoAnterior,id) && db.prepare("SELECT 1 FROM multas WHERE infracao_codigo=? COLLATE NOCASE LIMIT 1").get(codigoAnterior)) return res.status(409).json({error:"Existem códigos duplicados com lançamentos vinculados; regularize o cadastro antes de alterar o código."});
      db.transaction(() => {
        db.prepare("UPDATE multas_infracoes SET artigo=?,nome=?,valor=?,gravidade=?,pontos=?,suspende=? WHERE id=?").run(...params,id);
        if (codigoAnterior !== artigo) db.prepare("UPDATE multas SET infracao_codigo=? WHERE infracao_codigo=? COLLATE NOCASE").run(artigo,codigoAnterior);
      })();
      return res.json(db.prepare("SELECT * FROM multas_infracoes WHERE id=?").get(id));
    }
    const result = db.prepare("INSERT INTO multas_infracoes(artigo,nome,valor,gravidade,pontos,suspende) VALUES(?,?,?,?,?,?)").run(...params);
    return res.status(201).json(db.prepare("SELECT * FROM multas_infracoes WHERE id=?").get(result.lastInsertRowid));
  };
  app.post(`${path}/infracoes`, saveInfracao);
  app.put(`${path}/infracoes/:id`, saveInfracao);
  const save = async (req: Request, res: Response) => {
    const b = req.body ?? {};
    const validDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0,10) === v;
    const data = String(b.data ?? ""), vencimento = String(b.vencimento ?? ""), hora = String(b.hora ?? "");
    const pontos = Number(b.pontos), valor = Number(b.valor);
    const infracao = String(b.infracao ?? "").trim();
    const codigo = String(b.infracao_codigo ?? "").trim().slice(0,100);
    if (codigo) {
      const cadastradas = db.prepare("SELECT artigo FROM multas_infracoes WHERE TRIM(artigo)=? COLLATE NOCASE LIMIT 2").all(codigo) as {artigo:string}[];
      if (cadastradas.length !== 1) return res.status(400).json({error:cadastradas.length ? "Há mais de uma infração com esse código. Corrija o cadastro." : "Código da infração não encontrado no cadastro."});
    }
    if (!validDate(data) || (vencimento && !validDate(vencimento)) || (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) || !Number.isFinite(valor) || valor < 0 || !Number.isInteger(pontos) || pontos < 0 || !["Pendente", "Recorrendo", "Paga", "Cancelada"].includes(b.status)) return res.status(400).json({ error: "Confira data, horário, pontos, valor e status." });
    const text = (v: unknown) => String(v ?? "").trim().slice(0, 500);
    const oracleNumero = text(b.oracle_numero);
    if (oracleNumero && !/^\d{1,12}$/.test(text(b.veiculo))) return res.status(400).json({error:"O vínculo com o Oracle exige o código numérico do equipamento."});
    if (oracleNumero) {
      const duplicada = db.prepare("SELECT id FROM multas WHERE oracle_numero=? AND id<>?").get(oracleNumero, Number(req.params.id) || 0);
      if (duplicada) return res.status(409).json({error:"Esta multa do Oracle já está vinculada a outro lançamento."});
      if (!/^D:\d+$/.test(oracleNumero)) return res.status(400).json({error:"Selecione novamente o débito do Oracle para validar o vínculo."});
      try {
        const conferida = await withOracle(c => c.execute("SELECT ID_DEBVEICULO FROM AUTOMOTIVO.DEBITOS_VEICULO WHERE ID_DEBVEICULO=:id AND COD_EQUIPAMENTO=:equipamento AND ID_TPDEBIVEIC=7", {id:Number(oracleNumero.slice(2)),equipamento:Number(text(b.veiculo))}));
        if (!conferida.rows?.length) return res.status(400).json({error:"A multa vinculada não foi encontrada para este equipamento no Oracle."});
      } catch { return res.status(503).json({error:"Não foi possível conferir o vínculo com o Oracle. Tente novamente."}); }
    }
    const params = [data, hora, codigo ? "" : infracao.slice(0,500), codigo, text(b.gravidade), pontos, valor, text(b.matricula), text(b.motorista), text(b.veiculo), vencimento, b.status, oracleNumero];
    if (req.params.id) {
      const id = Number(req.params.id);
      const result = db.prepare("UPDATE multas SET data=?,hora=?,infracao=?,infracao_codigo=?,gravidade=?,pontos=?,valor=?,matricula=?,motorista=?,veiculo=?,vencimento=?,status=?,oracle_numero=? WHERE id=?").run(...params, id);
      if (!result.changes) return res.status(404).json({ error: "Multa não encontrada." });
      return res.json(db.prepare(`${buscarMultas} WHERE m.id=?`).get(id));
    }
    const result = db.prepare("INSERT INTO multas(data,hora,infracao,infracao_codigo,gravidade,pontos,valor,matricula,motorista,veiculo,vencimento,status,oracle_numero) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(...params);
    return res.status(201).json(db.prepare(`${buscarMultas} WHERE m.id=?`).get(result.lastInsertRowid));
  };
  app.post(path, save);
  app.put(`${path}/:id`, save);
  app.delete(`${path}/:id`, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({error:"Lançamento inválido."});
    const result = db.prepare("DELETE FROM multas WHERE id=?").run(id);
    if (!result.changes) return res.status(404).json({error:"Lançamento não encontrado."});
    return res.json({ok:true});
  });
}
