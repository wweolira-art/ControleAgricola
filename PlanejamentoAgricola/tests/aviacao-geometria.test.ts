import { strict as assert } from "node:assert";
import { test } from "node:test";
import { localizarAplicacao, prepararContornos } from "../server/indicadores/aviacao-geometria.ts";

const quadrado = (x: number, y: number, w: number) => [[[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]]];
test("associa uma faixa aos talhões que ela atravessa, sem incluir limites vizinhos", () => {
  const contornos = prepararContornos([
    { properties: { Cod_fazend: 10, Lote: 1, Fazenda: "A" }, geometry: { type: "Polygon", coordinates: quadrado(0,0,1) } },
    { properties: { Cod_fazend: 10, Lote: 2, Fazenda: "A" }, geometry: { type: "Polygon", coordinates: quadrado(1,0,1) } },
    { properties: { Cod_fazend: 10, Lote: 3, Fazenda: "A" }, geometry: { type: "Polygon", coordinates: quadrado(3,0,1) } },
  ]);
  assert.deepEqual(localizarAplicacao([[[0.5,0.2],[1.5,0.2],[1.5,0.8],[0.5,0.8],[0.5,0.2]]], contornos).map((t) => t.codTalhao), [1,2]);
  assert.deepEqual(localizarAplicacao(quadrado(4,0,1), contornos), []);
});
test("não atribui aplicação inteiramente dentro de um buraco do talhão", () => {
  const contornos = prepararContornos([{ properties: { Cod_fazend: 10, Lote: 1 }, geometry: { type: "Polygon", coordinates: [...quadrado(0,0,10), ...quadrado(3,3,4)] } }]);
  assert.deepEqual(localizarAplicacao(quadrado(4,4,1), contornos), []);
});
