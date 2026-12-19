import assert from "node:assert/strict";
import test from "node:test";
import { resumirChuva, variacao } from "../../src/lib/chuvaBiometria";

const leitura = (DIA: string, MM: number, FAZENDA = 1) => ({ DIA, MM, FAZENDA });

test("compara até a mesma data e preserva o período da biometria", () => {
  const r = resumirChuva([
    leitura("2025-01-10", 10), leitura("2025-03-11", 30), leitura("2025-12-31", 35),
    leitura("2026-01-02", 5), leitura("2026-03-10", 10), leitura("2026-03-11", 20),
  ], new Set([1]), "2026-03-01", "2026-03-10", "2026-03-10");
  assert.equal(r.atual[3], 35);
  assert.equal(r.atual[6], 10);
  assert.equal(r.atual.length, 12);
  assert.equal(r.somaAnterior, 10);
  assert.equal(r.somaAtual, 50);
  assert.equal(variacao(r.somaAnterior, r.somaAtual), 400);
  assert.equal(r.periodo, 10);
  assert.equal(r.totais.get(1), 10);
});

test("usa somente fazendas da seleção e distingue zero de mês sem leitura", () => {
  const r = resumirChuva([leitura("2026-01-01", 10), leitura("2026-01-01", 20, 2),
    leitura("2026-01-01", 100, 3), leitura("2026-01-02", 5), leitura("2026-02-01", 0)],
    new Set([1, 2]), "2026-01-01", "2026-03-31", "2026-03-31");
  assert.equal(r.atual[4], 20);
  assert.equal(r.atual[5], 0);
  assert.equal(r.atual[6], null);
  assert.equal(variacao(0, 2), null);
  assert.equal(variacao(10, 0), -100);
  assert.equal(variacao(null, 0), null);
});

test("ajusta o corte de 29 de fevereiro para o último dia do mês anterior de referência", () => {
  const r = resumirChuva([leitura("2023-02-28", 10), leitura("2023-03-01", 20)],
    new Set([1]), "2024-01-01", "2024-02-29", "2024-02-29");
  assert.equal(r.corteAnterior, "2023-02-28");
  assert.equal(r.somaAnterior, 10);
});

test("vira a safra em setembro e limita apenas os cards ao período equivalente", () => {
  const itens = [leitura("2025-08-31", 1), leitura("2025-09-01", 2),
    leitura("2026-08-31", 3), leitura("2026-09-01", 4)];
  const resumo = (hoje: string) => resumirChuva(itens, new Set([1]), "2025-08-31", hoje, hoje);
  const agosto = resumo("2026-08-31");
  assert.equal(agosto.rotuloAtual, "2025/2026");
  assert.equal(agosto.somaAtual, 5);
  const setembro = resumo("2026-09-01");
  assert.equal(setembro.rotuloAtual, "2026/2027");
  assert.equal(setembro.anterior[11], 3);
  assert.equal(setembro.somaAnterior, 2);
  assert.equal(setembro.atual[0], 4);
  assert.equal(setembro.periodo, 10);
});

test("alternar ano e safra preserva a seleção e muda os meses e os acumulados", () => {
  const itens = [leitura("2025-01-01", 10), leitura("2025-10-01", 20),
    leitura("2026-01-01", 30), leitura("2026-09-01", 40), leitura("2026-09-01", 90, 2)];
  const comparar = (modo: "ano" | "safra") =>
    resumirChuva(itens, new Set([1]), "2026-09-01", "2026-09-30", "2026-09-30", modo);
  const ano = comparar("ano"), safra = comparar("safra");
  assert.equal(ano.rotuloAtual, "2026");
  assert.equal(ano.atual[0], 30);
  assert.equal(ano.atual[8], 40);
  assert.equal(ano.somaAnterior, 10);
  assert.equal(ano.somaAtual, 70);
  assert.equal(safra.atual[0], 40);
  assert.equal(safra.somaAnterior, null);
  assert.equal(safra.somaAtual, 40);
  assert.equal(ano.periodo, safra.periodo);
});
