export type EspacamentoBiometria = "simples" | "dupla" | "divergente" | null;

export function resumirEspacamento(valores: Array<string | null | undefined>): EspacamentoBiometria {
  const tipos = new Set(valores.filter((valor): valor is "simples" | "dupla" => valor === "simples" || valor === "dupla"));
  if (tipos.size > 1) return "divergente";
  return tipos.values().next().value ?? null;
}
