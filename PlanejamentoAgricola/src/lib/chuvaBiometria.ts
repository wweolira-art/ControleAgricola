export type Chuva = { FAZENDA: number; DIA: string; MM: number };

export function variacao(anterior: number | null, atual: number | null) {
  return anterior && atual != null ? (atual - anterior) / anterior * 100 : null;
}

export function indiceMesSafra(data: string) {
  return (Number(data.slice(5, 7)) + 3) % 12;
}

export function safrasChuva(hoje: string) {
  const ano = Number(hoje.slice(0, 4));
  const inicio = hoje.slice(5) >= "09-01" ? ano : ano - 1;
  return {
    inicioAnterior: (inicio - 1) + "-09-01", inicioAtual: inicio + "-09-01",
    safraAnterior: (inicio - 1) + "/" + inicio, safraAtual: inicio + "/" + (inicio + 1),
    corte: hoje, corteAnterior: (ano - 1) + "-" + (hoje.slice(5) === "02-29" ? "02-28" : hoje.slice(5)),
  };
}

export function resumirChuva(itens: Chuva[], fazendas: Set<number>, inicio: string, fim: string, hoje: string) {
  const safras = safrasChuva(hoje);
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
    if (data < safras.inicioAnterior || data > hoje) continue;
    const mes = indiceMesSafra(data);
    const serie = data >= safras.inicioAtual ? atual : anterior;
    serie[mes] = (serie[mes] ?? 0) + mm;
    if (data >= safras.inicioAtual) somaAtual = (somaAtual ?? 0) + mm;
    else if (data <= safras.corteAnterior) somaAnterior = (somaAnterior ?? 0) + mm;
  }
  return { totais, periodo, ...safras, anterior, atual, somaAnterior, somaAtual };
}
