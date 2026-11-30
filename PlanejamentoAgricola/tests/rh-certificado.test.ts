import test from "node:test";
import assert from "node:assert/strict";
import { certificadoRhValido } from "../server/rh-certificado.ts";

test("aceita somente a impressão autorizada dentro da validade", () => {
  const cert = {fingerprint256:"4D:03:AB:6F:DE:CE:E1:36:10:88:21:42:3B:3A:B7:60:D9:CD:D9:7F:E9:45:0D:30:A3:5C:49:BA:57:2E:0F:15", valid_from:"Jan 1 2001 00:00:01 GMT", valid_to:"Jan 1 2030 00:00:01 GMT"};
  const now = Date.parse("2026-11-30T12:00:00Z");
  assert.equal(certificadoRhValido(cert, now), true);
  assert.equal(certificadoRhValido({...cert, fingerprint256:cert.fingerprint256.replace(/^4D/, "00")}, now), false);
  assert.equal(certificadoRhValido({...cert, valid_to:"Jan 1 2020 00:00:00 GMT"}, now), false);
  assert.equal(certificadoRhValido({...cert, valid_from:"inválida"}, now), false);
});
