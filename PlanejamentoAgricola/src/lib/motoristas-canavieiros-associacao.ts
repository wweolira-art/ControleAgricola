type CaminhaoComFrota = { equipTag: string; frota: string | null; toneladaColhida: number };

function chave(value: string | null | undefined) {
  const raw = String(value ?? "").trim();
  return /^\d+$/.test(raw) ? String(Number(raw)) : raw;
}

export function associarCaminhaoFinanceiro<T extends CaminhaoComFrota>(
  frota: string, producao: number, caminhoes: T[],
): T | null {
  const referencia = chave(frota);
  if (!referencia) return null;
  const candidatos = caminhoes.filter((item) =>
    chave(item.frota) === referencia || chave(item.equipTag) === referencia);
  if (candidatos.length === 1) return candidatos[0];
  if (!candidatos.length) return null;
  const mesmaProducao = candidatos.filter((item) =>
    Number.isFinite(producao) && producao > 0 && Math.abs(item.toneladaColhida - producao) <= 0.02);
  return mesmaProducao.length === 1 ? mesmaProducao[0] : null;
}
