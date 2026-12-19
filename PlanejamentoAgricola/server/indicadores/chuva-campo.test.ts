import test from "node:test";
import assert from "node:assert/strict";
import {agruparChuvaCampos, chuvaPonderadaCampos, type HistoricoCampo, type LeituraPonto} from "../../src/lib/chuvaCampo";

const historico:HistoricoCampo[]=[
  {FAZENDA:1,CAMPO:"ZONA A",INICIO:"2026-01-01",FIM:null},
  {FAZENDA:2,CAMPO:"ZONA A",INICIO:"2026-01-01",FIM:null},
  {FAZENDA:3,CAMPO:"ZONA B",INICIO:"2026-01-01",FIM:null},
];
const leitura=(FAZENDA:number,PONTO:string,MM:number):LeituraPonto=>({FAZENDA,PONTO,MM,DIA:"2026-09-01"});

test("média por ponto evita duplicação e separa zonas",()=>{
  const dias=agruparChuvaCampos([leitura(1,"p1",10),leitura(1,"p1",10),leitura(2,"p2",20),leitura(3,"p3",40)],historico);
  assert.equal(dias.find(d=>d.campo==="ZONA A")?.mm,15);
  assert.equal(dias.find(d=>d.campo==="ZONA B")?.mm,40);
  const r=chuvaPonderadaCampos(dias,historico,[{chave:"1:1",area:10},{chave:"2:1",area:20},{chave:"3:1",area:10}],"2026-09-01","2026-09-01").get("2026-09")!;
  assert.equal(r.mm,21.25);
  assert.equal(r.pontos.length,3);
});

test("chuva compartilhada não multiplica por fazenda e ausência permanece indisponível",()=>{
  const dias=agruparChuvaCampos([leitura(1,"p1",12)],historico);
  const lotes=[{chave:"1:1",area:10},{chave:"2:1",area:20}];
  assert.equal(chuvaPonderadaCampos(dias,historico,lotes,"2026-09-01","2026-09-01").get("2026-09")?.mm,12);
  assert.equal(chuvaPonderadaCampos(dias,historico,lotes,"2026-09-01","2026-09-02").get("2026-09")?.mm,null);
  assert.equal(chuvaPonderadaCampos(dias,historico,[...lotes,{chave:"3:1",area:5}],"2026-09-01","2026-09-01").get("2026-09")?.mm,null);
});

test("respeita mudança de região na data e rejeita ponto ambíguo",()=>{
  const h=[...historico,{FAZENDA:1,CAMPO:"ZONA B",INICIO:"2026-09-01",FIM:null}];
  assert.equal(agruparChuvaCampos([leitura(1,"p1",0)],h)[0].campo,"ZONA B");
  assert.equal(agruparChuvaCampos([leitura(2,"p1",10),leitura(3,"p1",10)],h).length,0);
});
