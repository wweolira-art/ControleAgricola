import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { AviacaoMapaData } from "../src/api";
import { montarRelatorioAviacao, areaPoligonosHa } from "../src/lib/aviacao-relatorio";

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
  const resultado = montarRelatorioAviacao(dados, "");
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].servico, "Adubo");
  const esperado = areaPoligonosHa([quadrado(0,0,0.02,0.01)] as Parameters<typeof areaPoligonosHa>[0]);
  assert.ok(Math.abs(resultado[0].areaHa! - esperado) < 0.001);
  assert.equal(montarRelatorioAviacao(dados, "99").length, 0);
});
