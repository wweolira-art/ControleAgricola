import type { Express, Request, Response } from "express";
import { invalidarCacheCompactacao } from "./indicadores/compactacao-solo.js";
import {
  atualizarCodEquipamentoCaminhao,
  listarCaminhoesDistinct,
  listarEntradaCanaCaminhao,
  salvarEntradaCanaCaminhaoOps,
} from "./colheita/entrada-cana-caminhao-list.js";
import {
  atualizarCodEquipamentoMaquina,
  corrigirEquipamentoLinhasMaquina,
  listarEntradaCanaMaquinaList,
  listarMaquinasDistinct,
} from "./colheita/entrada-cana-maquina-list.js";
import { listarHorasMaquina, listarTiposHorasMaquina } from "./colheita/horas-maquina.js";
import {
  enviarHorasCoa,
  excluirHorasRegistro,
  listarHorasCoa,
  ultimasHorasAntes,
} from "./colheita/horas-maquina-entrada.js";
import { listarLiberacaoColheita, listarLiberacaoColheitaOpcoes } from "./colheita/liberacao-colheita.js";
import {
  listarEquipamentosTerceiro,
  listarCaminhaoTerceiro,
  removerCaminhaoTerceiro,
  removerEquipamentoTerceiro,
  salvarCaminhaoTerceiro,
  salvarEquipamentoTerceiro,
} from "./colheita/caminhao-terceiro.js";
import {
  gerarResumoTransporteCana,
  listarRateioProdutosResumoTransporte,
  listarResumoTransporteOpcoes,
  salvarRateioProdutosResumoTransporte,
  salvarCombustivelManualResumoTransporte,
} from "./colheita/resumo-transporte-cana.js";
import { encerrarOrdensColheitaPorPeriodo } from "./colheita/encerramento-ordem-colheita.js";
import { listarPrecoRaio, salvarPrecoRaio } from "./colheita/preco-raio.js";
import { listarPeriodosMotoristasCanavieiros, obterMotoristasCanavieiros, salvarMotoristasCanavieiros, tabelasMotoristasOcultas, ocultarTabelaMotoristas } from "./colheita/motoristas-canavieiros.js";
import {
  listarFazendaUsina,
  listarFazendasEntrada,
  listarFazendasSistema,
  salvarFazendaUsina,
} from "./colheita/fazenda-usina.js";
import {
  atualizarPenetrometroCadastro,
  importarPenetrometroCsv,
  listarPenetrometro,
  previewPenetrometroCsv,
} from "./colheita/penetrometro.js";
import {
  excluirCadastroFuncionarioEquipamento,
  excluirFaixaPrecoProducao,
  gerarFechamentoProducao,
  listarCadastrosFuncionarioEquipamento,
  listarFaixasPrecoProducao,
  salvarCadastroFuncionarioEquipamento,
  salvarFaixaPrecoProducao,
} from "./colheita/fechamento-producao.js";
import { readBearerToken, verifySessionToken } from "./auth.js";
import { listarTempoPatioDetalhado } from "./colheita/entrada-cana-tempo-patio-list.js";
import { db } from "./db.js";
import { criarCadastroFrentistas } from "./colheita/frentistas-transporte.js";
import { canAccessPermission, canEditPermission, siteGroupPermissionKey } from "./permissions.js";

function queryStr(req: Request, key: string) {
  const v = req.query[key];
  return v != null && String(v).trim() !== "" ? String(v) : null;
}

function queryList(req: Request, ...keys: string[]) {
  const values: string[] = [];
  for (const key of keys) {
    const raw = req.query[key];
    if (raw == null) continue;
    const parts = Array.isArray(raw) ? raw : String(raw).split(/[,;]/);
    for (const part of parts) {
      const trimmed = String(part).trim();
      if (trimmed) values.push(trimmed);
    }
  }
  return values.length ? [...new Set(values)] : null;
}

function queryBool(req: Request, key: string) {
  const v = queryStr(req, key);
  if (!v) return false;
  return v === "1" || v.toLowerCase() === "true" || v.toLowerCase() === "yes" || v.toLowerCase() === "sim";
}

function sendError(res: Response, err: unknown) {
  const status = err && typeof err === "object" && "status" in err ? Number((err as { status: number }).status) : 500;
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: err instanceof Error ? err.message : String(err),
  });
}

export function registerColheitaRoutes(app: Express) {
  const frentistasTransporte = criarCadastroFrentistas(db);
  app.get("/api/resumo-transporte-cana/frentistas", (_req, res) => {
    try { res.json(frentistasTransporte.listar()); } catch (e) { sendError(res, e); }
  });
  app.put("/api/resumo-transporte-cana/frentistas/:id/combustivel", (req, res) => {
    try { res.json(frentistasTransporte.salvarCombustivel(req.params.id, req.body?.dataInicio, req.body?.dataFim, req.body?.valor)); } catch (e) { sendError(res, e); }
  });
  app.post("/api/resumo-transporte-cana/frentistas", (req, res) => {
    try { res.json(frentistasTransporte.salvar(req.body?.nome)); } catch (e) { sendError(res, e); }
  });
  app.put("/api/resumo-transporte-cana/frentistas/:id", (req, res) => {
    try { res.json(frentistasTransporte.salvar(req.body?.nome, req.params.id)); } catch (e) { sendError(res, e); }
  });
  app.delete("/api/resumo-transporte-cana/frentistas/:id", (req, res) => {
    try { res.json(frentistasTransporte.excluir(req.params.id)); } catch (e) { sendError(res, e); }
  });
  app.get("/api/resumo-transporte-cana/caminhoes-frentistas", (_req, res) => {
    try { res.json({ vinculos: frentistasTransporte.vinculos(), caminhoes: frentistasTransporte.caminhoes() }); } catch (e) { sendError(res, e); }
  });
  app.put("/api/resumo-transporte-cana/caminhoes-frentistas", (req, res) => {
    try { res.json(frentistasTransporte.vincular(req.body?.caminhao, req.body?.frentistaId)); } catch (e) { sendError(res, e); }
  });
  app.delete("/api/resumo-transporte-cana/caminhoes-frentistas/:caminhao", (req, res) => {
    try { res.json(frentistasTransporte.desvincular(req.params.caminhao)); } catch (e) { sendError(res, e); }
  });
  app.get("/api/entrada-cana-tempo-patio", async (req, res) => {
    const user = verifySessionToken(readBearerToken(req.headers.authorization));
    if (!user) return res.status(401).json({error:"Sessão expirada ou inválida."});
    const grupo = db.prepare("SELECT id FROM external_site_groups WHERE native_key='gestao-colheita' LIMIT 1").get() as {id:number} | undefined;
    const permissoes = user.permissions ?? [];
    if (permissoes.length && !permissoes.includes("admin")) {
      const chaveGrupo = grupo ? siteGroupPermissionKey(grupo.id) : "";
      const internas = permissoes.filter(p => p.startsWith("nativeTab:gestao-colheita:") && !p.endsWith(":edit"));
      const acesso = chaveGrupo && canAccessPermission(permissoes, chaveGrupo) && (canEditPermission(permissoes, chaveGrupo) || !internas.length || internas.includes("nativeTab:gestao-colheita:import"));
      if (!acesso) return res.status(403).json({error:"Sem acesso à consulta de importações."});
    }
    try { return res.json(await listarTempoPatioDetalhado({dataInicio:queryStr(req,"dataInicio") ?? "",dataFim:queryStr(req,"dataFim") ?? ""})); }
    catch (e) { return sendError(res,e); }
  });
  app.get("/api/entrada-cana-caminhao/caminhoes", async (req, res) => {
    try {
      res.json(
        await listarCaminhoesDistinct({
          limit: queryStr(req, "limit"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/entrada-cana-caminhao/atualizar-equipamento", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        await atualizarCodEquipamentoCaminhao({
          caminhao: (body.caminhao ?? req.query.caminhao) as string | number | null,
          dataInicio: (body.dataInicio ?? req.query.dataInicio) as string | null,
          dataFim: (body.dataFim ?? req.query.dataFim) as string | null,
          codEquipamento: (body.codEquipamento ?? body.cod_equipamento ?? req.query.codEquipamento) as string | number | null,
          limpar: body.limpar === true || body.limpar === "true",
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/entrada-cana-caminhao", async (req, res) => {
    try {
      res.json(
        await listarEntradaCanaCaminhao({
          busca: queryStr(req, "busca") || queryStr(req, "q"),
          limit: queryStr(req, "limit"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          pesagem: queryStr(req, "pesagem"),
          guia: queryStr(req, "guia"),
          caminhao: queryStr(req, "caminhao"),
          somenteLocal: queryStr(req, "somenteLocal") === "1",
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/entrada-cana-caminhao/ops", (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        salvarEntradaCanaCaminhaoOps({
          pesagem: body.pesagem as string | number | null,
          guia: body.guia as string | number | null,
          ops: body.ops as Parameters<typeof salvarEntradaCanaCaminhaoOps>[0]["ops"],
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/producao-operador/fechamento", async (req, res) => {
    try {
      res.json(await gerarFechamentoProducao(queryStr(req, "dataInicio") || "", queryStr(req, "dataFim") || ""));
    } catch (e) { sendError(res, e); }
  });

  app.get("/api/producao-operador/funcionario-equipamento", (_req, res) => {
    try { res.json({ dados: listarCadastrosFuncionarioEquipamento() }); } catch (e) { sendError(res, e); }
  });
  app.post("/api/producao-operador/funcionario-equipamento", (req, res) => {
    try { res.json(salvarCadastroFuncionarioEquipamento((req.body || {}) as Record<string, unknown>)); } catch (e) { sendError(res, e); }
  });
  app.delete("/api/producao-operador/funcionario-equipamento/:id", (req, res) => {
    try { excluirCadastroFuncionarioEquipamento(Number(req.params.id)); res.json({ ok: true }); } catch (e) { sendError(res, e); }
  });

  app.get("/api/producao-operador/faixas-preco", (_req, res) => {
    try { res.json({ dados: listarFaixasPrecoProducao() }); } catch (e) { sendError(res, e); }
  });
  app.post("/api/producao-operador/faixas-preco", (req, res) => {
    try { res.json(salvarFaixaPrecoProducao((req.body || {}) as Record<string, unknown>)); } catch (e) { sendError(res, e); }
  });
  app.delete("/api/producao-operador/faixas-preco/:id", (req, res) => {
    try { excluirFaixaPrecoProducao(Number(req.params.id)); res.json({ ok: true }); } catch (e) { sendError(res, e); }
  });

  app.get("/api/entrada-cana-maquina/maquinas", async (req, res) => {
    try {
      res.json(
        await listarMaquinasDistinct({
          limit: queryStr(req, "limit"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/entrada-cana-maquina/atualizar-equipamento", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        await atualizarCodEquipamentoMaquina({
          maquina: (body.maquina ?? req.query.maquina) as string | number | null,
          dataInicio: (body.dataInicio ?? req.query.dataInicio) as string | null,
          dataFim: (body.dataFim ?? req.query.dataFim) as string | null,
          codEquipamento: (body.codEquipamento ?? body.cod_equipamento ?? req.query.codEquipamento) as string | number | null,
          limpar: body.limpar === true || body.limpar === "true",
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/entrada-cana-maquina/corrigir-equipamento", (req, res) => {
    try { res.json(corrigirEquipamentoLinhasMaquina(req.body?.chaves, req.body?.codEquipamento)); }
    catch (e) { sendError(res, e); }
  });

  app.get("/api/entrada-cana-maquina", async (req, res) => {
    try {
      res.json(
        await listarEntradaCanaMaquinaList({
          busca: queryStr(req, "busca") || queryStr(req, "q"),
          limit: queryStr(req, "limit"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          maquina: queryStr(req, "maquina"),
          somenteColhedeiras: queryStr(req, "somenteColhedeiras") === "1",
          somenteLocal: queryStr(req, "somenteLocal") === "1",
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/horas-maquina", async (req, res) => {
    try {
      const rawTipo = queryStr(req, "codTipoEquipamento") || queryStr(req, "codTipo");
      res.json(
        await listarHorasMaquina({
          busca: queryStr(req, "busca") || queryStr(req, "q"),
          limit: queryStr(req, "limit"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          equipamento: queryStr(req, "equipamento"),
          codTipoEquipamento:
            rawTipo != null && rawTipo !== "" && Number.isFinite(Number(rawTipo)) ? Number(rawTipo) : null,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.delete("/api/horas-maquina/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id === 0) {
        res.status(400).json({ error: "Identificador do lançamento inválido." });
        return;
      }
      await excluirHorasRegistro(id);
      res.json({ ok: true });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/liberacao-colheita/opcoes", async (req, res) => {
    try {
      res.json(
        await listarLiberacaoColheitaOpcoes({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra") || "25/26",
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/liberacao-colheita", async (req, res) => {
    try {
      res.json(
        await listarLiberacaoColheita({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra") || "25/26",
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          busca: queryStr(req, "busca") || queryStr(req, "q"),
          codFazendas: queryList(req, "codFazenda", "codFazendas"),
          fazendas: queryList(req, "fazenda", "fazendas"),
          talhoes: queryList(req, "talhao", "talhoes"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/colheita/encerrar-ordens", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const user = verifySessionToken(readBearerToken(req.headers.authorization));
      const usuarioEncerramento =
        String(body.usuarioEncerramento ?? user?.nome ?? user?.email ?? "SISTEMA")
          .trim()
          .toUpperCase()
          .replace(/\s+/g, "") || "SISTEMA";

      res.json(
        await encerrarOrdensColheitaPorPeriodo({
          dataInicio: String(body.dataInicio ?? ""),
          dataFim: String(body.dataFim ?? ""),
          dataEncerramento: String(body.dataEncerramento ?? body.dataFim ?? ""),
          obsEncerramento: String(body.obsEncerramento ?? "Encerrado"),
          usuarioEncerramento,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/colheita/caminhao-terceiro", async (req, res) => {
    try {
      res.json({
        dados: listarCaminhaoTerceiro({
          caminhao: queryStr(req, "caminhao"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
        }),
      });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/colheita/caminhao-terceiro", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        salvarCaminhaoTerceiro({
          caminhao: (body.caminhao ?? req.query.caminhao) as string | number | null,
          nomeTerceiro: (body.nomeTerceiro ?? body.nome_terceiro) as string | null,
          dataInicio: (body.dataInicio ?? req.query.dataInicio) as string | null,
          dataFim: (body.dataFim ?? req.query.dataFim) as string | null,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.delete("/api/colheita/caminhao-terceiro/:id", async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) {
        res.status(400).json({ error: "ID inválido." });
        return;
      }
      res.json(removerCaminhaoTerceiro(id));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/colheita/equipamento-terceiro", async (req, res) => {
    try {
      res.json({ dados: listarEquipamentosTerceiro({ busca: queryStr(req, "busca") || queryStr(req, "q") }) });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/colheita/equipamento-terceiro", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        salvarEquipamentoTerceiro({
          codEquipamento: (body.codEquipamento ?? body.cod_equipamento ?? req.query.codEquipamento) as string | number | null,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.delete("/api/colheita/equipamento-terceiro/:codEquipamento", async (req, res) => {
    try {
      res.json(removerEquipamentoTerceiro(req.params.codEquipamento));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/resumo-transporte-cana/opcoes", async (req, res) => {
    try {
      res.json(
        await listarResumoTransporteOpcoes({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          modo: queryStr(req, "modo"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/resumo-transporte-cana", async (req, res) => {
    try {
      res.json(
        await gerarResumoTransporteCana({
          safraCode: queryStr(req, "safraCode") || queryStr(req, "safra"),
          reportSafraCode: queryStr(req, "reportSafraCode") || queryStr(req, "reportSafra"),
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          refDate: queryStr(req, "refDate"),
          caminhoes: queryList(req, "caminhao", "caminhoes"),
          terceiros: queryList(req, "terceiro", "terceiros"),
          frentistaId: queryStr(req, "frentistaId"),
          modo: queryStr(req, "modo"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/resumo-transporte-cana/combustivel", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        salvarCombustivelManualResumoTransporte({
          dataInicio: (body.dataInicio ?? req.query.dataInicio) as string | null,
          dataFim: (body.dataFim ?? req.query.dataFim) as string | null,
          modo: (body.modo ?? req.query.modo) as string | null,
          valor: (body.valor ?? req.query.valor) as number | string | null,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/resumo-transporte-cana/rateio-produtos", (_req, res) => {
    try {
      res.json(listarRateioProdutosResumoTransporte());
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/resumo-transporte-cana/rateio-produtos", (req, res) => {
    try {
      const produtos = Array.isArray(req.body?.produtos) ? req.body.produtos : [];
      res.json(salvarRateioProdutosResumoTransporte(produtos));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/fazenda-usina/fazendas-entrada", async (req, res) => {
    try {
      res.json(
        await listarFazendasEntrada({
          dataInicio: queryStr(req, "dataInicio"),
          dataFim: queryStr(req, "dataFim"),
          busca: queryStr(req, "busca"),
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/fazenda-usina/sistema", async (req, res) => {
    try {
      res.json(await listarFazendasSistema({ busca: queryStr(req, "busca") }));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/fazenda-usina", async (req, res) => {
    try {
      res.json(await listarFazendaUsina({ busca: queryStr(req, "busca"), limit: queryStr(req, "limit") }));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/colheita/motoristas-canavieiros", (req, res) => {
    try {
      res.json(obterMotoristasCanavieiros(queryStr(req, "dataInicio"), queryStr(req, "dataFim")));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/colheita/motoristas-canavieiros/tabelas-ocultas", (_req, res) => {
    try { res.json({ ocultas: tabelasMotoristasOcultas() }); }
    catch (e) { sendError(res, e); }
  });
  app.put("/api/colheita/motoristas-canavieiros/tabelas-ocultas", (req, res) => {
    try { res.json({ ocultas: ocultarTabelaMotoristas(req.body?.equipTag, req.body?.ocultar) }); }
    catch (e) { sendError(res, e); }
  });

  app.get("/api/colheita/motoristas-canavieiros/periodos", (_req, res) => {
    try {
      res.json({ dados: listarPeriodosMotoristasCanavieiros(queryStr(_req, "ano")) });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.put("/api/colheita/motoristas-canavieiros", (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        salvarMotoristasCanavieiros({
          dataInicio: body.dataInicio ?? req.query.dataInicio,
          dataFim: body.dataFim ?? req.query.dataFim,
          grupos: body.grupos,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/preco-raio", async (req, res) => {
    try {
      res.json(await listarPrecoRaio({
        limit: queryStr(req, "limit"),
        dataInicio: queryStr(req, "dataInicio"),
        dataFim: queryStr(req, "dataFim"),
        todos: queryStr(req, "todos") === "true",
      }));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/preco-raio/salvar", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(await salvarPrecoRaio({
        raio: body.raio as string | number | null,
        preco: (body.preco ?? body.producao) as string | number | null,
        dataInicio: (body.dataInicio ?? body.datainicio) as string | null,
        dataFinal: (body.dataFinal ?? body.datafinal) as string | null,
        selfHref: body.selfHref as string | null,
      }));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/colheita/penetrometro", async (req, res) => {
    try {
      const limit = Number(queryStr(req, "limit") ?? 200);
      res.json(await listarPenetrometro(Number.isFinite(limit) ? limit : 200));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/colheita/penetrometro/preview", (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(previewPenetrometroCsv(String(body.csv ?? "")));
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/colheita/penetrometro/import", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const result = await importarPenetrometroCsv(String(body.csv ?? ""));
      if (result.inseridos + result.atualizados > 0) invalidarCacheCompactacao();
      res.json(result);
    } catch (e) {
      sendError(res, e);
    }
  });

  app.patch("/api/colheita/penetrometro/:idUnico", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const result = await atualizarPenetrometroCadastro({
          idUnico: req.params.idUnico,
          campo: body.campo as string | null,
          fazenda: body.fazenda as string | null,
          lote: body.lote as string | number | null,
        });
      invalidarCacheCompactacao();
      res.json(result);
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/fazenda-usina/salvar", async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      res.json(
        await salvarFazendaUsina({
          descricaoUsina: body.descricaoUsina as string | null,
          fazenda: body.fazenda as string | null,
          codSistema: (body.codSistema ?? body.cod_sistema) as string | number | null,
          raio: body.raio as string | number | null,
          limpar: body.limpar === true,
        }),
      );
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/horas-maquina/tipos", async (_req, res) => {
    try {
      res.json({ tipos: await listarTiposHorasMaquina() });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.get("/api/horas-maquina/coa", async (req, res) => {
    try {
      res.json({
        ok: true,
        ...(await listarHorasCoa({
          dataInicio: queryStr(req, "dataInicio") || queryStr(req, "data_inicio"),
          dataFim: queryStr(req, "dataFim") || queryStr(req, "data_fim"),
          turno: queryStr(req, "turno"),
          equipamento: queryStr(req, "equipamento"),
          codTipoEquipamento: queryStr(req, "codTipoEquipamento") ? Number(queryStr(req, "codTipoEquipamento")) : null,
        })),
      });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/horas-maquina/ultima-antes", async (req, res) => {
    try {
      const body = (req.body || {}) as { data?: string; turno?: string; equipamentos?: unknown[] };
      const data = String(body.data || "").slice(0, 10);
      const turno = String(body.turno || "").trim().toUpperCase();
      const equipamentos = (body.equipamentos ?? [])
        .map((c) => Number(c))
        .filter((n) => Number.isFinite(n));
      if (!data || !turno) {
        res.status(400).json({ error: "Data e turno são obrigatórios." });
        return;
      }
      res.json({ ok: true, ultimas: await ultimasHorasAntes(data, turno, equipamentos) });
    } catch (e) {
      sendError(res, e);
    }
  });

  app.post("/api/horas-maquina/enviar-coa", async (req, res) => {
    try {
      const result = await enviarHorasCoa((req.body || {}) as { data: string; turno: string; equipamentos?: [] });
      res.json(result);
    } catch (e) {
      sendError(res, e);
    }
  });
}
