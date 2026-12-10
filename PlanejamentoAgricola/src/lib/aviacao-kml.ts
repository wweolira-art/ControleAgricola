import JSZip from "jszip";

export type VooGeometry = { type: "Polygon"; coordinates: number[][][] } | { type: "LineString"; coordinates: number[][] };
export type VooFeature = { type: "Feature"; properties: { nome: string; tipo: "aplicacao" | "trajeto" }; geometry: VooGeometry };
export type DadoTalhaoVoo = { codFazenda: number; codTalhao: number; data: string; servico: string };
export type VooImportacao = { nomeArquivo: string; data: string; dataOriginal?: string; talhoes?: DadoTalhaoVoo[]; features: VooFeature[] };

function coordenadas(texto: string): number[][] {
  return texto.trim().split(/\s+/).filter(Boolean).map((part) => part.split(",").slice(0, 2).map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90);
}

export function extrairVooKml(kml: string, nomeArquivo: string): VooImportacao {
  const xml = new DOMParser().parseFromString(kml, "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Arquivo KML inválido.");
  const doc = xml.getElementsByTagNameNS("*", "Document")[0];
  const nome = [...(doc?.children ?? [])].find((el) => el.localName === "name")?.textContent ?? "";
  const date = nome.match(/(\d{2})[.\/-](\d{2})[.\/-](\d{4})/) ?? nomeArquivo.match(/(\d{2})(\d{2})(\d{4})/);
  if (!date) throw new Error("Não foi possível identificar a data do voo no arquivo.");
  const data = `${date[3]}-${date[2]}-${date[1]}`;
  const parsed = new Date(`${data}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== data) throw new Error("Data do voo inválida.");
  const features: VooFeature[] = [];
  for (const item of xml.getElementsByTagNameNS("*", "Placemark")) {
    const label = [...item.children].find((el) => el.localName === "name")?.textContent?.trim() || "Voo";
    for (const polygon of item.getElementsByTagNameNS("*", "Polygon")) {
      const outer = polygon.getElementsByTagNameNS("*", "outerBoundaryIs")[0]?.getElementsByTagNameNS("*", "coordinates")[0]?.textContent ?? "";
      const rings = [coordenadas(outer), ...[...polygon.getElementsByTagNameNS("*", "innerBoundaryIs")].map((inner) => coordenadas(inner.getElementsByTagNameNS("*", "coordinates")[0]?.textContent ?? ""))];
      if (rings[0].length >= 4 && rings.every((ring) => ring.length >= 4)) features.push({ type: "Feature", properties: { nome: label, tipo: "aplicacao" }, geometry: { type: "Polygon", coordinates: rings } });
    }
    for (const line of item.getElementsByTagNameNS("*", "LineString")) {
      const points = coordenadas(line.getElementsByTagNameNS("*", "coordinates")[0]?.textContent ?? "");
      if (points.length >= 2) features.push({ type: "Feature", properties: { nome: label, tipo: "trajeto" }, geometry: { type: "LineString", coordinates: points } });
    }
  }
  if (!features.some((f) => f.properties.tipo === "aplicacao")) throw new Error("O arquivo não contém polígonos de aplicação.");
  return { nomeArquivo, data, dataOriginal: data, features };
}

export async function lerArquivoVoo(file: File): Promise<VooImportacao> {
  if (file.size > 12 * 1024 * 1024) throw new Error("O arquivo excede o limite de 12 MB.");
  let kml: string;
  if (/\.kmz$/i.test(file.name)) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.values(zip.files).filter((entry) => !entry.dir && /\.kml$/i.test(entry.name));
    if (entries.length !== 1) throw new Error("O KMZ deve conter um arquivo KML.");
    const size = (entries[0] as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize;
    if (size == null || size > 20 * 1024 * 1024) throw new Error("O KML descompactado excede o limite de 20 MB.");
    kml = await entries[0].async("string");
  } else if (/\.kml$/i.test(file.name)) kml = await file.text();
  else throw new Error("Selecione um arquivo KMZ ou KML.");
  return extrairVooKml(kml, file.name);
}
