import { strict as assert } from "node:assert";
import { test } from "node:test";
import { ajustarSaidasParaExibicao, limitarAMateriaisComEntrada, materialEntradaSaidaFromRaw } from "../server/materials-entrada-saida";

test("mantém saídas sem entrada no objeto e não limita saídas aos valores de entrada", () => {
  const saida = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 106, QTDE_ENTRADA: 0, QTDE_SAIDA: 10, VALOR_ENTRADA: 0, VALOR_SAIDA: 20191.78 });
  assert.equal(saida.qtdeSaida, 10);
  assert.equal(saida.valorSaida, 20191.78);
  assert.equal(saida.diferenca, -20191.78);
  const movimento = materialEntradaSaidaFromRaw({ COD_MATERIAL: 1, QTDE_ENTRADA: 2, QTDE_SAIDA: 4, VALOR_ENTRADA: 10, VALOR_SAIDA: 30 });
  assert.equal(movimento.qtdeSaida, 4);
  assert.equal(movimento.valorSaida, 30);
});

test("limita o material e atribui a saída de outro objeto à entrada", () => {
  const entrada = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 103, QTDE_ENTRADA: 10, VALOR_ENTRADA: 16299.10 });
  const saida = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 106, QTDE_SAIDA: 12, VALOR_SAIDA: 20191.78 });
  const resultado = ajustarSaidasParaExibicao([entrada, saida]);
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].codObjetoCusto, 103);
  assert.equal(resultado[0].qtdeSaida, 10);
  assert.equal(resultado[0].valorSaida, 16299.10);
  assert.equal(resultado[0].diferenca, 0);
});

test("zera o saldo quando a quantidade de saída corresponde à entrada, mesmo com custos diferentes", () => {
  const entrada = materialEntradaSaidaFromRaw({ COD_MATERIAL: 21475, COD_OBJETOCUSTO: 181, QTDE_ENTRADA: 1, VALOR_ENTRADA: 2100 });
  const saida = materialEntradaSaidaFromRaw({ COD_MATERIAL: 21475, COD_OBJETOCUSTO: 116, QTDE_SAIDA: 1, VALOR_SAIDA: 1000 });
  const [resultado] = ajustarSaidasParaExibicao([entrada, saida]);
  assert.equal(resultado.qtdeSaida, 1);
  assert.equal(resultado.valorSaida, 2100);
  assert.equal(resultado.diferenca, 0);
});

test("distribui proporcionalmente entre objetos com entrada e preserva totais arredondados", () => {
  const entrada1 = materialEntradaSaidaFromRaw({ COD_MATERIAL: 1, COD_OBJETOCUSTO: 103, QTDE_ENTRADA: 2, VALOR_ENTRADA: 3 });
  const entrada2 = materialEntradaSaidaFromRaw({ COD_MATERIAL: 1, COD_OBJETOCUSTO: 106, QTDE_ENTRADA: 1, VALOR_ENTRADA: 2 });
  const saida = materialEntradaSaidaFromRaw({ COD_MATERIAL: 1, COD_OBJETOCUSTO: 107, QTDE_SAIDA: 1, VALOR_SAIDA: 1 });
  const resultado = ajustarSaidasParaExibicao([entrada1, entrada2, saida]);
  assert.equal(resultado.reduce((sum, item) => sum + item.qtdeSaida, 0), 1);
  assert.equal(resultado.reduce((sum, item) => sum + item.valorSaida, 0), 1);
  assert.ok(resultado.every((item) => item.diferenca >= 0 && item.qtdeSaida <= item.qtdeEntrada));
});

test("só inclui material com entrada no período e preserva saída em outro objeto", () => {
  const entrada = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 103, QTDE_ENTRADA: 10, QTDE_SAIDA: 0 });
  const saidaOutroObjeto = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 106, QTDE_ENTRADA: 0, QTDE_SAIDA: 10 });
  const saidaSemEntrada = materialEntradaSaidaFromRaw({ COD_MATERIAL: 999, COD_OBJETOCUSTO: 106, QTDE_ENTRADA: 0, QTDE_SAIDA: 5 });
  assert.deepEqual(limitarAMateriaisComEntrada([entrada, saidaOutroObjeto, saidaSemEntrada]), [entrada, saidaOutroObjeto]);
});
