import test from "node:test";
import assert from "node:assert/strict";
import {balancoDiario, kcDoCiclo, type CicloCana} from "../../src/lib/balancoDiario";
import {resumoIrrigacao} from "../../src/lib/laminaBiometria";

const config={coeficientes:{Inicial:"0,4"},faseMes:{}};
const ciclo:CicloCana={FAZENDA:1,TALHAO:1,PLANTIO:"2026-09-01",ULTIMO_CORTE:null};
const inicio="2026-09-01", fim="2026-09-02";
const lotes=[{chave:"1:1",area:10},{chave:"2:1",area:30}];
const meses=resumoIrrigacao([{FAZENDA:1,TALHAO:1,HECTARES:10,DIA:inicio,NUMERO:1,ITEM:1,EQUIPAMENTO:1,AREA:10,VOLUME:400}],
  new Map(lotes.map(l=>[l.chave,{areaHa:l.area}])),inicio,fim,new Map()).meses;
const entrada={
  meses,inicio,fim,hoje:"2026-09-03",modo:"historico" as const,lotes,
  ciclos:[ciclo,{...ciclo,FAZENDA:2}],config,irrigacaoDisponivel:true,chuvaDisponivel:true,
  historico:[{FAZENDA:1,CAMPO:"A",INICIO:inicio,FIM:null},{FAZENDA:2,CAMPO:"A",INICIO:inicio,FIM:null}],
  dias:[inicio,fim].map(dia=>({campo:"A",dia,mm:5,pontos:["p1","p2"]})),
  meteo:[1,2].flatMap(fazenda=>[inicio,fim].map(dia=>({fazenda,dia,fonte:"archive",eto:4,chuva:null}))),
};
test("pondera água na área física e usa chuva do Campo uma única vez",()=>{
  const r=balancoDiario(entrada);
  assert.equal(r.chuva,10);
  assert.equal(r.irrigacao,1);
  assert.equal(r.eto,8);
  assert.ok(Math.abs(r.etc!-3.2)<1e-9);
  assert.ok(Math.abs(r.saldo!-7.8)<1e-9);
  assert.ok(Math.abs(r.atendimento!-343.75)<1e-9);
});
test("zero observado é válido; ausência de chuva ou ciclo impede saldo",()=>{
  const zero=balancoDiario({...entrada,dias:entrada.dias.map(d=>({...d,mm:0}))});
  assert.equal(zero.chuva,0);
  const falta=balancoDiario({...entrada,dias:entrada.dias.slice(0,1),ciclos:[ciclo]});
  assert.equal(falta.chuva,null);
  assert.equal(falta.etc,null);
  assert.equal(falta.saldo,null);
  assert.equal(falta.chuvaRegistrada,5);
  assert.equal(falta.diasChuva,1);
  assert.equal(falta.saldoParcial,null);
  const parcial=balancoDiario({...entrada,dias:entrada.dias.slice(0,1)});
  assert.ok(Math.abs(parcial.saldoParcial!-4.4)<1e-9);
  assert.equal(parcial.diasComparaveis,1);
  assert.ok(falta.linhas[0].faltas.some(f=>f.includes("talhão 2:1")));
});
test("separa previsão de histórico e permite fase manual sem cadastro",()=>{
  const r=balancoDiario({...entrada,modo:"previsao",hoje:inicio,
    ciclos:[],config:{coeficientes:{Inicial:"0,4"},faseMes:{"2026-09":"Inicial"}},
    meteo:entrada.meteo.map(m=>({...m,fonte:"forecast",chuva:2}))});
  assert.equal(r.chuva,4);
  assert.ok(Math.abs(r.etc!-3.2)<1e-9);
  assert.equal(balancoDiario({...entrada,modo:"previsao",hoje:inicio}).eto,null);
  assert.equal(kcDoCiclo(inicio,undefined,config).kc,null);
});
test("complementa somente lacunas históricas, preserva chuva zero e separa saldo observado",()=>{
  const r=balancoDiario({...entrada,dias:[{...entrada.dias[0],mm:0}],
    meteo:entrada.meteo.map(m=>({...m,chuva:7}))});
  assert.equal(r.chuva,7);
  assert.equal(r.coberturaPluviometrica,50);
  assert.equal(r.coberturaComplementada,100);
  assert.equal(r.diasEstimados,1);
  assert.equal(r.diasComparaveis,1);
  assert.ok(Math.abs(r.saldo!-4.8)<1e-9);
  assert.ok(Math.abs(r.saldoParcial!-(-0.6))<1e-9);
});
test("Kc de desenvolvimento usa 0,80 e fase muda conforme o ciclo de cada talhão",()=>{
  assert.equal(kcDoCiclo("2026-11-15",ciclo,{coeficientes:{},faseMes:{}}).kc,0.8);
  assert.equal(kcDoCiclo("2026-09-02",ciclo,{coeficientes:{},faseMes:{}}).kc,0.4);
});
