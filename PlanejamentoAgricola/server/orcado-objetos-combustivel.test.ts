import assert from "node:assert/strict";
import { test } from "node:test";
import { detalharObjetosCombustivel } from "./orcado-objetos-combustivel.js";
import type { CompareViewRow } from "../src/lib/reportAggregate.js";

function row(key: string, label: string, sources: CompareViewRow[] = []): CompareViewRow {
  return { key, label, orcado: Array(12).fill(0), realizado: Array(12).fill(0), variacao: Array(12).fill(0), orcadoTotal: 0, realizadoTotal: 0, variacaoTotal: 0, sources };
}

test("detalha o empenho de combustível por objeto e mês sem alterar outros grupos", () => {
  const fuel = row("grupo-1", "DESPESAS C/ COMBUSTÍVEIS E LUBRIFICANTES", [row("empenho-1-250", "250 - Óleo diesel")]);
  const other = row("grupo-2", "DESPESAS C/ MANUTENÇÃO", [row("empenho-2-250", "Outro")]);
  const result = detalharObjetosCombustivel([fuel, other], [
    { grupo: "1", empenho: "250", objeto: "122", descricao: "Tratores", mes: 0, orcado: 100, realizado: 70 },
    { grupo: "1", empenho: "250", objeto: "122", descricao: "Tratores", mes: 1, orcado: 40, realizado: 30 },
    { grupo: "1", empenho: "250", objeto: "123", descricao: "Caminhões", mes: 0, orcado: 20, realizado: 10 },
  ]);
  const objetos = result[0].sources![0].sources!;
  assert.equal(objetos.length, 2);
  assert.equal(objetos[0].label, "122 — Tratores");
  assert.deepEqual(objetos[0].orcado.slice(0, 2), [100, 40]);
  assert.deepEqual(objetos[0].realizado.slice(0, 2), [70, 30]);
  assert.equal(objetos[0].variacaoTotal, -40);
  assert.equal(result[1], other);
});
