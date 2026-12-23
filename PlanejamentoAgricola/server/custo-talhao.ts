import type { Express, Request } from "express";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withOracle } from "./oracle.js";

const matrix = readFileSync(fileURLToPath(new URL("./custo/sql/rateioMatrizLinhas.sql", import.meta.url)), "utf8")
  .split("-- O lançamento")[0].replace(/^--.*$/gm, "").trim().replace(/,$/, "");

type CostRow = {
  MES: string; FAZ: number; ZONA: number | null; TAL: number; ATIV: number | null;
  ATIV_DESC: string | null; CATEGORIA: string; ITEM: string | null;
  ITEM_DESC: string | null; ORIGEM: string; VALOR: number | null;
};

function integer(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Filtro numérico inválido.");
  return n;
}

export function parseCostTalhaoPeriod(query: Request["query"]) {
  const inicio = String(query.inicio ?? "");
  const fim = String(query.fim ?? "");
  if (!/^\d{4}(0[1-9]|1[0-2])$/.test(inicio) || !/^\d{4}(0[1-9]|1[0-2])$/.test(fim) || inicio > fim) {
    throw new Error("Informe um período de meses válido.");
  }
  const rawSubprocessos = String(query.subprocessosSelecionados ?? query.subprocessoSelecionado ?? "");
  const partes = rawSubprocessos ? rawSubprocessos.split(",") : [];
  if (partes.length > 500 || partes.some(id => !/^\d+\.\d+\.\d+$/.test(id) || id.split(".").some(n => !Number.isSafeInteger(Number(n))))) throw new Error("Subprocesso inválido.");
  const subprocessosSelecionados = [...new Set(partes.map(id => id.split(".").map(Number).join(".")))].sort();
  return { inicio, fim, faz: integer(query.faz), zona: integer(query.zona), tal: integer(query.tal), empenho: integer(query.empenho), subprocessosSelecionados };

}

const scope = `(:faz IS NULL OR x.faz = :faz) AND (:zona IS NULL OR x.zona = :zona OR x.zona IS NULL)
  AND (:tal IS NULL OR x.tal = :tal)`;

// Direct entries retain their source identifiers. Indirect costs use the same
// monthly destination matrix as Rateio de custo and an area-based estimate.
const reportSql = `WITH ${matrix.replace(/^WITH\s+/i, "")},
ag AS (
 SELECT TO_CHAR(a.data_apontamento,'YYYYMM') mes, i.cod_objetocusto obj,
 i.cod_fazenda faz,i.zona,i.cod_talhao tal,i.cod_operacao ativ,SUM(i.area) area
 FROM agricola.apontamentoitem i JOIN agricola.apontamento a
 ON a.cod_grupoempresa=i.cod_grupoempresa AND a.cod_empresa=i.cod_empresa AND a.cod_filial=i.cod_filial
 AND a.ano_apontamento=i.ano_apontamento AND a.nr_apontamento=i.nr_apontamento
 WHERE a.data_apontamento>=TO_DATE(:anomesInicio||'01','YYYYMMDD')
 AND a.data_apontamento<ADD_MONTHS(TO_DATE(:anomesFim||'01','YYYYMMDD'),1) AND i.area>0
 GROUP BY TO_CHAR(a.data_apontamento,'YYYYMM'),i.cod_objetocusto,i.cod_fazenda,i.zona,i.cod_talhao,i.cod_operacao
),
agtotal AS (SELECT mes,obj,SUM(area) area FROM ag GROUP BY mes,obj),
hist AS (
 SELECT a.rowid rid,a.dt_apontamento,a.cod_fazenda faz,a.zona,a.cod_talhao tal,
 a.cod_operacaoagricola ativ,a.tothoras_trabalhadas horas,h.cod_objetocusto obj,
 ROW_NUMBER() OVER(PARTITION BY a.rowid ORDER BY
 CASE WHEN h.cod_grupoempresa=a.cod_grupoempresa_equip THEN 0 ELSE 1 END,h.data_inicio DESC,h.cod_objetocusto) rn
 FROM automotivo.itens_apontamento a JOIN automotivo.historicoequipamentoobcusto h
 ON h.cod_equipamento=a.cod_equipamento AND TRUNC(a.dt_apontamento)>=TRUNC(h.data_inicio)
 AND (h.data_final IS NULL OR TRUNC(a.dt_apontamento)<=TRUNC(h.data_final))
 WHERE a.dt_apontamento>=TO_DATE(:anomesInicio||'01','YYYYMMDD')
 AND a.dt_apontamento<ADD_MONTHS(TO_DATE(:anomesFim||'01','YYYYMMDD'),1) AND a.tothoras_trabalhadas>0
),
horas AS (
 SELECT TO_CHAR(dt_apontamento,'YYYYMM') mes,obj,faz,zona,tal,ativ,SUM(horas) horas
 FROM hist WHERE rn=1 GROUP BY TO_CHAR(dt_apontamento,'YYYYMM'),obj,faz,zona,tal,ativ
),
htotal AS (SELECT mes,obj,SUM(horas) horas FROM horas GROUP BY mes,obj),
linhas AS (
 SELECT TO_CHAR(a.data_apontamento,'YYYYMM') mes,i.cod_fazenda faz,i.zona,i.cod_talhao tal,
 i.cod_operacao ativ,'Insumos' categoria,TO_CHAR(m.cod_material) item,mat.descricao item_desc,
 'Direto · apontamento de material' origem,SUM(m.quantidade*req.vrcustounitario) valor
 FROM agricola.apontamentomaterial m JOIN agricola.apontamentoitem i
 ON i.cod_grupoempresa=m.cod_grupoempresa AND i.cod_empresa=m.cod_empresa AND i.cod_filial=m.cod_filial
 AND i.ano_apontamento=m.ano_apontamento AND i.nr_apontamento=m.nr_apontamento AND i.item_apontamento=m.item_apontamento
 JOIN agricola.apontamento a ON a.cod_grupoempresa=m.cod_grupoempresa AND a.cod_empresa=m.cod_empresa
 AND a.cod_filial=m.cod_filial AND a.ano_apontamento=m.ano_apontamento AND a.nr_apontamento=m.nr_apontamento
 LEFT JOIN material.itensrequisicaomaterial req ON req.nrrequisicao=m.nrrequisicao AND req.cod_material=m.cod_material AND req.item=m.item_requisicao
 LEFT JOIN material.material mat ON mat.cod_material=m.cod_material
 WHERE a.data_apontamento>=TO_DATE(:anomesInicio||'01','YYYYMMDD')
 AND a.data_apontamento<ADD_MONTHS(TO_DATE(:anomesFim||'01','YYYYMMDD'),1)
 GROUP BY TO_CHAR(a.data_apontamento,'YYYYMM'),i.cod_fazenda,i.zona,i.cod_talhao,i.cod_operacao,m.cod_material,mat.descricao
 UNION ALL
 SELECT TO_CHAR(r.data_apontamento,'YYYYMM'),r.cod_fazenda,r.zona,r.cod_talhao,r.cod_operacaoagricola,
 'Mão de obra',TO_CHAR(r.cod_objetocusto),o.descricao,'Direto · apontamento RH',SUM(r.valortotal)
 FROM rh.apontamento r LEFT JOIN custo.objetocusto o ON o.cod_objetocusto=r.cod_objetocusto
 WHERE r.data_apontamento>=TO_DATE(:anomesInicio||'01','YYYYMMDD')
 AND r.data_apontamento<ADD_MONTHS(TO_DATE(:anomesFim||'01','YYYYMMDD'),1)
 AND NOT (NVL(o.negocio,0)=3 AND NVL(o.processo,0)=1 AND NVL(o.subprocesso,0)=3)
 GROUP BY TO_CHAR(r.data_apontamento,'YYYYMM'),r.cod_fazenda,r.zona,r.cod_talhao,r.cod_operacaoagricola,r.cod_objetocusto,o.descricao
 UNION ALL
 SELECT TO_CHAR(c.datainicio,'YYYYMM'),i.cod_fazenda,CAST(NULL AS NUMBER),i.cod_talhao,i.cod_servico,
 'Serviços de terceiros',TO_CHAR(i.cod_servico),o.descricao,'Direto · contrato variável',SUM(i.vlrtotal)
 FROM financeiro.itemcontratovariavel i JOIN financeiro.parcelascontrato c
 ON i.numerocontrato=c.numerocontrato AND i.parcela=c.parcela AND i.cod_grupoempresa=c.cod_grupoempresa
 LEFT JOIN rh.operacaoagricola o ON o.cod_operacaoagricola=i.cod_servico
 WHERE c.datainicio>=TO_DATE(:anomesInicio||'01','YYYYMMDD')
 AND c.datainicio<ADD_MONTHS(TO_DATE(:anomesFim||'01','YYYYMMDD'),1)
 AND EXISTS(SELECT 1 FROM custo.empenho e WHERE e.cod_empenho=c.cod_empenho AND e.cod_tipoempenho IN (1,2))
 GROUP BY TO_CHAR(c.datainicio,'YYYYMM'),i.cod_fazenda,i.cod_talhao,i.cod_servico,o.descricao
 UNION ALL
 SELECT h.mes,h.faz,h.zona,h.tal,h.ativ,'Máquinas',TO_CHAR(c.cod_grupoempenho),g.descricao,
 'Rateado · horas de mecanização',SUM(c.valor*h.horas/t.horas)
 FROM horas h JOIN htotal t ON t.mes=h.mes AND t.obj=h.obj
 JOIN (
 SELECT c.anomes,c.cod_objetocusto obj,e.cod_grupoempenho,SUM(c.valor) valor
 FROM custo.lancamento_custo c JOIN custo.empenho e ON e.cod_empenho=c.cod_empenho
 JOIN custo.objetocusto o ON o.cod_objetocusto=c.cod_objetocusto
 WHERE c.tipo='R' AND e.cod_tipoempenho IN (1,2) AND c.anomes BETWEEN :anomesInicio AND :anomesFim
 AND o.negocio=3 AND o.processo=1 AND o.subprocesso=3
 GROUP BY c.anomes,c.cod_objetocusto,e.cod_grupoempenho
 ) c ON c.anomes=h.mes AND c.obj=h.obj
 LEFT JOIN custo.grupoempenho g ON g.cod_grupoempenho=c.cod_grupoempenho
 WHERE t.horas>0
 GROUP BY h.mes,h.faz,h.zona,h.tal,h.ativ,c.cod_grupoempenho,g.descricao
 UNION ALL
 SELECT p.mes,p.faz,p.zona,p.tal,p.ativ,'Máquinas',
 TO_CHAR(r.origem)||' / '||TO_CHAR(r.cod_empenho),o.descricao||' · '||e.descricao,
 'Estimado · despesa operacional por área apontada',SUM(r.valor_rateado*p.area/t.area)
 FROM rateio r JOIN ag p ON p.mes=TO_CHAR(r.anomes) AND p.obj=r.dest_obj
 JOIN agtotal t ON t.mes=p.mes AND t.obj=p.obj
 JOIN custo.objetocusto o ON o.cod_objetocusto=r.origem
 LEFT JOIN custo.empenho e ON e.cod_empenho=r.cod_empenho
 WHERE r.neg_origem=1 AND r.cod_empenho<>243 AND t.area>0
 AND (r.cod_grupoempenho IN (18,20,21,23,25)
 OR (r.cod_grupoempenho=17 AND UPPER(NVL(e.descricao,' ')) NOT LIKE '%ARREND%'))
 GROUP BY p.mes,p.faz,p.zona,p.tal,p.ativ,r.origem,r.cod_empenho,o.descricao,e.descricao
 UNION ALL
 SELECT p.mes,p.faz,p.zona,p.tal,p.ativ,
 CASE WHEN r.neg_origem=5 AND r.orig_processo=2 THEN 'Arrendamento'
 WHEN r.neg_origem=5 THEN 'Administrativo e apoio'
 WHEN r.neg_origem=3 AND r.orig_processo=1 AND o.subprocesso=1 THEN 'Oficina'
 WHEN r.neg_origem=3 AND r.orig_processo=1 AND o.subprocesso=2 THEN 'Transporte'
 ELSE 'Outros indiretos' END,
 TO_CHAR(r.origem)||' / '||TO_CHAR(r.cod_empenho),o.descricao||' · '||e.descricao,
 'Estimado · matriz e área apontada',SUM(r.valor_rateado*p.area/t.area)
 FROM rateio r JOIN ag p ON p.mes=TO_CHAR(r.anomes) AND p.obj=r.dest_obj
 JOIN agtotal t ON t.mes=p.mes AND t.obj=p.obj
 JOIN custo.objetocusto o ON o.cod_objetocusto=r.origem
 LEFT JOIN custo.empenho e ON e.cod_empenho=r.cod_empenho
 WHERE r.neg_origem<>1 AND NOT (r.neg_origem=3 AND r.orig_processo=1 AND o.subprocesso=3) AND t.area>0
 GROUP BY p.mes,p.faz,p.zona,p.tal,p.ativ,r.neg_origem,r.orig_processo,o.subprocesso,r.origem,r.cod_empenho,o.descricao,e.descricao
)
SELECT x.mes,x.faz,x.zona,x.tal,x.ativ,op.descricao ativ_desc,x.categoria,x.item,x.item_desc,x.origem,x.valor
FROM linhas x LEFT JOIN rh.operacaoagricola op ON op.cod_operacaoagricola=x.ativ
WHERE ${scope} AND x.faz IS NOT NULL AND x.tal IS NOT NULL
ORDER BY x.faz,x.zona,x.tal,x.mes,x.ativ,x.categoria`;

// Para um subprocesso, usa exclusivamente os valores contábeis rateados ao
// objeto de destino, filtrando o subprocesso do objeto de origem. Todos os
// grupos de empenho são preservados; não mistura
// apontamentos diretos com os mesmos valores contábeis, evitando duplicação.
export const subprocessReportSql = `WITH ${matrix.replace(/^WITH\s+/i, "")},
ag AS (
 SELECT 'A' fonte,TO_CHAR(a.data_apontamento,'YYYYMM') mes,i.cod_objetocusto obj,
 i.cod_fazenda faz,i.zona,i.cod_talhao tal,i.cod_operacao ativ,SUM(i.area) area
 FROM agricola.apontamentoitem i JOIN agricola.apontamento a
 ON a.cod_grupoempresa=i.cod_grupoempresa AND a.cod_empresa=i.cod_empresa AND a.cod_filial=i.cod_filial
 AND a.ano_apontamento=i.ano_apontamento AND a.nr_apontamento=i.nr_apontamento
 WHERE a.data_apontamento>=TO_DATE(:anomesInicio||'01','YYYYMMDD')
 AND a.data_apontamento<ADD_MONTHS(TO_DATE(:anomesFim||'01','YYYYMMDD'),1) AND i.area>0
 GROUP BY TO_CHAR(a.data_apontamento,'YYYYMM'),i.cod_objetocusto,i.cod_fazenda,i.zona,i.cod_talhao,i.cod_operacao
 UNION ALL
 SELECT 'I',TO_CHAR(a.data_apontamento,'YYYYMM'),i.cod_objetocusto,
 i.cod_fazenda,i.zona,i.cod_talhao,i.cod_operacao,SUM(i.area)
 FROM agricola.irrigacaoapontitem i JOIN agricola.apontamento a
 ON a.cod_grupoempresa=i.cod_grupoempresa AND a.cod_empresa=i.cod_empresa AND a.cod_filial=i.cod_filial
 AND a.ano_apontamento=i.ano_apontamento AND a.nr_apontamento=i.nr_apontamento
 WHERE a.tipo_apontamento='I' AND a.data_apontamento>=TO_DATE(:anomesInicio||'01','YYYYMMDD')
 AND a.data_apontamento<ADD_MONTHS(TO_DATE(:anomesFim||'01','YYYYMMDD'),1) AND i.area>0
 GROUP BY TO_CHAR(a.data_apontamento,'YYYYMM'),i.cod_objetocusto,i.cod_fazenda,i.zona,i.cod_talhao,i.cod_operacao
),
agtotal AS (SELECT fonte,mes,obj,SUM(area) area FROM ag GROUP BY fonte,mes,obj)
SELECT p.mes,p.faz,p.zona,p.tal,p.ativ,op.descricao ativ_desc,
 NVL(TO_CHAR(r.cod_grupoempenho),'—')||' · '||NVL(g.descricao,'Grupo não informado') categoria,
 TO_CHAR(r.cod_empenho) item,NVL(e.descricao,'Empenho '||TO_CHAR(r.cod_empenho)) item_desc,
 'Estimado · rateio por área apontada' origem,SUM(r.valor_rateado*p.area/t.area) valor
FROM rateio r JOIN custo.objetocusto orig ON orig.cod_objetocusto=r.origem
JOIN ag p ON p.mes=TO_CHAR(r.anomes) AND p.obj=r.dest_obj
 AND p.fonte=CASE WHEN orig.negocio=1 AND orig.processo=4 THEN 'I' ELSE 'A' END
JOIN agtotal t ON t.fonte=p.fonte AND t.mes=p.mes AND t.obj=p.obj
LEFT JOIN custo.empenho e ON e.cod_empenho=r.cod_empenho
LEFT JOIN custo.grupoempenho g ON g.cod_grupoempenho=r.cod_grupoempenho
LEFT JOIN rh.operacaoagricola op ON op.cod_operacaoagricola=p.ativ
WHERE /*SELECAO_SUBPROCESSOS*/
 AND (:faz IS NULL OR p.faz=:faz) AND (:zona IS NULL OR p.zona=:zona OR p.zona IS NULL)
 AND (:tal IS NULL OR p.tal=:tal) AND p.faz IS NOT NULL AND p.tal IS NOT NULL AND t.area>0
GROUP BY p.mes,p.faz,p.zona,p.tal,p.ativ,op.descricao,r.cod_grupoempenho,g.descricao,r.cod_empenho,e.descricao
ORDER BY p.faz,p.zona,p.tal,p.mes,p.ativ,categoria`;

type CostFilters = ReturnType<typeof parseCostTalhaoPeriod>;
async function loadCostReport(f: CostFilters) {
      const result = await withOracle(async c => {
        const binds = { anomesInicio: f.inicio, anomesFim: f.fim, negociosCsv: null, objetoCusto: null,
          processo: null, subprocesso: null, atividade: null, faz: f.faz, zona: f.zona, tal: f.tal };
        const selecionados = f.subprocessosSelecionados;
        const selecaoBinds: Record<string, number> = {};
        const condicoes = selecionados.map((id, index) => {
          const [negocio, processo, subprocesso] = id.split(".").map(Number);
          selecaoBinds[`neg${index}`] = negocio;
          selecaoBinds[`proc${index}`] = processo;
          // O nível zero representa o processo principal e inclui seus filhos,
          // como na árvore do Oracle. OR evita duplicação se um filho também for marcado.
          if (subprocesso === 0) return `(orig.negocio=:neg${index} AND orig.processo=:proc${index})`;
          selecaoBinds[`sub${index}`] = subprocesso;
          return `(orig.negocio=:neg${index} AND orig.processo=:proc${index} AND orig.subprocesso=:sub${index})`;
        });
        const detalhado = selecionados.length > 0 || f.empenho != null;
        const condicao = condicoes.length ? `(${condicoes.join(" OR ")})` : "1=1";
        const condicaoEmpenho = f.empenho != null ? " AND r.cod_empenho=:empenhoFiltro" : "";
        const sql = detalhado ? subprocessReportSql.replace("/*SELECAO_SUBPROCESSOS*/", condicao + condicaoEmpenho) : reportSql;
        const sqlBinds = { ...binds, ...selecaoBinds, ...(f.empenho != null ? { empenhoFiltro: f.empenho } : {}) };
        const rows = (await c.execute<CostRow>(sql, sqlBinds, { maxRows: 30001 })).rows ?? [];
        if (rows.length > 30000) return { tooMany: true as const };
        // O item de custo de fazenda já identifica a fazenda no lançamento.
        // Esses valores são apresentados separadamente dos rateios por talhão.
        const gruposDiretos = detalhado && f.zona == null && f.tal == null
          ? (await c.execute<{ COD_GRUPO: number | null; DESCRICAO: string | null; VALOR: number | null }>(`
              SELECT e.cod_grupoempenho cod_grupo, g.descricao, SUM(l.valor) valor
              FROM custo.lancamento_custo l
              JOIN custo.objetocusto orig ON orig.cod_objetocusto=l.cod_objetocusto
              JOIN custo.empenho e ON e.cod_empenho=l.cod_empenho
              LEFT JOIN custo.grupoempenho g ON g.cod_grupoempenho=e.cod_grupoempenho
              JOIN custo.item_custo ic ON ic.cod_item_custo=l.cod_item_custo AND ic.cod_grupo_item_custo=2
              WHERE l.tipo='R' AND e.cod_tipoempenho IN (1,2)
                AND l.anomes BETWEEN :inicioGrupo AND :fimGrupo
                AND ${condicao}
                ${f.empenho != null ? "AND l.cod_empenho=:empenhoFiltro" : ""}
                AND EXISTS (SELECT 1 FROM agricola.fazenda fazenda
                  WHERE ic.cod_origem=TO_CHAR(fazenda.cod_fazenda)
                    AND (:fazGrupo IS NULL OR fazenda.cod_fazenda=:fazGrupo))
              GROUP BY e.cod_grupoempenho,g.descricao
              ORDER BY e.cod_grupoempenho`,
              { inicioGrupo: f.inicio, fimGrupo: f.fim, fazGrupo: f.faz, ...selecaoBinds, ...(f.empenho != null ? { empenhoFiltro: f.empenho } : {}) })).rows ?? []
          : null;
        const locations: any[] = [];
        const farms = [...new Set(rows.map(r => r.FAZ))];
        // Oracle limita listas IN a 1.000 expressões. Consultar apenas as
        // fazendas retornadas também evita truncar o cadastro de áreas.
        for (let i = 0; i < farms.length; i += 900) {
          const chunk = farms.slice(i, i + 900);
          const farmBinds = Object.fromEntries(chunk.map((id, n) => [`f${n}`, id]));
          const inList = chunk.map((_, n) => `:f${n}`).join(",");
          const found = await c.execute(`
            SELECT cod_fazenda,zona,cod_talhao,descricao_talhao,areaproducao,areaplantada
            FROM (SELECT t.*,ROW_NUMBER() OVER(PARTITION BY cod_fazenda,zona,cod_talhao
            ORDER BY cod_safra DESC,cod_safradetalhe DESC) rn FROM agricola.talhao t
            WHERE cod_fazenda IN (${inList})) WHERE rn=1`, farmBinds, { maxRows: 100000 });
          locations.push(...(found.rows ?? []));
        }
        // Serviços de contrato podem informar talhão sem zona. Só atribuímos
        // a zona quando o cadastro identifica um único talhão nessa fazenda.
        const byPlot = new Map<string, Set<number>>();
        for (const loc of locations as any[]) {
          if (loc.ZONA == null) continue;
          const key = `${loc.COD_FAZENDA}/${loc.COD_TALHAO}`;
          const zones = byPlot.get(key) ?? new Set<number>();
          zones.add(loc.ZONA);
          byPlot.set(key, zones);
        }
        const resolved = rows.map(r => {
          const zones = byPlot.get(`${r.FAZ}/${r.TAL}`);
          return r.ZONA == null && zones?.size === 1 ? { ...r, ZONA: [...zones][0] } : r;
        }).filter(r => f.zona == null || r.ZONA === f.zona);
        return { rows: resolved, locations, gruposDiretos };
      });
      if ("tooMany" in result) throw new Error("Consulta muito ampla. Selecione uma fazenda ou reduza o período.");
      return {
        rows: result.rows.map(r => ({ mes: r.MES, faz: r.FAZ, zona: r.ZONA, tal: r.TAL, atividade: r.ATIV,
          atividadeNome: r.ATIV_DESC, categoria: r.CATEGORIA, item: r.ITEM, itemNome: r.ITEM_DESC,
          origem: r.ORIGEM, valor: r.VALOR })),
        locais: result.locations.map((r: any) => ({ faz: r.COD_FAZENDA, zona: r.ZONA, tal: r.COD_TALHAO,
          nome: r.DESCRICAO_TALHAO, area: r.AREAPRODUCAO ?? r.AREAPLANTADA })),
        gruposDiretos: result.gruposDiretos?.map(r => ({ codigo: r.COD_GRUPO, descricao: r.DESCRICAO, valor: r.VALOR })) ?? null,
        inicio: f.inicio, fim: f.fim, subprocessosSelecionados: f.subprocessosSelecionados, empenho: f.empenho, detalhado: f.subprocessosSelecionados.length > 0 || f.empenho != null,
      };
}

type Report = Awaited<ReturnType<typeof loadCostReport>>;
type Job = {
  id: string; key: string; state: "queued" | "running" | "done" | "error";
  updated: number; filters: CostFilters; result?: Report; error?: string;
};
const jobs = new Map<string, Job>();
const queue: Job[] = [];
let running = 0;
const JOB_TTL = 10 * 60 * 1000;
function cleanJobs() {
  for (const [id, job] of jobs) {
    if ((job.state === "done" || job.state === "error") && Date.now() - job.updated > JOB_TTL) jobs.delete(id);
  }
}
function runQueuedJobs() {
  while (running < 2 && queue.length) {
    const job = queue.shift()!;
    job.state = "running"; job.updated = Date.now(); running++;
    void loadCostReport(job.filters).then(result => {
      job.result = result; job.state = "done";
    }).catch(e => {
      job.error = e instanceof Error ? e.message : String(e); job.state = "error";
    }).finally(() => {
      job.updated = Date.now(); running--; runQueuedJobs();
    });
  }
}

export function registerCostTalhaoRoutes(app: Express) {
  app.get("/api/custo-talhao/locais", async (_req, res) => {
    try {
      const rows = await withOracle(async c => (await c.execute(
        "SELECT cod_fazenda,descricao FROM agricola.fazenda ORDER BY descricao,cod_fazenda", {}, { maxRows: 20000 }
      )).rows ?? []);
      res.json(rows.map((r: any) => ({ faz: r.COD_FAZENDA, nome: r.DESCRICAO })));
    } catch (e) { res.status(503).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.get("/api/custo-talhao/subprocessos", async (_req, res) => {
    try {
      const rows = await withOracle(async c => (await c.execute(`
        SELECT negocio, processo, subprocesso,
          MIN(CASE WHEN NVL(atividade,0)=0 THEN descricao END) descricao
        FROM custo.objetocusto WHERE negocio=1 AND processo IS NOT NULL AND subprocesso IS NOT NULL
        GROUP BY negocio, processo, subprocesso ORDER BY processo, subprocesso`)).rows ?? []);
      res.json(rows.map((r: any) => ({ id: `${r.NEGOCIO}.${r.PROCESSO}.${r.SUBPROCESSO}`,
        nome: r.PROCESSO === 4 ? `Irrigação · ${r.DESCRICAO || `subprocesso ${r.SUBPROCESSO}`}` : (r.DESCRICAO || `Processo ${r.PROCESSO} · subprocesso ${r.SUBPROCESSO}`) })));
    } catch (e) { res.status(503).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  app.get("/api/custo-talhao/empenhos", async (_req, res) => {
    try {
      const rows = await withOracle(async c => (await c.execute(
        "SELECT cod_empenho,descricao FROM custo.empenho WHERE cod_tipoempenho IN (1,2) ORDER BY descricao,cod_empenho", {}, { maxRows: 20000 }
      )).rows ?? []);
      res.json(rows.map((r: any) => ({ codigo: r.COD_EMPENHO, nome: r.DESCRICAO })));
    } catch (e) { res.status(503).json({ error: e instanceof Error ? e.message : String(e) }); }
  });
  // A consulta Oracle pode durar mais que o limite de um proxy. A resposta
  // imediata fornece um identificador para consultar o resultado em separado.
  app.get(["/api/custo-talhao/relatorio/iniciar", "/api/custo-talhao/relatorio"], (req, res) => {
    res.set("Cache-Control", "no-store");
    let filters: CostFilters;
    try { filters = parseCostTalhaoPeriod(req.query); }
    catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : String(e) }); return; }
    cleanJobs();
    const key = JSON.stringify(filters);
    const active = [...jobs.values()].find(j => j.key === key && (j.state === "queued" || j.state === "running"));
    if (active) { res.status(202).json({ id: active.id }); return; }
    if (queue.length >= 10) { res.status(503).json({ error: "Há muitas consultas em andamento. Tente novamente em alguns minutos." }); return; }
    // Limita a memória usada pelos resultados já concluídos.
    if (jobs.size >= 20) {
      const oldest = [...jobs.values()].filter(j => j.state === "done" || j.state === "error").sort((a,b) => a.updated-b.updated)[0];
      if (oldest) jobs.delete(oldest.id);
    }
    const job: Job = { id: randomUUID(), key, filters, state: "queued", updated: Date.now() };
    jobs.set(job.id, job); queue.push(job); runQueuedJobs();
    res.status(202).json({ id: job.id });
  });
  app.get("/api/custo-talhao/relatorio/:id", (req, res) => {
    cleanJobs();
    const job = jobs.get(String(req.params.id));
    res.set("Cache-Control", "no-store");
    if (!job) { res.status(404).json({ error: "A consulta expirou ou o servidor reiniciou. Consulte novamente." }); return; }
    if (job.state === "error") { res.status(503).json({ error: job.error }); return; }
    if (job.state === "done") { res.json({ state: job.state, result: job.result }); return; }
    res.json({ state: job.state });
  });
}
