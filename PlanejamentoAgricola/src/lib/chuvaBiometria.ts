export type Chuva = { FAZENDA: number; DIA: string; MM: number };

export function variacao(anterior: number | null, atual: number | null) {
  return anterior && atual != null ? (atual - anterior) / anterior * 100 : null;
}

export function resumirChuva(itens: Chuva[], fazendas: Set<number>, inicio: string, fim: string, hoje: string) {
  const ano = Number(hoje.slice(0, 4));
  const corte = hoje.slice(5);
  const corteAnterior = corte === "02-29" ? "02-28" : corte;
  const totais = new Map<number, number>();
  const dias = new Map<string, {soma: number; n: number}>();
  for (const r of itens) {
    if (!fazendas.has(+r.FAZENDA)) continue;
    if (r.DIA >= inicio && r.DIA <= fim)
      totais.set(+r.FAZENDA, (totais.get(+r.FAZENDA) ?? 0) + r.MM);
    const dia = dias.get(r.DIA) ?? {soma: 0, n: 0};
    dia.soma += r.MM;
    dia.n++;
    dias.set(r.DIA, dia);
  }

  // Uma média por dia evita somar a mesma chuva para cada fazenda ou talhão.
  const meses = () => Array<number | null>(12).fill(null);
  const anterior = meses(), atual = meses();
  let periodo: number | null = null;
  let somaAnterior: number | null = null, somaAtual: number | null = null;
  for (const [data, dia] of dias) {
    const mm = dia.soma / dia.n;
    if (data >= inicio && data <= fim) periodo = (periodo ?? 0) + mm;
    const anoDia = Number(data.slice(0, 4));
    if (anoDia < ano - 1 || data > hoje) continue;
    const mes = Number(data.slice(5, 7)) - 1;
    const serie = anoDia === ano ? atual : anterior;
    serie[mes] = (serie[mes] ?? 0) + mm;
    if (anoDia === ano) somaAtual = (somaAtual ?? 0) + mm;
    else if (data.slice(5) <= corteAnterior) somaAnterior = (somaAnterior ?? 0) + mm;
  }
  return { totais, periodo, ano, anterior, atual, somaAnterior, somaAtual, corte, corteAnterior };
}
