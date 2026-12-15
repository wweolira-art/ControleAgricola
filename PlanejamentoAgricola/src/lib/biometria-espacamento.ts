export type EspacamentoBiometria = "simples" | "dupla" | "divergente" | null;

export function resumirEspacamento(valores: Array<string | null | undefined>): EspacamentoBiometria {
  const tipos = new Set(valores.filter((valor): valor is "simples" | "dupla" => valor === "simples" || valor === "dupla"));
  if (tipos.size > 1) return "divergente";
  return tipos.values().next().value ?? null;
}

/** Identifica o fator que reproduz o TCH do ponto, sem adivinhar em casos ambíguos. */
export function identificarEspacamentoPeloCalculo(dados: {
  canaPorMetro: number[];
  pesoPorCana: number[];
  tch: number[];
}): EspacamentoBiometria {
  const unico = (valores: number[]) => {
    const distintos = [...new Set(valores.filter(Number.isFinite))];
    return distintos.length === 1 ? distintos[0] : null;
  };
  const canas = unico(dados.canaPorMetro);
  const peso = unico(dados.pesoPorCana);
  const tch = unico(dados.tch);
  if (canas == null || peso == null || tch == null || canas <= 0 || peso <= 0 || tch <= 0) return null;
  const simples = canas * peso * 6.67;
  const dupla = canas * peso * 5;
  const corresponde = (estimado: number) => Math.abs(tch - estimado) <= Math.max(0.02, estimado * 0.005);
  const ehSimples = corresponde(simples), ehDupla = corresponde(dupla);
  if (ehSimples === ehDupla) return null;
  return ehSimples ? "simples" : "dupla";
}
