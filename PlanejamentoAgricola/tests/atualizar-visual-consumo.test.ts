import test from "node:test";
import assert from "node:assert/strict";
import {prepararVisualConsumo} from "../src/lib/atualizarVisualApresentacao";
import type {VisualSlide} from "../src/lib/apresentacaoPersonalizada";

const visual:VisualSlide={
  id:"1",titulo:"TRATORES DE TRANSBORDOS",imagem:"",filtros:[],
  caminho:"/indicador/agricola/colheita-producao/desempenho-e-producao/indicador-ctt",
  fonteId:"/indicador/agricola/colheita-producao/desempenho-e-producao/indicador-ctt",
  layoutAmplo:true,
  controles:[
    {indice:0,tipo:"date",nome:"De",valor:"2026-12-01"},
    {indice:1,tipo:"date",nome:"Até",valor:"2026-12-17"},
    {indice:2,tipo:"date",nome:"Início da semana",valor:"2026-12-11"},
    {indice:3,tipo:"date",nome:"Fim da semana",valor:"2026-12-17"},
  ],
};

test("recupera a origem e a semana de comparações antigas de consumo",()=>{
  const atualizado=prepararVisualConsumo(visual);
  assert.equal(atualizado.caminho,"/indicador/agricola/colheita-producao/consumo-de-combustivel");
  assert.deepEqual(atualizado.controles,visual.controles?.slice(0,2));
  assert.deepEqual(JSON.parse(atualizado.contexto!).semana,{inicio:"2026-12-11",fim:"2026-12-17"});
  assert.equal(visual.controles?.length,4);
});

test("preserva contexto já salvo e não inventa semana ausente",()=>{
  const contexto=JSON.stringify({titulo:visual.titulo,selecionados:[4001],semana:{inicio:"2026-12-11",fim:"2026-12-17"}});
  assert.equal(prepararVisualConsumo({...visual,contexto}).contexto,contexto);
  assert.equal(prepararVisualConsumo({...visual,controles:visual.controles?.slice(0,2)}).contexto,undefined);
});
