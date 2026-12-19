import test from "node:test";
import assert from "node:assert/strict";
import { balancoHidrico, type ConfigKc } from "../../src/lib/balancoHidrico";
import { resumoIrrigacao } from "../../src/lib/laminaBiometria";

const inicio="2026-09-30", fim="2026-10-01";
const dias=[inicio,fim];
const fazendas=new Set([1]);
const config:ConfigKc={coeficientes:{Inicial:"0,5",Maturação:"1"},faseMes:{"2026-09":"Inicial","2026-10":"Maturação"}};
const chuva=dias.map((DIA,i)=>({DIA,FAZENDA:1,MM:i?0:3}));
const eto=dias.map(DIA=>({DIA,FAZENDA:1,ETO:6}));
const {meses}=resumoIrrigacao(dias.map(DIA=>({DIA,FAZENDA:1,TALHAO:1,HECTARES:2,AREA:2,VOLUME:40,ITEM:1,NUMERO:1,EQUIPAMENTO:1})),
  new Map([["1:1",{areaHa:2}]]),inicio,fim,new Map([["2026-09",3],["2026-10",0]]));

test("calcula ETc por fase, aporte, excedente e déficit em meses parciais",()=>{
  const r=balancoHidrico(meses,inicio,fim,fazendas,eto,chuva,config);
  assert.equal(r.aporte,7);
  assert.equal(r.eto,12);
  assert.equal(r.etc,9);
  assert.equal(r.saldo,-2);
  assert.deepEqual(r.linhas.map(m=>m.saldo),[2,-4]);
});

test("faltas de leitura ou de Kc não viram zero e não apagam meses válidos",()=>{
  const r=balancoHidrico(meses,inicio,fim,fazendas,eto.slice(0,1),chuva,config);
  assert.equal(r.linhas[0].saldo,2);
  assert.equal(r.eto,null);
  assert.equal(r.etc,null);
  assert.equal(r.saldo,null);
  assert.equal(r.aporte,7);
  assert.equal(balancoHidrico(meses,inicio,fim,fazendas,eto,chuva,{coeficientes:{},faseMes:{}}).etc,null);
  assert.equal(balancoHidrico(meses,inicio,fim,fazendas,eto,chuva.slice(0,1),config).saldo,null);
  assert.equal(balancoHidrico(meses,inicio,fim,new Set([1,2]),eto,chuva,config).eto,null);
  assert.equal(balancoHidrico([{...meses[0],operacoes:[]}],inicio,fim,fazendas,eto,chuva,config).aporte,null);
});
