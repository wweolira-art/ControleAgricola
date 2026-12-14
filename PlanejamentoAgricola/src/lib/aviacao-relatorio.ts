import polygonClipping, { type Polygon, type MultiPolygon } from "polygon-clipping";
import type { AviacaoMapaData } from "../api";

export type AplicacaoAnalitica = { vooId: string; data: string; servico: string; fazenda: string; codFazenda: number | null; codTalhao: number | null; areaHa: number | null };

/** Área esférica aproximada em hectares; os anéis internos são subtraídos. */
export function areaPoligonosHa(geometria: MultiPolygon) {
  const rad = Math.PI / 180;
  const areaAnel = (ring: Polygon[number]) => {
    let soma = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i], b = ring[i + 1];
      soma += (b[0] - a[0]) * rad * (2 + Math.sin(a[1] * rad) + Math.sin(b[1] * rad));
    }
    return Math.abs(soma * 6371008.8 ** 2 / 2);
  };
  return geometria.reduce((s, poligono) => s + Math.max(0, areaAnel(poligono[0] ?? []) - poligono.slice(1).reduce((a, anel) => a + areaAnel(anel), 0)), 0) / 10000;
}

export function montarRelatorioAviacao(data: AviacaoMapaData, fazendas: ReadonlySet<number>): AplicacaoAnalitica[] {
  const contornos = new Map<string, MultiPolygon>();
  for (const feature of data.geojson.features) {
    const p = feature.properties, geometry = feature.geometry;
    const cod = Number(p.Cod_fazend ?? p.cod_fazend ?? p.cod_fazenda);
    const lote = Number(p.Lote ?? p.lote ?? p.cod_talhao);
    if (!(cod > 0 && lote > 0) || !geometry || !["Polygon", "MultiPolygon"].includes(geometry.type)) continue;
    const key = `${cod}:${lote}`;
    const parts = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates) as MultiPolygon;
    contornos.set(key, [...(contornos.get(key) ?? []), ...parts]);
  }
  const rows: AplicacaoAnalitica[] = [];
  for (const voo of data.voos) {
  for (const talhao of voo.talhoes) {
    if (fazendas.size && !fazendas.has(talhao.codFazenda)) continue;
    const limite = contornos.get(`${talhao.codFazenda}:${talhao.codTalhao}`);
    const faixas = voo.features.filter((feature) => feature.properties.tipo === "aplicacao" && feature.geometry.type === "Polygon" && feature.properties.talhoes.some((t) => t.codFazenda === talhao.codFazenda && t.codTalhao === talhao.codTalhao));
    let areaHa: number | null = null;
    if (limite && faixas.length) {
      try {
        const recortes = faixas.flatMap((feature) => polygonClipping.intersection(feature.geometry.coordinates as Polygon, limite));
        areaHa = recortes.length ? areaPoligonosHa(polygonClipping.union(recortes[0], ...recortes.slice(1))) : 0;
      } catch { areaHa = null; }
    }
    rows.push({ vooId: voo.id, data: talhao.data, servico: talhao.servico, fazenda: talhao.fazenda, codFazenda: talhao.codFazenda, codTalhao: talhao.codTalhao, areaHa });
  }
  if (!fazendas.size) voo.features.forEach((feature, index) => {
    if (feature.properties.tipo === "aplicacao" && !feature.properties.talhoes.length)
      rows.push({ vooId: `${voo.id}:sem-talhao:${index}`, data: voo.data, servico: "", fazenda: "", codFazenda: null, codTalhao: null, areaHa: null });
  });
  }
  return rows.sort((a, b) => b.data.localeCompare(a.data) || a.fazenda.localeCompare(b.fazenda, "pt-BR") || (a.codFazenda ?? 0) - (b.codFazenda ?? 0) || (a.codTalhao ?? 0) - (b.codTalhao ?? 0));
}

export function agruparAplicacoesPorFazenda(rows: AplicacaoAnalitica[]) {
  const grupos = new Map<number | null, AplicacaoAnalitica[]>();
  for (const row of rows) grupos.set(row.codFazenda, [...(grupos.get(row.codFazenda) ?? []), row]);
  return [...grupos.entries()].map(([codigo, linhas]) => ({
    codigo, nome: codigo == null ? "Fazenda não identificada" : `${linhas[0].fazenda || "Fazenda"} (${codigo})`,
    linhas, ...totalAreaAplicacoes(linhas),
  })).sort((a, b) => a.codigo == null ? 1 : b.codigo == null ? -1 : a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
}

export function totalAreaAplicacoes(linhas: AplicacaoAnalitica[]) {
  const disponiveis = linhas.filter((linha) => linha.areaHa != null && Number.isFinite(linha.areaHa));
  return { areaTotalHa: disponiveis.length ? disponiveis.reduce((total, linha) => total + linha.areaHa!, 0) : null, areasIndisponiveis: linhas.length - disponiveis.length };
}

export function agruparAplicacoesPorServico(linhas: AplicacaoAnalitica[]) {
  const grupos = new Map<string, AplicacaoAnalitica[]>();
  for (const linha of linhas) {
    const servico = linha.servico.trim() || "Não informado";
    const grupo = grupos.get(servico) ?? [];
    grupo.push(linha);
    grupos.set(servico, grupo);
  }
  return [...grupos.entries()].map(([servico, itens]) => ({ servico, ...totalAreaAplicacoes(itens) }))
    .sort((a, b) => a.servico.localeCompare(b.servico, "pt-BR"));
}
