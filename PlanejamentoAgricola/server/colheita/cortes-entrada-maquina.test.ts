import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ultimosCortesEntrada } from "./cortes-entrada-maquina.js";

test("usa a última entrada até a referência para a fazenda e talhão", () => {
 const r=ultimosCortesEntrada([
  {fazenda:"000409-CUMBE",talhao:3,data:"2026-11-01"},
  {fazenda:"000409-CUMBE",talhao:3,data:"2026-12-02"},
  {fazenda:"000409-CUMBE",talhao:3,data:"2026-12-15"},
  {fazenda:"000409-CUMBE",talhao:4,data:"2026-11-05"},
 ],[{codigo:72600,nome:"CUMBE"}],[],"2026-12-10");
 assert.equal(r.get("72600:3"),"2026-12-02");
 assert.equal(r.get("72600:4"),"2026-11-05");
});

test("não associa nomes ou vínculos ambíguos e respeita mapeamento explícito", () => {
 const fazendas=[{codigo:1,nome:"SANTA MARIA"},{codigo:2,nome:"SANTA MARIA"}];
 const entries=[{fazenda:"000101-SANTA MARIA",talhao:1,data:"2026-10-01"}];
 assert.equal(ultimosCortesEntrada(entries,fazendas,[],"2026-12-01").size,0);
 assert.equal(ultimosCortesEntrada(entries,fazendas,[{descricaoUsina:"000101-SANTA MARIA",codSistema:2}],"2026-12-01").get("2:1"),"2026-10-01");
 assert.equal(ultimosCortesEntrada(entries,fazendas,[{descricaoUsina:"000101-SANTA MARIA",codSistema:1},{descricaoUsina:"000101-SANTA MARIA",codSistema:2}],"2026-12-01").size,0);
});
