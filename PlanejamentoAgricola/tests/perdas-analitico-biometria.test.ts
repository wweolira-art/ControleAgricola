import assert from "node:assert/strict";
import test from "node:test";
import { montarPerdasColheitaAnalitico } from "../server/indicadores/colheita-perdas-analitico.ts";
import { montarQualidadeColheita } from "../server/indicadores/colheita-qualidade.ts";

test("percentual estimado analítico e do dashboard usam biometria e a mesma ponderação", () => {
  const base = { dataAmostra:"2026-10-02", mesRef:"2026-10", codFazenda:100, fazendaDesc:"FAZENDA", zona:1, areaAmostra:1, areaRealizada:10, meta:null, bituca:"N", talhaoEncerrado:"N", codTipoCorte:1, tipoCorteDesc:"CORTE", codEquipamento:1, equipTag:"COLHEDORA", codOperador:1, nomeOperador:"OPERADOR", codFrente:1, frenteDesc:"FRENTE", turno:"DIA", codTipoPerda:5, tipoPerdaDesc:"ESTILHA" };
  const dados = [
    {...base,chaveAmostra:"a",numeroAmostra:1,codTalhao:1,areaTalhao:10,tch:100,rendimentoagricola:100,tchPlanejado:90,tchBiometrico:80,quantidade:4},
    {...base,chaveAmostra:"b",numeroAmostra:2,codTalhao:2,areaTalhao:30,tch:120,rendimentoagricola:120,tchPlanejado:90,tchBiometrico:60,quantidade:2},
  ];
  const analitico = montarPerdasColheitaAnalitico(dados, {dataInicio:"2026-10-01",dataFim:"2026-10-31",agrupamento:"fazenda"});
  const dashboard = montarQualidadeColheita(dados);
  assert.equal(analitico.totais?.pctPerdasEst, dashboard.resumo.pctPerda);
  assert.equal(analitico.grupos[0].subtotal?.pctPerdasEst, dashboard.porFazenda[0].pctPerda);
  assert.equal(analitico.totais?.tch, 65);
  assert.equal(analitico.grupos[0].linhas.find(l => l.fazZonaTalhao.endsWith(" - 1"))?.tch, 80);
});
