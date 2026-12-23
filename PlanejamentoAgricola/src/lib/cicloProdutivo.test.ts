import test from "node:test";
import assert from "node:assert/strict";
import { avaliarAtividade, modeloDaOperacao, type AtividadeCiclo, type RegistroCiclo } from "./cicloProdutivo.js";

const a:AtividadeCiclo={id:1,codigo:53,descricao:"Adubação",dacInicio:30,dacLimite:60,ordem:1,ativo:true,fonte:"apontamento",operacoes:[{codigo:53,descricao:"ADUBACAO"}]};
const r=(dia:string,area:number):RegistroCiclo=>({fazenda:1,talhao:2,codigo:53,descricaoOperacao:"ADUBACAO",dia,chave:dia,area,produto:null,unidade:null,quantidade:null,fonte:"apontamento"});
test("sem corte não calcula prazo",()=>assert.equal(avaliarAtividade(null,10,"2026-10-01",a,[]).status,"sem-corte"));
test("distingue aguardando, pendente e execução",()=>{
 assert.equal(avaliarAtividade("2026-09-01",10,"2026-09-15",a,[]).status,"aguardando");
 assert.equal(avaliarAtividade("2026-09-01",10,"2026-10-01",a,[]).status,"pendente");
 assert.equal(avaliarAtividade("2026-09-01",10,"2026-10-02",a,[r("2026-10-01",4)]).status,"execucao");
});
test("reaplicações não somam área e parcial vencida continua vencida",()=>{
 const v=avaliarAtividade("2026-09-01",10,"2026-11-10",a,[r("2026-10-01",6),r("2026-10-15",6)]);
 assert.equal(v.areaAtendida,6);assert.equal(v.percentual,60);assert.equal(v.status,"vencido");
});
test("conclusão integral e janela inclusiva",()=>{
 assert.equal(avaliarAtividade("2026-09-01",10,"2026-11-01",a,[r("2026-10-01",10)]).status,"prazo");
 assert.equal(avaliarAtividade("2026-09-01",10,"2026-11-01",a,[r("2026-09-30",10)]).status,"fora");
});
test("ignora registros de outro ciclo e respeita confirmação de área única",()=>{
 const v=avaliarAtividade("2026-09-01",10,"2026-11-01",a,[r("2026-08-20",10),r("2026-10-01",4)],
  {inicio:"2026-10-01",fim:"2026-10-15",area:10,observacao:"Conferido"});
 assert.equal(v.status,"prazo");assert.equal(v.dacConclusao,44);
});
test("não mistura descrições diferentes com o mesmo código Oracle",()=>{
 const other={...r("2026-10-01",10),descricaoOperacao:"HERBICIDA"};
 assert.equal(avaliarAtividade("2026-09-01",10,"2026-10-02",a,[other]).status,"pendente");
});
test("identifica sugestões de atividades sem confundir operações de apoio",()=>{
 assert.equal(modeloDaOperacao("TRATAMENTO DE SOQUEIRA - TCS. - MECANIZADO"),"soqueira");
 assert.equal(modeloDaOperacao("1ª ADUBACAO AEREA - TCS - MECANIZADO"),"adubacao1");
 assert.equal(modeloDaOperacao("2ª ADUBAÇÃO EM CANA SOCA- TCS - MECANIZADO"),"adubacao2");
 assert.equal(modeloDaOperacao("APLICAÇÃO DE HERBICIDA PRÉ - TCS - MECANIZADO"),"herbicida");
 assert.equal(modeloDaOperacao("TRANSPORTE DE HERBICIDA"),null);
});

