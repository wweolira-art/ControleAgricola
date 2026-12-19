export type Produto = {
  FAZENDA: number; TALHAO: number; DIA: string; OPERACAO: string;
  APLICACAO: string; CODIGO: number; PRODUTO: string; UNIDADE: string;
  HECTARES: number | null; QUANTIDADE: number | null;
};

export const atividades = ["Adubação", "Calagem", "Gessagem", "Tratamento de soqueira"];

export function atividade(r: Produto) {
  if (/soqueir/i.test(r.OPERACAO)) return atividades[3];
  if (/calc.r/i.test(r.OPERACAO)) return atividades[1];
  if (/gess/i.test(r.OPERACAO)) return atividades[2];
  return atividades[0];
}

export function unidade(r: Produto) {
  const u = r.UNIDADE?.trim().toUpperCase();
  if (u === "KG") return "kg/ha";
  if (u === "LT" || u === "L") return "L/ha";
  if (u === "UND" || u === "UN") return "UN/ha";
  return u ? u + "/ha" : "Unidade ausente";
}

// CHAVEAREA identifica o item do apontamento, inclusive fazenda, zona e talhão.
function areaAplicada(rows: Produto[]) {
  const areas = new Map<string, number>();
  for (const r of rows) {
    if (r.HECTARES && r.HECTARES > 0)
      areas.set(r.APLICACAO, Math.max(areas.get(r.APLICACAO) ?? 0, r.HECTARES));
  }
  return [...areas.values()].reduce((s, a) => s + a, 0);
}

export function dose(rows: Produto[]) {
  const validos = rows.filter(r => r.QUANTIDADE != null && (r.HECTARES ?? 0) > 0);
  const area = areaAplicada(validos);
  return area ? validos.reduce((s,r) => s + Number(r.QUANTIDADE), 0) / area : null;
}

function agrupar(rows: Produto[], chave: (r: Produto) => string) {
  const grupos = new Map<string, Produto[]>();
  for (const r of rows) {
    const k = chave(r);
    const grupo = grupos.get(k) ?? [];
    grupo.push(r);
    grupos.set(k, grupo);
  }
  return [...grupos];
}

export function resumoInsumos(rows: Produto[]) {
  return atividades.map(nome => {
    const itens = rows.filter(r => atividade(r) === nome);
    const unidades = agrupar(itens, unidade).map(([medida, registros]) => {
      const barras = agrupar(registros, r => String(r.CODIGO ?? r.PRODUTO)).map(([id, lista]) => ({
        id, produto: lista[0].PRODUTO || id, registros: lista, area: areaAplicada(lista),
        dose: dose(lista), datas: [...new Set(lista.map(r => r.DIA))].sort(),
      })).sort((a,b) => (b.dose ?? -1) - (a.dose ?? -1));
      const somaDoses = barras.every(b => b.dose != null)
        ? barras.reduce((s, b) => s + (b.dose ?? 0), 0) : null;
      return { medida, barras, somaDoses, max: Math.max(0, ...barras.map(b => b.dose ?? 0)) };
    });
    return { nome, unidades, area: areaAplicada(itens), quantidade: new Set(itens.map(r => r.CODIGO ?? r.PRODUTO)).size };
  });
}
