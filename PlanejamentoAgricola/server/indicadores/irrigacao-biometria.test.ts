import test from "node:test";
import assert from "node:assert/strict";
import { periodoIrrigacao, resumoIrrigacao, type Agua } from "../../src/lib/laminaBiometria";
import { resumirChuva } from "../../src/lib/chuvaBiometria";
import { datasSafraBiometria, safraBiometria } from "../../src/lib/periodo-biometria";

test("o seletor e as datas da aba usam a mesma safra", () => {
  const hoje = "2026-12-19";
  assert.equal(safraBiometria("2026-08-31"), "25/26");
  assert.equal(safraBiometria("2026-09-01"), "26/27");
  assert.deepEqual(datasSafraBiometria("25/26", hoje), {inicio:"2025-09-01",fim:"2026-08-31"});
  const atual = datasSafraBiometria(safraBiometria(hoje), hoje);
  assert.deepEqual(atual, {inicio:"2026-09-01",fim:hoje});
  assert.deepEqual(periodoIrrigacao(atual.inicio, atual.fim, safraBiometria(atual.fim)), atual);
});

const lote = { FAZENDA:1,TALHAO:35,HECTARES:7.03 };
const aplicacao = {...lote,DIA:"2026-09-01",NUMERO:1,ITEM:1,EQUIPAMENTO:9101,AREA:7.03,VOLUME:2460.5};
const lotes = new Map([["1:35",{areaHa:7.03}],["1:36",{areaHa:12.97}]]);
const resumo = (rows:Agua[], selecao=lotes) => resumoIrrigacao(rows,selecao,"2026-09-01","2026-12-19",new Map());

test("acumula reaplicações sem repetir a área física", () => {
  const r = resumo([35,45,60,45].map((mm,i) => ({...aplicacao,NUMERO:i+1,
    DIA:"2026-" + String(i+9).padStart(2,"0") + "-01",VOLUME:mm*70.3})),new Map([["1:35", {areaHa:7.03}]]));
  assert.equal(r.quantidade,4);
  assert.equal(r.hectares,7.03);
  assert.equal(r.area,28.12);
  assert.equal(r.mm?.toFixed(2),"185.00");
  assert.deepEqual(r.meses.map(m=>Math.round(m.mm!)),[35,45,60,45]);
});

test("área zerada usa o cadastro biométrico e talhão ausente não reduz o divisor silenciosamente", () => {
  const rows = [{...aplicacao,HECTARES:0}];
  const r = resumo(rows,new Map([["1:35",{areaHa:7.03}]]));
  assert.equal(r.hectares,7.03);
  assert.equal(r.mm?.toFixed(2),"35.00");
  assert.equal(resumo(rows).mm,null);
  assert.deepEqual(resumo(rows).semArea,["1:36"]);
});

test("pondera pela área dos talhões mesmo com aplicações parciais e exclui outras fazendas", () => {
  const r = resumo([{...aplicacao,AREA:2,VOLUME:1000},
    {...aplicacao,TALHAO:36,HECTARES:12.97,VOLUME:3000},
    {...aplicacao,FAZENDA:2}, {...aplicacao,AREA:0}, {...aplicacao,DIA:"2026-12-20"}]);
  assert.equal(r.mm,20);
  assert.equal(r.quantidade,2);
  assert.equal(r.hectares,20);
  assert.equal(r.meses[0].mm,20);
  assert.equal(r.meses[1].mm,0);
});

test("inclui a área sem irrigação e diferencia mês sem leitura de chuva zero", () => {
  const chuva = resumirChuva([{FAZENDA:1,DIA:"2026-09-10",MM:0}],new Set([1]),
    "2026-09-01","2026-10-31","2026-10-31");
  const r = resumoIrrigacao([{...aplicacao,VOLUME:2000},{...lote,TALHAO:36,HECTARES:12.97,DIA:null}],
    lotes,"2026-09-01","2026-10-31",chuva.chuvaMensal);
  assert.equal(r.mm,10);
  assert.equal(r.quantidade,1);
  assert.equal(r.meses[0].chuva,0);
  assert.equal(r.meses[1].chuva,null);
});

test("limita o período a setembro até agosto da safra escolhida", () => {
  assert.deepEqual(periodoIrrigacao("2026-08-20","2027-10-01","26/27"),
    {inicio:"2026-09-01",fim:"2027-08-31"});
});
