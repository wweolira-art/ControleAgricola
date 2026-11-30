import { timingSafeEqual } from "node:crypto";

// Impressão SHA-256 do certificado público fornecido para o equipamento de RH.
const fingerprint = "4D03AB6FDECEE136108821423B3AB760D9CDD97FE9450D30A35C49BA572E0F15";

export function certificadoRhValido(cert: { fingerprint256?: string; valid_from?: string; valid_to?: string }, now = Date.now()) {
  const actual = (cert.fingerprint256 ?? "").replace(/:/g, "").toUpperCase();
  const expected = Buffer.from(fingerprint, "hex"), received = Buffer.from(actual, "hex");
  const start = Date.parse(cert.valid_from ?? ""), end = Date.parse(cert.valid_to ?? "");
  return received.length === expected.length && timingSafeEqual(expected, received) && Number.isFinite(start) && Number.isFinite(end) && now >= start && now <= end;
}
