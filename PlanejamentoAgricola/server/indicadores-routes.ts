import { idadesPorTalhao } from "./indicadores/idade-media-cana.js";
import { operacoesBiometria } from "./indicadores/biometria-operacoes.js";
import { meteorologiaFazendas } from "./indicadores/open-meteo.js";
import { chuvaPorCampo } from "./indicadores/chuva-campo.js";
import { ciclosCana } from "./indicadores/ciclo-cana.js";
import { listarParametrosEquipamentosIrrigacao, salvarParametrosEquipamentoIrrigacao } from "./indicadores/irrigacao-equipamentos-parametros.js";
import { salvarTipoLocal, removerTipoLocal, removerTipoMaterialPadrao } from "./indicadores/gestao-manutencao-tipos.js";
import {
  gerarIndicadoresColheitaProducao,
  gerarIndicadoresColheitaProducaoFrota,
  gerarProducaoConsumoTalhoes,
  gerarQualidadeColheitaIndicadores,
  gerarRelatorioDiarioProducao,
  gerarToneladasColheitaDiaria,
  gerarToneladasColheitaDiariaApi,
  gerarParadasColheita,
  salvarParadaColheitaLocal,
  atualizarParadaColheitaLocal,
  deletarParadaColheitaLocal,
  salvarParadaColheitaApi,
  deletarParadaColheitaApi,
} from "./indicadores/colheita-producao.js";
import { loadPerdasColheitaAnalitico, type PerdasAnaliticoAgrupamento } from "./indicadores/colheita-perdas-analitico.js";
import type { Express, Request, Response } from "express";
import { db } from "./db.js";
import { gerarIndicadoresCombustivel } from "./indicadores/combustivel.js";
import { carregarRendimentoAgricola, carregarRendimentoOpcoes } from "./indicadores/rendimento-agricola.js";
import { listarRendimentoParametros, salvarRendimentoParametro } from "./indicadores/rendimento-agricola-parametros.js";
import { RENDIMENTO_PERMISSION, validarParametroRendimento } from "../src/lib/rendimento-agricola.js";
import { canEditPermission } from "./permissions.js";
import { gerarControleEstoque } from "./indicadores/controle-estoque.js";
import { gerarControlePneus } from "./indicadores/pneus.js";
import {
  atualizarPrecoPneu,
  criarPrecoPneu,
  excluirPrecoPneu,
  lerTabelaLocalPrecosPneus,
  listarMedidasPneus,
  listarPrecosPneus,
} from "./indicadores/pneus-precos.js";
import {
  gerarComparativoDisponibilidadeMensal,
  gerarDisponibilidadeEquipamentos,
  gerarDisponibilidadePorTipo,
} from "./indicadores/disponibilidade-equipamentos.js";
import { gerarIndicadoresMapaFazendas } from "./indicadores/mapa-fazendas.js";
import { withOracle, oracleNumber, oracleText } from "./oracle.js";
import { importMapKmlFeatures, readMapEditor, saveMapFeature } from "./indicadores/mapa-fazendas-editor.js";
import { carregarCompactacaoSolo } from "./indicadores/compactacao-solo.js";
import { atualizarVoo, importarVoo, listarVoos, listarVoosParaEdicao, previsualizarVoo } from "./indicadores/aviacao.js";
import { readBearerToken, verifySessionToken } from "./auth.js";
import { canConfigureFarmMap, canEditBiometria } from "./permissions.js";
import {
  gerarAcompanhamentoPedido,
  gerarDashboardMateriais,
  listarGruposMaterialDashboard,
  listarOpcoesDashboardMateriais,
} from "./indicadores/dashboard-materiais.js";
import { gerarGestaoMateriais, listarGestaoMateriaisOpcoes, listarPendenciasMaterial } from "./indicadores/gestao-materiais.js";
import { carregarOpcoesIrrigacao, gerarIndicadoresIrrigacao, listarApontamentosIrrigacao } from "./indicadores/irrigacao.js";
import { relatorioHorariosIrrigacao } from "./indicadores/irrigacao-horarios.js";
import { gerarIrrigacaoDashboard } from "./indicadores/irrigacao-dashboard.js";
import {
  gerarComponentesManutencaoProgramada,
  gerarQuadroManutencaoProgramada,
  listarPlanosPrevencao,
} from "./indicadores/manutencao-programada.js";
import { gerarConsumoOleoHidraulico } from "./indicadores/consumo-oleo-hidraulico.js";
import { gerarIndicadoresLubrificacao, salvarProgramacoesLubrificacao } from "./indicadores/lubrificacao.js";
import { atualizarPontoAnaliseBiometrica, excluirPontoAnaliseBiometrica, gerarAnaliseBiometrica } from "./indicadores/analise-biometrica.js";
import { gerarAnaliseGeralFazendas } from "./indicadores/analise-geral-fazendas.js";
import { resolverPeriodosAnaliseGeral } from "../src/lib/analiseGeralPeriodos.js";
import { gerarGestaoManutencao, gerarGestaoManutencaoFiltros, loadOsFalhaDetalhe, readGestaoManutencaoConfig, saveGestaoManutencaoConfig } from "./indicadores/gestao-manutencao.js";

const TRACKING_MODES = new Set(["padrao", "dias", "componentes", "plano_horas"]);

/**
 * As alterações de permissões devem valer imediatamente, inclusive quando a
 * sessão do usuário foi aberta antes de o administrador salvar a liberação.
 */
function usuarioPodeEditarBiometria(user: { id: number; permissions: string[] }) {
  const permissionsAtuais = db
    .prepare("SELECT permission_key FROM user_permissions WHERE user_id = ?")
    .all(user.id)
    .map((row) => String((row as { permission_key: string }).permission_key));
  return canEditBiometria([...new Set([...user.permissions, ...permissionsAtuais])]);
}

function queryStr(req: Request, key: string) {
  const v = req.query[key];
  return v != null && String(v).trim() !== "" ? String(v) : null;
}

function queryTextList(req: Request, key: string) {
  const raw = req.query[key];
  const values = Array.isArray(raw) ? raw : raw != null ? [raw] : [];
  return values.flatMap((item) => String(item).split(",")).map((part) => part.trim()).filter(Boolean);
}

function queryNumList(req: Request, ...keys: string[]) {
  const out: number[] = [];
  for (const key of keys) {
    const raw = req.query[key];
    const values = Array.isArray(raw) ? raw : raw != null ? [raw] : [];
    for (const item of values) {
      for (const part of String(item).split(",")) {
        const n = Number(part.trim());
        if (Number.isFinite(n) && n > 0) out.push(n);
      }
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

function sendError(res: Response, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const status = (err as Error & { status?: number }).status ?? 500;
  console.error("[indicadores]", status, message);
  res.status(status).json({ error: message });
}

const MANUTENCAO_CONFIG_KEY = "indicadores.manutencaoProgramada.config";

function readManutencaoConfig() {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(MANUTENCAO_CONFIG_KEY) as
    | { value: string }
    | undefined;
  if (!row?.value) {
    return {
      ignoredComponents: [] as string[],
      categoryTracking: {} as Record<string, string>,
      categoryPlanIds: {} as Record<string, number>,
      categoryPlanDependencias: {} as Record<string, number[]>,
    };
  }
  try {
    const parsed = JSON.parse(row.value) as {
      ignoredComponents?: unknown;
      categoryTracking?: unknown;
      categoryPlanIds?: unknown;
      categoryPlanDependencias?: unknown;
    };
    const categoryTracking =
      parsed.categoryTracking && typeof parsed.categoryTracking === "object" && !Array.isArray(parsed.categoryTracking)
        ? Object.fromEntries(
            Object.entries(parsed.categoryTracking as Record<string, unknown>)
              .filter(([, value]) => TRACKING_MODES.has(String(value)))
              .map(([key, value]) => [String(key), String(value)]),
          )
        : {};
    const categoryPlanIds =
      parsed.categoryPlanIds && typeof parsed.categoryPlanIds === "object" && !Array.isArray(parsed.categoryPlanIds)
        ? Object.fromEntries(
            Object.entries(parsed.categoryPlanIds as Record<string, unknown>)
              .map(([key, value]) => [String(key), Number(value)])
              .filter(([key, value]) => Boolean(String(key).trim()) && Number.isFinite(value) && value > 0),
          )
        : {};
    const categoryPlanDependencias =
      parsed.categoryPlanDependencias &&
      typeof parsed.categoryPlanDependencias === "object" &&
      !Array.isArray(parsed.categoryPlanDependencias)
        ? Object.fromEntries(
            Object.entries(parsed.categoryPlanDependencias as Record<string, unknown>)
              .map(([key, value]) => [
                String(key),
                Array.isArray(value)
                  ? [...new Set(value.map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b)
                  : [],
              ])
              .filter(([key, value]) => Boolean(String(key).trim()) && value.length > 0),
          )
        : {};
    return {
      ignoredComponents: Array.isArray(parsed.ignoredComponents)
        ? parsed.ignoredComponents.map(String).filter(Boolean)
        : [],
      categoryTracking,
      categoryPlanIds,
      categoryPlanDependencias,
    };
  } catch {
    return {
      ignoredComponents: [] as string[],
      categoryTracking: {} as Record<string, string>,
      categoryPlanIds: {} as Record<string, number>,
      categoryPlanDependencias: {} as Record<string, number[]>,
    };
  }
}

function saveManutencaoConfig(config: {
  ignoredComponents: string[];
  categoryTracking?: Record<string, string>;
  categoryPlanIds?: Record<string, number>;
  categoryPlanDependencias?: Record<string, number[]>;
}) {
  const ignoredComponents = [...new Set(config.ignoredComponents.map(String).filter(Boolean))].sort();
  const categoryTracking = Object.fromEntries(
    Object.entries(config.categoryTracking ?? {}).filter(
      ([key, value]) => key.trim() && TRACKING_MODES.has(String(value)),
    ),
  );
  const categoryPlanIds = Object.fromEntries(
    Object.entries(config.categoryPlanIds ?? {})
      .map(([key, value]) => [String(key), Number(value)] as const)
      .filter(([key, value]) => key.trim() && Number.isFinite(value) && value > 0),
  );
  const categoryPlanDependencias = Object.fromEntries(
    Object.entries(config.categoryPlanDependencias ?? {})
      .map(([key, value]) => [
        String(key),
        [...new Set((Array.isArray(value) ? value : []).map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort(
          (a, b) => a - b,
        ),
      ] as const)
      .filter(([key, value]) => key.trim() && value.length > 0),
  );
  const value = JSON.stringify({ ignoredComponents, categoryTracking, categoryPlanIds, categoryPlanDependencias });
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(MANUTENCAO_CONFIG_KEY, value);
  return { ignoredComponents, categoryTracking, categoryPlanIds, categoryPlanDependencias };
}

function planosPorCategoriaFromConfig(config: {
  categoryTracking: Record<string, string>;
  categoryPlanIds: Record<string, number>;
}) {
  return Object.fromEntries(
    Object.entries(config.categoryPlanIds).filter(([categoria]) => config.categoryTracking[categoria] === "plano_horas"),
  );
}

function dependenciasPorCategoriaFromConfig(config: {
  categoryTracking: Record<string, string>;
  categoryPlanIds: Record<string, number>;
  categoryPlanDependencias: Record<string, number[]>;
}) {
  return Object.fromEntries(
    Object.entries(config.categoryPlanDependencias)
      .filter(([categoria]) => config.categoryTracking[categoria] === "plano_horas" && config.categoryPlanIds[categoria] != null)
      .map(([categoria, deps]) => {
        const plano = config.categoryPlanIds[categoria]!;
        return [categoria, [...new Set([plano, ...deps])].sort((a, b) => a - b)];
      }),
  );
}

export function registerIndicadoresRoutes(app: Express) {
  app.get("/api/indicadores/mapa-fazendas/aviacao", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try { res.json(listarVoos(queryStr(req, "inicio") || undefined, queryStr(req, "fim") || undefined, db)); } catch (e) { sendError(res, e); }
  });
  app.post("/api/colheita/aviacao/importar", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try { res.json(importarVoo(req.body, db)); } catch (e) { sendError(res, e); }
  });
  app.post("/api/colheita/aviacao/preview", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try { res.json(previsualizarVoo(req.body)); } catch (e) { sendError(res, e); }
  });
  app.get("/api/colheita/aviacao/voos", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try { res.json(listarVoosParaEdicao(db)); } catch (e) { sendError(res, e); }
  });
  app.put("/api/colheita/aviacao/voos/:id", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try { res.json(atualizarVoo(String(req.params.id), req.body, db)); } catch (e) { sendError(res, e); }
  });
  app.get("/api/indicadores/rendimento-agricola/opcoes", async (req, res) => {
    try {
      const user = verifySessionToken(readBearerToken(req.headers.authorization));
      if (!user) { res.status(401).json({ error: "Sessão inválida." }); return; }
      res.json({ ...await carregarRendimentoOpcoes(), parametros: listarRendimentoParametros(db), podeEditar: canEditPermission(user.permissions, RENDIMENTO_PERMISSION) });
    } catch (e) { sendError(res, e); }
  });
  app.get("/api/indicadores/rendimento-agricola", async (req, res) => {
    try {
      if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
      res.json({ ...await carregarRendimentoAgricola(queryStr(req, "inicio") || "", queryStr(req, "fim") || ""), parametros: listarRendimentoParametros(db) });
    } catch (e) { sendError(res, e); }
  });
  app.put("/api/indicadores/rendimento-agricola/parametros", async (req, res) => {
    try {
      const user = verifySessionToken(readBearerToken(req.headers.authorization));
      if (!user) { res.status(401).json({ error: "Sessão inválida." }); return; }
      if (!canEditPermission(user.permissions, RENDIMENTO_PERMISSION)) { res.status(403).json({ error: "Você não tem permissão para editar as metas de Rendimento Agrícola." }); return; }
      const values = validarParametroRendimento(req.body);
      const opcoes = await carregarRendimentoOpcoes();
      const objeto = opcoes.objetosCusto.find((row) => row.codigo === values.codObjetoCusto);
      const operacao = opcoes.operacoes.find((row) => row.codigo === values.codOperacao);
      if (!objeto || !operacao) { res.status(400).json({ error: "Objeto de custo ou operação não encontrado no cadastro." }); return; }
      res.json(salvarRendimentoParametro(db, { ...values, objetoCusto: objeto.descricao, operacao: operacao.descricao }));
    } catch (e) { sendError(res, e); }
  });
  app.get("/api/indicadores/pneus", async (req, res) => {
    try {
      res.json(await gerarControlePneus({
        view: queryStr(req, "view"),
        from: queryStr(req, "from") ?? queryStr(req, "dataInicio"),
        to: queryStr(req, "to") ?? queryStr(req, "dataFim"),
      }));
    }
    catch (e) { sendError(res, e); }
  });
  app.get("/api/indicadores/pneus/precos", async (_req, res) => {
    try {
      res.json({
        precos: listarPrecosPneus(),
        medidas: await listarMedidasPneus(),
        referenciaLocal: lerTabelaLocalPrecosPneus(),
      });
    } catch (e) { sendError(res, e); }
  });
  app.post("/api/indicadores/pneus/precos", (req, res) => {
    try { res.status(201).json(criarPrecoPneu(req.body)); }
    catch (e) { sendError(res, e); }
  });
  app.put("/api/indicadores/pneus/precos/:id", (req, res) => {
    try { res.json(atualizarPrecoPneu(Number(req.params.id), req.body)); }
    catch (e) { sendError(res, e); }
  });
  app.delete("/api/indicadores/pneus/precos/:id", (req, res) => {
    try { excluirPrecoPneu(Number(req.params.id)); res.json({ ok: true }); }
    catch (e) { sendError(res, e); }
  });
  app.get("/api/indicadores/combustivel", async (req, res) => {
    try {
      res.json(
        await gerarIndicadoresCombustivel({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/colheita-producao/frota", async (req, res) => {
    try {
      res.json(
        await gerarIndicadoresColheitaProducaoFrota({
          refDate: queryStr(req, "refDate"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/colheita-producao", async (req, res) => {
    try {
      res.json(
        await gerarIndicadoresColheitaProducao({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          refDate: queryStr(req, "refDate"),
          modo:
            queryStr(req, "modo") === "producao-total" ||
            queryStr(req, "modo") === "entrada" ||
            queryStr(req, "modo") === "horas" ||
            queryStr(req, "modo") === "ctt"
              ? (queryStr(req, "modo") as "producao-total" | "entrada" | "horas" | "ctt")
              : undefined,
          codTipoEquipamento: queryStr(req, "codTipoEquipamento")
            ? Number(queryStr(req, "codTipoEquipamento"))
            : undefined,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/colheita-producao/consumo-talhoes", async (req, res) => {
    const dataInicio = queryStr(req, "dataInicio");
    const dataFim = queryStr(req, "dataFim");
    if (!dataInicio || !dataFim) {
      res.status(400).json({ error: "Informe a data inicial e a data final do consumo." });
      return;
    }
    try { res.json(await gerarProducaoConsumoTalhoes(dataInicio, dataFim)); }
    catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/paradas-colheita", async (req, res) => {
    try {
      const dataInicio = queryStr(req, "dataInicio");
      const dataFim = queryStr(req, "dataFim");
      if (!dataInicio || !dataFim) {
        res.status(400).json({ error: "Informe dataInicio e dataFim." });
        return;
      }
      res.json(await gerarParadasColheita(dataInicio, dataFim));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/indicadores/paradas-colheita", async (req, res) => {
    try {
      res.json(await salvarParadaColheitaApi(req.body ?? {}));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.patch("/api/indicadores/paradas-colheita/:id", async (req, res) => {
    try {
      const body = req.body ?? {};
      if (body.apiHref) res.json(await salvarParadaColheitaApi(body));
      else res.json(atualizarParadaColheitaLocal(Number(req.params.id), body));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.delete("/api/indicadores/paradas-colheita/:id", async (req, res) => {
    try {
      const apiHref = typeof req.body?.apiHref === "string" ? req.body.apiHref : null;
      if (apiHref) res.json(await deletarParadaColheitaApi({ apiHref }));
      else res.json(deletarParadaColheitaLocal(Number(req.params.id)));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/colheita-perdas-analitico", async (req, res) => {
    try {
      const agrupamento = (queryStr(req, "agrupamento") || "tipoCorte") as PerdasAnaliticoAgrupamento;
      const codEquipamentos = queryNumList(req, "codEquipamento", "equipamento");
      const codTiposEquipamento = queryNumList(req, "codTipoEquipamento", "tipoEquipamento");
      res.json(
        await loadPerdasColheitaAnalitico({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          agrupamento,
          codEquipamentos: codEquipamentos.length ? codEquipamentos : undefined,
          codTiposEquipamento: codTiposEquipamento.length ? codTiposEquipamento : undefined,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/colheita-qualidade", async (req, res) => {
    try {
      const codEquipamentos = queryNumList(req, "codEquipamento", "equipamento");
      res.json(
        await gerarQualidadeColheitaIndicadores({
          codTipoEquipamento: queryNumList(req, "codTipoEquipamento")[0],
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          codEquipamentos: codEquipamentos.length ? codEquipamentos : undefined,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/colheita-diaria", async (req, res) => {
    try {
      const dataInicio = queryStr(req, "dataInicio");
      const dataFim = queryStr(req, "dataFim");
      if (!dataInicio || !dataFim) {
        res.status(400).json({ error: "Informe dataInicio e dataFim." });
        return;
      }
      const dados = queryStr(req, "fonte") === "colheitadiaria"
        ? await gerarToneladasColheitaDiariaApi(dataInicio, dataFim)
        : await gerarToneladasColheitaDiaria(dataInicio, dataFim);
      res.json({ dados });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/relatorio-diario-producao", async (req, res) => {
    try {
      res.json(
        await gerarRelatorioDiarioProducao({
          data: queryStr(req, "data") || queryStr(req, "dataFim"),
          dataInicio: queryStr(req, "dataInicio"),
          safraInicio: queryStr(req, "safraInicio") || queryStr(req, "dataInicio"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/disponibilidade-equipamentos", async (req, res) => {
    try {
      const codTipos = queryNumList(req, "codTipoEquipamento", "codTiposEquipamento", "codTipo");
      res.json(
        await gerarDisponibilidadeEquipamentos({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          codTiposEquipamento: codTipos.length ? codTipos : undefined,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/disponibilidade-por-tipo", async (req, res) => {
    try {
      res.json(
        await gerarDisponibilidadePorTipo({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/disponibilidade-comparativo-mensal", async (req, res) => {
    try {
      res.json(
        await gerarComparativoDisponibilidadeMensal({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra"),
          dataFim: queryStr(req, "dataFim"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/controle-estoque", async (req, res) => {
    try {
      const almox = queryStr(req, "almoxarifado") || queryStr(req, "almox");
      res.json(
        await gerarControleEstoque({
          anomes: queryStr(req, "anomes"),
          busca: queryStr(req, "busca"),
          almoxarifado: almox,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/analise-biometrica/idades", async (req, res) => {
    const safra = queryStr(req, "safra");
    if (!safra || !/^\d{2}\/\d{2}$/.test(safra)) {
      res.status(400).json({ error: "Informe a safra no formato 26/27." });
      return;
    }
    try {
      res.json(await idadesPorTalhao(safra));
    } catch (e) { sendError(res, e); }
  });
  app.get("/api/indicadores/analise-biometrica/operacoes", async (req,res) => {
    try {
      if (queryStr(req,"fonte") === "ciclo-cana") {
        const safra=queryStr(req,"safra") ?? "";
        if (!/^\d{2,4}\/\d{2,4}$/.test(safra))
          throw Object.assign(new Error("Informe uma safra válida."),{status:400});
        res.json(await ciclosCana(safra));
        return;
      }
      if (queryStr(req,"fonte") === "chuva-campo") {
        const inicio=queryStr(req,"inicio") ?? "", fim=queryStr(req,"fim") ?? "";
        if (![inicio,fim].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d))) ||
          inicio>fim || Date.parse(fim)-Date.parse(inicio)>366*86400000)
          throw Object.assign(new Error("Período inválido."),{status:400});
        res.json(await chuvaPorCampo(inicio,fim));
        return;
      }
      if (queryStr(req,"fonte") === "meteo") {
        const inicio = queryStr(req,"inicio") ?? "", fim = queryStr(req,"fim") ?? "";
        const fazendas = (queryStr(req,"fazendas") ?? "").split(",").filter(Boolean).map(Number);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim) ||
          !Number.isFinite(Date.parse(inicio)) || !Number.isFinite(Date.parse(fim)) ||
          Date.parse(fim)<Date.parse(inicio) || Date.parse(fim)-Date.parse(inicio)> 366*86400000 ||
          !fazendas.length || fazendas.some(n=>!Number.isSafeInteger(n) || n<=0) || fazendas.length>200)
          throw Object.assign(new Error("Período ou fazendas inválidos."),{status:400});
        res.json(await meteorologiaFazendas(fazendas,inicio,fim));
        return;
      }
      res.json(await operacoesBiometria(queryStr(req,"fonte") ?? "",queryStr(req,"inicio") ?? "",queryStr(req,"fim") ?? "", queryStr(req,"safra") ?? undefined));
    } catch (e) { sendError(res,e); }
  });
  app.get("/api/indicadores/analise-biometrica", async (req, res) => {
    try {
      res.json(await gerarAnaliseBiometrica(queryStr(req, "inicio"), queryStr(req, "fim")));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/indicadores/analise-biometrica/ponto", (req, res) => {
    try {
      const user = verifySessionToken(readBearerToken(req.headers.authorization));
      if (!user) { res.status(401).json({ error: "Sessão inválida." }); return; }
      if (!usuarioPodeEditarBiometria(user)) { res.status(403).json({ error: "Você não tem permissão para alterar a análise biométrica." }); return; }
      res.json(atualizarPontoAnaliseBiometrica(req.body));
    } catch (e) { sendError(res, e); }
  });

  app.delete("/api/indicadores/analise-biometrica/ponto", (req, res) => {
    try {
      const user = verifySessionToken(readBearerToken(req.headers.authorization));
      if (!user) { res.status(401).json({ error: "Sessão inválida." }); return; }
      if (!usuarioPodeEditarBiometria(user)) { res.status(403).json({ error: "Você não tem permissão para excluir lançamentos da análise biométrica." }); return; }
      res.json(excluirPontoAnaliseBiometrica(req.body));
    } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/analise-geral-fazendas", async (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    try {
      const periodos = resolverPeriodosAnaliseGeral(req.query);
      res.json(await gerarAnaliseGeralFazendas(periodos.compactacao.inicio, periodos.compactacao.fim, queryStr(req, "safraCode"), periodos));
    }
    catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/biometria-campos", async (req, res) => {
    try {
      const dataFim = queryStr(req, "dataFim");
      if (!dataFim || !/^\d{4}-\d{2}-\d{2}$/.test(dataFim)) return res.status(400).json({ error: "Informe uma data final válida para consultar as regiões." });
      const campos = await withOracle(async (conn) => {
        const result = await conn.execute(`SELECT cod_fazenda, campo FROM (
          SELECT hf.cod_fazenda, TRIM(ra.descricao) AS campo,
                 ROW_NUMBER() OVER (PARTITION BY hf.cod_fazenda ORDER BY hf.data_inicio DESC) AS rn
          FROM agricola.historico_fazenda hf
          JOIN agricola.regiao_agricola ra ON ra.cod_regiaoagricola = hf.cod_regiaoagricola
          WHERE hf.data_inicio < TO_DATE(:dataFim, 'YYYY-MM-DD') + 1
            AND (hf.data_fim IS NULL OR hf.data_fim >= TO_DATE(:dataFim, 'YYYY-MM-DD'))
          ) WHERE rn = 1`, { dataFim });
        return ((result.rows ?? []) as Record<string, unknown>[]).map((row) => ({
          fazenda: oracleNumber(row, "cod_fazenda", "COD_FAZENDA"),
          campo: oracleText(row, "campo", "CAMPO")?.trim() || "",
        })).filter((row) => row.fazenda != null && row.campo);
      });
      res.json(campos);
    } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/mapa-fazendas", async (req, res) => {
    try {
      const entomologicoIndiceRaw = queryStr(req, "entomologicoIndice");
      res.json(
        await gerarIndicadoresMapaFazendas({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          areasAplicadas: req.query.areasAplicadas === "1" || req.query.areasAplicadas === "true",
          entomologico: req.query.entomologico === "1" || req.query.entomologico === "true",
          irrigacao: req.query.irrigacao === "1" || req.query.irrigacao === "true",
          entomologicoIndice:
            entomologicoIndiceRaw === "broca_gigante" ? "broca_gigante" : "broca_comum",
          operacao: queryStr(req, "operacao"),
          operacaoDescricao: queryStr(req, "operacaoDescricao"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/mapa-fazendas/compactacao", async (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    try {
      res.json(await carregarCompactacaoSolo({ dataInicio: queryStr(req, "dataInicio"), dataFim: queryStr(req, "dataFim"), profundidade: queryStr(req, "profundidade") }));
    } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/mapa-fazendas/editor", (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    if (!canConfigureFarmMap(user.permissions)) return res.status(403).json({ error: "Sem autorização do administrador para configurar o mapa." });
    try { res.json(readMapEditor()); } catch (e) { sendError(res, e); }
  });
  app.put("/api/indicadores/mapa-fazendas/editor", (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    if (!canConfigureFarmMap(user.permissions)) return res.status(403).json({ error: "Sem autorização do administrador para configurar o mapa." });
    try { res.json(saveMapFeature(req.body ?? {})); } catch (e) { sendError(res, e); }
  });
  app.post("/api/indicadores/mapa-fazendas/editor/import-kml", (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    if (!canConfigureFarmMap(user.permissions)) return res.status(403).json({ error: "Sem autorização do administrador para configurar o mapa." });
    try { res.json(importMapKmlFeatures(req.body ?? {})); } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/mapa-fazendas/config", (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    try {
      const row = db.prepare("SELECT value FROM meta WHERE key = ?").get("indicadores.mapa-fazendas.activities") as { value: string } | undefined;
      res.json({ enabledActivities: row ? JSON.parse(row.value) : null });
    } catch (e) { sendError(res, e); }
  });
  app.put("/api/indicadores/mapa-fazendas/config", (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    if (!canConfigureFarmMap(user.permissions)) return res.status(403).json({ error: "Sem autorização do administrador para configurar o mapa." });
    const codes = req.body?.enabledActivities;
    if (codes !== null && (!Array.isArray(codes) || codes.length > 5000 || !codes.every((code: unknown) => typeof code === "string" && code.trim().length > 0 && code.length < 100))) return res.status(400).json({ error: "Selecione atividades válidas." });
    try {
      const enabledActivities = codes == null ? null : [...new Set(codes)];
      db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run("indicadores.mapa-fazendas.activities", JSON.stringify(enabledActivities));
      res.json({ enabledActivities });
    } catch (e) { sendError(res, e); }
  });

  listarParametrosEquipamentosIrrigacao(db);
  app.get("/api/indicadores/irrigacao/equipamentos-parametros", (_req, res) => {
    try { res.json(listarParametrosEquipamentosIrrigacao(db)); } catch (e) { sendError(res, e); }
  });
  app.put("/api/indicadores/irrigacao/equipamentos-parametros/:codigo", (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({ error: "Sessão expirada ou inválida." });
    if (!user.permissions.includes(PERMISSION_ADMIN)) {
      return res.status(403).json({ error: "Somente o administrador pode editar os equipamentos de irrigação." });
    }
    try {
      res.json(salvarParametrosEquipamentoIrrigacao({
        codigo: Number(req.params.codigo),
        vazao: Number(req.body?.vazao),
        comprimento: Number(req.body?.comprimento),
      }, db));
    } catch (e) { sendError(res, e); }
  });
  app.get("/api/indicadores/irrigacao/opcoes", async (_req, res) => {
    try {
      res.json(await carregarOpcoesIrrigacao());
    } catch (e) {
      sendError(res, e);
    }
  });

  const listaIrrigacao = (valor: string | null | undefined, minimo: number): number[] | null => {
    if (!valor) return [];
    const itens = valor.split(",");
    if (itens.some((item) => !/^\d+$/.test(item) || !Number.isSafeInteger(Number(item)) || Number(item) < minimo)) return null;
    return [...new Set(itens.map(Number))];
  };
  app.get("/api/indicadores/irrigacao/apontamentos", async (req, res) => {
    try {
      const codEquipamento = Number(queryStr(req, "codEquipamento"));
      const codFazendaRaw = queryStr(req, "codFazenda");
      const codFazenda = codFazendaRaw ? Number(codFazendaRaw) : null;
      if (codFazendaRaw && (!Number.isSafeInteger(codFazenda) || (codFazenda ?? 0) <= 0)) {
        return res.status(400).json({ error: "Fazenda inválida." });
      }
      const codTalhaoRaw = queryStr(req, "codTalhao");
      const codTalhao = codTalhaoRaw ? Number(codTalhaoRaw) : null;
      if (codTalhaoRaw && (!Number.isSafeInteger(codTalhao) || (codTalhao ?? -1) < 0)) {
        return res.status(400).json({ error: "Talhão inválido." });
      }
      const codFazendas = listaIrrigacao(queryStr(req, "codFazendas"), 1);
      const codTalhoes = listaIrrigacao(queryStr(req, "codTalhoes"), 0);
      if (!codFazendas || !codTalhoes) return res.status(400).json({ error: "Seleção de fazendas ou talhões inválida." });
      res.json(await listarApontamentosIrrigacao({
        dataInicio: queryStr(req, "dataInicio") || "",
        dataFim: queryStr(req, "dataFim") || "",
        codEquipamento,
        codFazenda,
        codTalhao,
        codFazendas,
        codTalhoes,
        campo: queryStr(req, "campo"),
      }));
    } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/irrigacao/horarios", async (req, res) => {
    try {
      const codigos = (queryStr(req, "codEquipamentos") || "").split(",").map((item) => Number(item.trim()));
      res.json(await relatorioHorariosIrrigacao(
        queryStr(req, "dataInicio") || "", queryStr(req, "dataFim") || "", codigos,
      ));
    } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/irrigacao", async (req, res) => {
    try {
      const codTalhao = queryStr(req, "codTalhao") || queryStr(req, "talhao");
      if (codTalhao && (!Number.isSafeInteger(Number(codTalhao)) || Number(codTalhao) < 0)) {
        return res.status(400).json({ error: "Talhão inválido." });
      }
      const codFazendas = listaIrrigacao(queryStr(req, "codFazendas"), 1);
      const codTalhoes = listaIrrigacao(queryStr(req, "codTalhoes"), 0);
      if (!codFazendas || !codTalhoes) return res.status(400).json({ error: "Seleção de fazendas ou talhões inválida." });
      const rawEquips = queryStr(req, "codEquipamentos") || queryStr(req, "equipamentos");
      const codEquipamentos = rawEquips
        ? rawEquips
            .split(",")
            .map((item) => Number(item.trim()))
            .filter((item) => Number.isFinite(item) && item > 0)
        : null;
      res.json(
        await gerarIndicadoresIrrigacao({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          codEquipamento: queryStr(req, "codEquipamento") || queryStr(req, "equipamento"),
          codEquipamentos,
          codFazenda: queryStr(req, "codFazenda") || queryStr(req, "fazenda"),
          codTalhao,
          codFazendas,
          codTalhoes,
          campo: queryStr(req, "campo"),
          tipoEquipamento: queryStr(req, "tipoEquipamento") || queryStr(req, "tipo"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/irrigacao/dashboard", async (req, res) => {
    try {
      const sistemasRaw = req.query.sistema ?? req.query.sistemas;
      const sistemas = Array.isArray(sistemasRaw)
        ? sistemasRaw.map(String)
        : typeof sistemasRaw === "string" && sistemasRaw
          ? sistemasRaw.split(",").map((s) => s.trim()).filter(Boolean)
          : [];
      res.json(
        await gerarIrrigacaoDashboard({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          sistemas,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-materiais/dashboard/opcoes", async (req, res) => {
    try {
      res.json(
        await listarOpcoesDashboardMateriais({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-materiais/dashboard/grupos", async (_req, res) => {
    try {
      res.json(await listarGruposMaterialDashboard());
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-materiais/dashboard", async (req, res) => {
    try {
      res.json(
        await gerarDashboardMateriais({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          solicitantes: queryTextList(req, "solicitante"),
          situacoes: queryTextList(req, "situacao"),
          gruposOperacionais: queryTextList(req, "grupoOperacional"),
          gruposMaterial: queryTextList(req, "grupoMaterial"),
          tiposSolicitacao: queryTextList(req, "tipoSolicitacao"),
          fornecedores: queryTextList(req, "fornecedor"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-materiais/acompanhamento-pedido", async (req, res) => {
    try {
      res.json(
        await gerarAcompanhamentoPedido({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          busca: queryStr(req, "busca"),
          campoPesquisa: queryStr(req, "campoPesquisa"),
          solicitantes: queryTextList(req, "solicitante"),
          situacoes: queryTextList(req, "situacao"),
          gruposOperacionais: queryTextList(req, "grupoOperacional"),
          gruposMaterial: queryTextList(req, "grupoMaterial"),
          tiposSolicitacao: queryTextList(req, "tipoSolicitacao"),
          fornecedores: queryTextList(req, "fornecedor"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-materiais/pendencias/:material", async (req, res) => {
    const codigo = Number(req.params.material);
    if (!Number.isSafeInteger(codigo) || codigo <= 0) return res.status(400).json({ error: "Material inválido." });
    try { res.json(await listarPendenciasMaterial(codigo)); } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/gestao-materiais", async (req, res) => {
    try {
      const tiposRaw = req.query.tipo ?? req.query.tipos;
      const tipos = Array.isArray(tiposRaw)
        ? tiposRaw.map(String)
        : tiposRaw != null
          ? [String(tiposRaw)]
          : undefined;
      res.json(
        await gerarGestaoMateriais({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          tipos,
          almoxarifado: queryStr(req, "almoxarifado") || queryStr(req, "almox"),
          codMateriais: queryNumList(req, "codMaterial", "material", "codMateriais", "materiais"),
          codObjetoCusto: queryStr(req, "codObjetoCusto") || queryStr(req, "objetoCusto"),
          mesesEstoque: queryStr(req, "mesesEstoque"),
          mesesSugerida: queryStr(req, "mesesSugerida"),
          familia: queryStr(req, "familia") === "45" ? 45 : undefined,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-materiais/opcoes", async (req, res) => {
    try {
      res.json(await listarGestaoMateriaisOpcoes(queryStr(req, "familia") === "45" ? 45 : undefined));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/manutencao-programada", async (_req, res) => {
    try {
      const config = readManutencaoConfig();
      res.json(
        await gerarQuadroManutencaoProgramada({
          planosPorCategoria: planosPorCategoriaFromConfig(config),
          dependenciasPorCategoria: dependenciasPorCategoriaFromConfig(config),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/manutencao-programada/config", (_req, res) => {
    try {
      res.json(readManutencaoConfig());
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/indicadores/manutencao-programada/config", (req, res) => {
    try {
      const ignoredComponents = Array.isArray(req.body?.ignoredComponents)
        ? req.body.ignoredComponents.map(String)
        : [];
      const categoryTracking =
        req.body?.categoryTracking && typeof req.body.categoryTracking === "object" && !Array.isArray(req.body.categoryTracking)
          ? req.body.categoryTracking as Record<string, string>
          : {};
      const categoryPlanIds =
        req.body?.categoryPlanIds && typeof req.body.categoryPlanIds === "object" && !Array.isArray(req.body.categoryPlanIds)
          ? Object.fromEntries(
              Object.entries(req.body.categoryPlanIds as Record<string, unknown>).map(([key, value]) => [
                key,
                Number(value),
              ]),
            )
          : {};
      const categoryPlanDependencias =
        req.body?.categoryPlanDependencias &&
        typeof req.body.categoryPlanDependencias === "object" &&
        !Array.isArray(req.body.categoryPlanDependencias)
          ? (req.body.categoryPlanDependencias as Record<string, number[]>)
          : {};
      res.json(saveManutencaoConfig({ ignoredComponents, categoryTracking, categoryPlanIds, categoryPlanDependencias }));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/manutencao-programada/planos", async (_req, res) => {
    try {
      res.json({ planos: await listarPlanosPrevencao() });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/colheita-oleo-hidraulico", async (req, res) => {
    try {
      res.json(
        await gerarConsumoOleoHidraulico({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          safraCode: queryStr(req, "safraCode"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/lubrificacao", async (req, res) => {
    try {
      const rawAno = queryStr(req, "ano");
      res.json(
        await gerarIndicadoresLubrificacao({
          ano: rawAno != null && rawAno !== "" && Number.isFinite(Number(rawAno)) ? Number(rawAno) : null,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/indicadores/lubrificacao/programacao", (req, res) => {
    try {
      res.json(salvarProgramacoesLubrificacao(req.body?.programacoes));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-manutencao/filtros", async (_req, res) => {
    try {
      res.json(await gerarGestaoManutencaoFiltros());
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/indicadores/gestao-manutencao/tipo-local", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try {
      salvarTipoLocal(db, req.body?.numeroRequisicao, req.body?.codMaterial, req.body?.tipo, req.body?.escopo);
      res.json({ ok: true });
    } catch (e) { sendError(res, e); }
  });
  app.delete("/api/indicadores/gestao-manutencao/tipo-local", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try {
      removerTipoLocal(db, req.body?.numeroRequisicao, req.body?.codMaterial);
      res.json({ ok: true });
    } catch (e) { sendError(res, e); }
  });
  app.delete("/api/indicadores/gestao-manutencao/tipo-material-padrao", (req, res) => {
    if (!verifySessionToken(readBearerToken(req.headers.authorization))) { res.status(401).json({ error: "Sessão inválida." }); return; }
    try {
      removerTipoMaterialPadrao(db, req.body?.codMaterial);
      res.json({ ok: true });
    } catch (e) { sendError(res, e); }
  });

  app.get("/api/indicadores/gestao-manutencao", async (req, res) => {
    try {
      const rawAno = queryStr(req, "ano");
      const rawEquip = queryStr(req, "codEquipamento") || queryStr(req, "equipamento");
      const rawEquips = queryStr(req, "codEquipamentos") || queryStr(req, "equipamentos");
      const rawTipo = queryStr(req, "codTipoEquipamento") || queryStr(req, "codTipo");
      const codEquipamentos = rawEquips
        ? rawEquips
            .split(",")
            .map((item) => Number(item.trim()))
            .filter((item) => Number.isFinite(item) && item > 0)
        : null;
      res.json(
        await gerarGestaoManutencao({
          ano: rawAno != null && Number.isFinite(Number(rawAno)) ? Number(rawAno) : null,
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          categoria: queryStr(req, "categoria"),
          codTipoEquipamento:
            rawTipo != null && rawTipo !== "" && Number.isFinite(Number(rawTipo)) ? Number(rawTipo) : null,
          codEquipamento:
            rawEquip != null && rawEquip !== "" && Number.isFinite(Number(rawEquip)) ? Number(rawEquip) : null,
          codEquipamentos,
          tipoMaterial: queryStr(req, "tipoMaterial"),
          codObjetoCusto:
            queryStr(req, "codObjetoCusto") != null && Number.isFinite(Number(queryStr(req, "codObjetoCusto")))
              ? Number(queryStr(req, "codObjetoCusto"))
              : null,
          modo: queryStr(req, "modo") === "custo" ? "custo" : "indicadores",
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-manutencao/os", async (req, res) => {
    try {
      const anoOs = Number(queryStr(req, "ano") ?? queryStr(req, "anoOs"));
      const numeroOs = Number(
        queryStr(req, "numero") ?? queryStr(req, "numeroOs") ?? queryStr(req, "os"),
      );
      res.json(await loadOsFalhaDetalhe(anoOs, numeroOs));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/gestao-manutencao/config", (_req, res) => {
    try {
      res.json(readGestaoManutencaoConfig());
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/indicadores/gestao-manutencao/config", (req, res) => {
    try {
      res.json(
        saveGestaoManutencaoConfig({
          metaMttrHoras: req.body?.metaMttrHoras,
          metaMtbfHoras: req.body?.metaMtbfHoras,
          metaDisponibilidade: req.body?.metaDisponibilidade,
          metasPorTipo: req.body?.metasPorTipo,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/indicadores/manutencao-programada/componentes", async (req, res) => {
    try {
      const raw = queryStr(req, "codEquipamento");
      const codEquipamento = raw != null && raw !== "" ? Number(raw) : null;
      res.json(
        await gerarComponentesManutencaoProgramada(
          codEquipamento != null && Number.isFinite(codEquipamento) ? codEquipamento : null,
        ),
      );
    } catch (e) {
      sendError(res, e);
    }
  });
}
