import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { AviacaoMapaData } from "../src/api";
import { montarRelatorioAviacao, areaPoligonosHa, agruparAplicacoesPorFazenda, agruparAplicacoesPorServico, totalAreaAplicacoes } from "../src/lib/aviacao-relatorio";

const quadrado = (x1: number, y1: number, x2: number, y2: number) => [[[x1,y1],[x2,y1],[x2,y2],[x1,y2],[x1,y1]]];
test("calcula área dentro do talhão e une faixas sobrepostas", () => {
  const talhao = { codFazenda: 10, codTalhao: 2, fazenda: "Teste", data: "2026-12-10", servico: "Adubo" };
  const dados = {
    geojson: { type: "FeatureCollection", features: [{ type: "Feature", properties: { Cod_fazend: 10, Lote: 2 }, geometry: { type: "Polygon", coordinates: quadrado(0,0,0.02,0.01) } }] },
    voos: [{ id: "voo", arquivo: "voo.kml", data: talhao.data, servicoLegado: "", importadoEm: "", talhoes: [talhao], features: [
      { type: "Feature", properties: { tipo: "aplicacao", nome: "", talhoes: [talhao] }, geometry: { type: "Polygon", coordinates: quadrado(-0.01,0,0.015,0.01) } },
      { type: "Feature", properties: { tipo: "aplicacao", nome: "", talhoes: [talhao] }, geometry: { type: "Polygon", coordinates: quadrado(0.01,0,0.03,0.01) } },
    ] }],
  } as AviacaoMapaData;
  const resultado = montarRelatorioAviacao(dados, new Set());
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].servico, "Adubo");
  const esperado = areaPoligonosHa([quadrado(0,0,0.02,0.01)] as Parameters<typeof areaPoligonosHa>[0]);
  assert.ok(Math.abs(resultado[0].areaHa! - esperado) < 0.001);
  assert.equal(montarRelatorioAviacao(dados, new Set([99])).length, 0);
  assert.equal(montarRelatorioAviacao(dados, new Set([10, 99])).length, 1);
  const grupos = agruparAplicacoesPorFazenda([...resultado, { ...resultado[0], codFazenda: 11, fazenda: "Outra", codTalhao: 3 }]);
  assert.deepEqual(grupos.map((grupo) => [grupo.codigo, grupo.linhas.length]), [[11, 1], [10, 1]]);
  const total = totalAreaAplicacoes([{ ...resultado[0], areaHa: 1.25 }, { ...resultado[0], areaHa: 2.5 }, { ...resultado[0], areaHa: null }]);
  assert.deepEqual(total, { areaTotalHa: 3.75, areasIndisponiveis: 1 });
  assert.deepEqual(totalAreaAplicacoes([{ ...resultado[0], areaHa: null }]), { areaTotalHa: null, areasIndisponiveis: 1 });
  const servicos = agruparAplicacoesPorServico([{ ...resultado[0], areaHa: 1 }, { ...resultado[0], areaHa: 2 }, { ...resultado[0], areaHa: null, servico: "Outro" }]);
  assert.deepEqual(servicos, [{ servico: "Adubo", areaTotalHa: 3, areasIndisponiveis: 0 }, { servico: "Outro", areaTotalHa: null, areasIndisponiveis: 1 }]);
  const outroTalhao = { ...talhao, codFazenda: 11, codTalhao: 3, fazenda: "Outra" };
  dados.voos[0].talhoes.push(outroTalhao);
  dados.geojson.features.push({ type: "Feature", properties: { Cod_fazend: 11, Lote: 3 }, geometry: { type: "Polygon", coordinates: quadrado(0,0,0.02,0.01) } });
  dados.voos[0].features[0].properties.talhoes.push(outroTalhao);
  assert.deepEqual(montarRelatorioAviacao(dados, new Set([10, 11])).map((row) => row.codFazenda).sort(), [10, 11]);
  assert.deepEqual(montarRelatorioAviacao(dados, new Set([11])).map((row) => row.codFazenda), [11]);
});
