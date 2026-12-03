import assert from "node:assert/strict";
import { test } from "node:test";
import { seriesAreasRealizadas } from "./areas-realizadas-serie.js";

test("organiza as áreas por centro e mês, inclusive na virada da safra", () => {
  const areas = seriesAreasRealizadas([
    { centro: "P.SOLO", anomes: 202609, valor: 10 },
    { centro: "P.SOLO", anomes: 202609, valor: 2 },
    { centro: "T.C.S.", anomes: 202701, valor: 15 },
    { centro: "PLANTIO", anomes: 202708, valor: 20 },
    { centro: "PLANTIO", anomes: 202708, valor: 7 },
    { centro: "CORTE SEMENTE", anomes: 202608, valor: 99 },
    { centro: "CORTE SEMENTE", anomes: 202709, valor: 99 },
  ], 2026);
  assert.equal(areas["P.SOLO"][0], 12);
  assert.equal(areas["T.C.S."][4], 15);
  assert.equal(areas.PLANTIO[11], 27);
  assert.equal(areas["CORTE SEMENTE"].reduce((sum, value) => sum + value, 0), 0);
});
