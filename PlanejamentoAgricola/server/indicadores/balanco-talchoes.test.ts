import test from "node:test";
import assert from "node:assert/strict";
import {calcularBalancoTalhoes,consolidarBalancoTalhoes,type IrrigacaoDia} from "../../src/lib/balancoTalhoes";

const dia="2026-09-01";
const op:IrrigacaoDia={FAZENDA:1,TALHAO:1,DIA:dia,ID:"a",AREA:2,VOLUME:200};
const entrada={
  inicio:dia,fim:dia,hoje:"2026-09-03",modo:"historico" as const,
  lotes:[{chave:"1:1",area:10},{chave:"1:2",area:30}],
  ciclos:[{FAZENDA:1,TALHAO:1,AREA:10,PLANTIO:dia,ULTIMO_CORTE:null},
    {FAZENDA:1,TALHAO:2,AREA:30,PLANTIO:"2026-01-01",ULTIMO_CORTE:null}],
  meteo:[{fazenda:1,dia,fonte:"archive",eto:4,chuva:7}],
  historico:[{FAZENDA:1,CAMPO:"A",INICIO:dia,FIM:null}],
  chuva:[{campo:"A",dia,mm:0,pontos:["p1"]}],
  irrigacoes:[op,op],irrigacaoDisponivel:true,config:{coeficientes:{},faseMes:{}},
};
test("calcula Kc por talhão, volume sem duplicação e ponderação física",()=>{
  const ts=calcularBalancoTalhoes(entrada);
  assert.equal(ts[0].volume,200);
  assert.equal(ts[0].laminaAplicada,10);
  assert.equal(ts[0].irrigacao,2);
  assert.equal(ts[0].etc,1.6);
  assert.equal(ts[1].etc,5);
  assert.equal(ts[1].chuva,0);
  assert.equal(ts[1].dias[0].estadoIrrigacao,"Sem apontamento");
  const r=consolidarBalancoTalhoes(ts);
  assert.ok(Math.abs(r.etc!-4.15)<1e-9);
  assert.equal(r.irrigacao,0.5);
  assert.ok(Math.abs(r.saldo!-(-3.65))<1e-9);
  assert.equal(r.percentualAreaNegativa,75);
  assert.equal(r.ranking[0].talhao,2);
  assert.equal(consolidarBalancoTalhoes([ts[0]]).irrigacao,2);
});
test("chuva estimada só complementa ausências e lacunas impedem saldo completo",()=>{
  const estimado=calcularBalancoTalhoes({...entrada,chuva:[]});
  assert.equal(estimado[0].chuvaEstimada,7);
  assert.equal(estimado[0].cobertura,0);
  const faltante=calcularBalancoTalhoes({...entrada,chuva:[],meteo:[]});
  assert.equal(faltante[0].saldo,null);
  assert.equal(consolidarBalancoTalhoes(faltante).percentualAreaNegativa,null);
});
test("falha de irrigação e volume conflitante não viram zero",()=>{
  assert.equal(calcularBalancoTalhoes({...entrada,irrigacaoDisponivel:false})[0].irrigacao,null);
  const ts=calcularBalancoTalhoes({...entrada,irrigacoes:[op,{...op,VOLUME:300}]});
  assert.equal(ts[0].volume,null);
  assert.equal(ts[0].saldo,null);
});
test("fase muda diariamente e previsão não assume irrigação ausente",()=>{
  const ts=calcularBalancoTalhoes({...entrada,fim:"2026-09-02",hoje:dia,modo:"previsao",
    meteo:[{fazenda:1,dia,fonte:"forecast",eto:4,chuva:2}]});
  assert.equal(ts[1].irrigacao,null);
  assert.equal(ts[1].saldo,null);
  const ciclo=calcularBalancoTalhoes({...entrada,inicio:"2026-10-30",fim:"2026-10-31",
    hoje:"2026-11-01",irrigacoes:[]})[0];
  assert.equal(ciclo.dias[0].fase,"Inicial");
  assert.equal(ciclo.dias[1].fase,"Desenvolvimento");
});
