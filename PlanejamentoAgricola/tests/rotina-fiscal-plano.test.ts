import test from 'node:test';
import assert from 'node:assert/strict';
import { escolherReferencia } from '../scripts/rotina-fiscal-plano.js';

const base = { SEQUENCIA: 10, COD_MATERIAL: 1, COD_FORNECEDOR: 5, COD_APLICACAO: 2, COD_TRIBUTACAOICMS: 60, ALIQUOTA_ICMS: 0, GERACREDITOICMS: 'N', COD_TRIBUTACAOIPI: 8, PORC_BASEICMS: 0 };

test('exige referência e rejeita divergências inclusive em outros campos fiscais', () => {
  assert.match(escolherReferencia([]).motivo!, /Nenhuma/);
  assert.match(escolherReferencia([base, {...base, SEQUENCIA: 11, COD_FORNECEDOR: 6, PORC_BASEICMS: 100}]).motivo!, /diferentes/);
  assert.match(escolherReferencia([{...base, COD_TRIBUTACAOICMS: 90}]).motivo!, /configuração/);
  assert.equal(escolherReferencia([base, {...base, SEQUENCIA: 11, COD_FORNECEDOR: 6}]).referencia, base);
});
