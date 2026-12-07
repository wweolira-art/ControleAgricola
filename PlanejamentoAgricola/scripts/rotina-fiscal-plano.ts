export type Registro = Record<string, unknown>;

// A identidade e a vigência mudam ao criar o vínculo; todos os demais campos
// devem coincidir entre as referências antes de permitir uma cópia automática.
const camposIdentidade = new Set([
  "COD_GRUPOEMPRESA", "COD_EMPRESA", "COD_FILIAL", "COD_MATERIAL", "COD_FORNECEDOR",
  "COD_FAMILIA", "COD_GRUPOMATERIAL", "DATAINICIO", "DATATERMINO", "SEQUENCIA",
]);

export function escolherReferencia(referencias: Registro[]): { referencia?: Registro; motivo?: string } {
  if (!referencias.length) return { motivo: "Nenhuma rotina de referência do mesmo material para a vigência." };
  const assinatura = (row: Registro) => JSON.stringify(Object.fromEntries(
    Object.entries(row).filter(([key]) => !camposIdentidade.has(key)).sort(([a], [b]) => a.localeCompare(b)),
  ));
  if (new Set(referencias.map(assinatura)).size !== 1) return { motivo: "As rotinas de referência têm campos diferentes; é necessária revisão fiscal." };
  const referencia = referencias[0];
  if (Number(referencia.COD_APLICACAO) !== 2 || Number(referencia.COD_TRIBUTACAOICMS) !== 60 || referencia.ALIQUOTA_ICMS == null || Number(referencia.ALIQUOTA_ICMS) !== 0 || referencia.GERACREDITOICMS !== "N") {
    return { motivo: "A referência não corresponde à configuração anteriormente escolhida; é necessária revisão fiscal." };
  }
  return { referencia };
}
