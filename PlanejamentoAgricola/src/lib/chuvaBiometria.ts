export type Chuva = { FAZENDA: number; DIA: string; MM: number };

export function variacao(anterior: number | null, atual: number | null) {
  return anterior && atual != null ? (atual - anterior) / anterior * 100 : null;
}

export type ModoChuva = "ano" | "safra";

export function indiceMes(data: string, modo: ModoChuva) {
  const mes = Number(data.slice(5, 7)) - 1;
  return modo === "ano" ? mes : (mes + 4) % 12;
}

export function periodosChuva(hoje: string, modo: ModoChuva) {
  const ano = Number(hoje.slice(0, 4));
  const primeiroDia = modo === "ano" ? "01-01" : "09-01";
  const inicio = hoje.slice(5) >= primeiroDia ? ano : ano - 1;
  const rotulo = (a: number) => modo === "ano" ? String(a) : a + "/" + (a + 1);
  return {
    modo, inicioAnterior: (inicio - 1) + "-" + primeiroDia, inicioAtual: inicio + "-" + primeiroDia,
    rotuloAnterior: rotulo(inicio - 1), rotuloAtual: rotulo(inicio),
    corte: hoje, corteAnterior: (ano - 1) + "-" + (hoje.slice(5) === "02-29" ? "02-28" : hoje.slice(5)),
  };
}

export function resumirChuva(itens: Chuva[], fazendas: Set<number>, inicio: string, fim: string, hoje: string, modo: ModoChuva = "safra", areas?:Map<number,number>) {
  const limites = periodosChuva(hoje, modo);
  const totais = new Map<number, number>();
  const chuvaMensal = new Map<string, number>();
  const dias = new Map<string, {soma: number; n: number}>();
  for (const r of itens) {
    if (!fazendas.has(+r.FAZENDA)) continue;
    if (r.DIA >= inicio && r.DIA <= fim)
      totais.set(+r.FAZENDA, (totais.get(+r.FAZENDA) ?? 0) + r.MM);
    const dia = dias.get(r.DIA) ?? {soma: 0, n: 0};
    const peso=areas ? areas.get(+r.FAZENDA) ?? 0 : 1;
    if (!(peso>0) || !Number.isFinite(r.MM) || r.MM<0) continue;
    dia.soma += r.MM*peso;
    dia.n+=peso;
    dias.set(r.DIA, dia);
  }

  // Uma média por dia evita somar a mesma chuva para cada fazenda ou talhão.
  const meses = () => Array<number | null>(12).fill(null);
  const anterior = meses(), atual = meses();
  let periodo: number | null = null;
  let somaAnterior: number | null = null, somaAtual: number | null = null;
  for (const [data, dia] of dias) {
    const mm = dia.soma / dia.n;
    if (data >= inicio && data <= fim) {
      periodo = (periodo ?? 0) + mm;
      const mes = data.slice(0,7);
      chuvaMensal.set(mes, (chuvaMensal.get(mes) ?? 0) + mm);
    }
    if (data < limites.inicioAnterior || data > hoje) continue;
    const mes = indiceMes(data, modo);
    const serie = data >= limites.inicioAtual ? atual : anterior;
    serie[mes] = (serie[mes] ?? 0) + mm;
    if (data >= limites.inicioAtual) somaAtual = (somaAtual ?? 0) + mm;
    else if (data <= limites.corteAnterior) somaAnterior = (somaAnterior ?? 0) + mm;
  }
  return { totais, periodo, chuvaMensal, ...limites, anterior, atual, somaAnterior, somaAtual };
}
