import { strict as assert } from "node:assert";
import { test } from "node:test";
import { limitarAMateriaisComEntrada, materialEntradaSaidaFromRaw } from "../server/materials-entrada-saida";

test("mantém saídas sem entrada no objeto e não limita saídas aos valores de entrada", () => {
  const saida = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 106, QTDE_ENTRADA: 0, QTDE_SAIDA: 10, VALOR_ENTRADA: 0, VALOR_SAIDA: 20191.78 });
  assert.equal(saida.qtdeSaida, 10);
  assert.equal(saida.valorSaida, 20191.78);
  assert.equal(saida.diferenca, -20191.78);
  const movimento = materialEntradaSaidaFromRaw({ COD_MATERIAL: 1, QTDE_ENTRADA: 2, QTDE_SAIDA: 4, VALOR_ENTRADA: 10, VALOR_SAIDA: 30 });
  assert.equal(movimento.qtdeSaida, 4);
  assert.equal(movimento.valorSaida, 30);
});

test("só inclui material com entrada no período e preserva saída em outro objeto", () => {
  const entrada = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 103, QTDE_ENTRADA: 10, QTDE_SAIDA: 0 });
  const saidaOutroObjeto = materialEntradaSaidaFromRaw({ COD_MATERIAL: 5736, COD_OBJETOCUSTO: 106, QTDE_ENTRADA: 0, QTDE_SAIDA: 10 });
  const saidaSemEntrada = materialEntradaSaidaFromRaw({ COD_MATERIAL: 999, COD_OBJETOCUSTO: 106, QTDE_ENTRADA: 0, QTDE_SAIDA: 5 });
  assert.deepEqual(limitarAMateriaisComEntrada([entrada, saidaOutroObjeto, saidaSemEntrada]), [entrada, saidaOutroObjeto]);
});
