type Point = number[];
type Polygon = number[][][];
type Geometry = { type: "Polygon" | "MultiPolygon"; coordinates: number[][][] | number[][][][] };
type Contorno = { codFazenda: number; codTalhao: number; fazenda: string; polygons: Polygon[]; box: number[] };

function box(points: Point[]) {
  return points.reduce((a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
}
function overlaps(a: number[], b: number[]) { return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; }
function ringContains(p: Point, ring: Point[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function inside(p: Point, polygon: Polygon) { return ringContains(p, polygon[0]) && !polygon.slice(1).some((ring) => ringContains(p, ring)); }
function crossing(a: Point, b: Point, c: Point, d: Point) {
  const orient = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return orient(a,b,c) * orient(a,b,d) < 0 && orient(c,d,a) * orient(c,d,b) < 0;
}
function intersect(a: Polygon, b: Polygon) {
  if (!overlaps(box(a[0]), box(b[0]))) return false;
  if (a[0].some((p) => inside(p, b)) || b[0].some((p) => inside(p, a))) return true;
  for (const ar of a) for (const br of b) for (let i = 1; i < ar.length; i++) for (let j = 1; j < br.length; j++) if (crossing(ar[i-1], ar[i], br[j-1], br[j])) return true;
  return false;
}

export function prepararContornos(features: Array<{ properties?: Record<string, unknown>; geometry?: Geometry }>): Contorno[] {
  return features.flatMap((feature) => {
    const p = feature.properties ?? {}, g = feature.geometry;
    const codFazenda = Number(p.Cod_fazend ?? p.cod_fazend ?? p.cod_fazenda);
    const codTalhao = Number(p.Lote ?? p.lote ?? p.cod_talhao);
    if (!g || !Number.isFinite(codFazenda) || codFazenda <= 0 || !Number.isFinite(codTalhao) || codTalhao <= 0) return [];
    if (!["Polygon", "MultiPolygon"].includes(g.type)) return [];
    const polygons = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as Polygon[];
    if (!polygons.length || polygons.some((poly) => !poly?.[0]?.length)) return [];
    return [{ codFazenda, codTalhao, fazenda: String(p.Fazenda ?? p.fazenda ?? ""), polygons, box: box(polygons.flatMap((poly) => poly[0])) }];
  });
}

export function localizarAplicacao(polygon: Polygon, contornos: Contorno[]) {
  const bounds = box(polygon[0]);
  const results = new Map<string, { codFazenda: number; codTalhao: number; fazenda: string }>();
  for (const c of contornos) if (overlaps(bounds, c.box) && c.polygons.some((p) => intersect(polygon, p))) results.set(`${c.codFazenda}:${c.codTalhao}`, { codFazenda: c.codFazenda, codTalhao: c.codTalhao, fazenda: c.fazenda });
  return [...results.values()];
}
