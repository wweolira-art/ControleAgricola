export type IndicadoresReportId =
  | "irrigacao"
  | "ciclo-produtivo"
  | "meteorologico"
  | "analise-biometrica"
  | "mapa-fazendas"
  | "compactacao-solo"
  | "analise-geral-fazendas"
  | "rendimento-agricola"
  | "colheita-producao"
  | "disponibilidade-equipamentos"
  | "combustivel"
  | "pneus"
  | "manutencao"
  | "gestao-manutencao"
  | "lubrificacao"
  | "materiais"
  | "controle-ferramentas"
  | "controle-multas"
  | "seguranca-trabalho";

export type NativeEmbedTab = { id: string; label: string; native?: boolean };

export type IndicadoresSectionId = "agricola" | "automotivo" | "seguranca-trabalho";

export const INDICADORES_GROUPS: {
  id: IndicadoresSectionId;
  title: string;
  reports: Array<NativeEmbedTab & { id: IndicadoresReportId }>;
}[] = [
  {
    id: "agricola",
    title: "Agrícola",
    reports: [
      { id: "irrigacao", label: "Irrigação", native: true },
      { id: "meteorologico", label: "Relatório meteorológico" },
      { id: "analise-biometrica", label: "Análise biométrica", native: true },
      { id: "ciclo-produtivo", label: "Ciclo Produtivo", native: true },
      { id: "mapa-fazendas", label: "Mapa fazendas", native: true },
      { id: "compactacao-solo", label: "Compactação do solo", native: true },
      { id: "analise-geral-fazendas", label: "Análise geral das fazendas", native: true },
      { id: "rendimento-agricola", label: "Rendimento Agrícola", native: true },
      { id: "colheita-producao", label: "Gestão de colheita-CTT", native: true },
    ],
  },
  {
    id: "automotivo",
    title: "Automotivo",
    reports: [
      { id: "combustivel", label: "Combustível", native: true },
      { id: "pneus", label: "Controle de pneus", native: true },
      { id: "manutencao", label: "Manutenção programada", native: true },
      { id: "gestao-manutencao", label: "Gestão de manutenção", native: true },
      { id: "lubrificacao", label: "Controle de lubrificação", native: true },
      { id: "materiais", label: "Gestão de materiais", native: true },
      { id: "controle-ferramentas", label: "Controle de Ferramentas", native: true },
      { id: "controle-multas", label: "Controle de Multas", native: true },
    ],
  },
  {
    id: "seguranca-trabalho",
    title: "Segurança do trabalho",
    reports: [{ id: "seguranca-trabalho", label: "Gestão de material", native: true }],
  },
];

export const INDICADORES_REPORTS = INDICADORES_GROUPS.flatMap((entry) => entry.reports);

export function indicadoresSectionOf(tabId: string | undefined): IndicadoresSectionId | undefined {
  if (!tabId) return undefined;
  return INDICADORES_GROUPS.find((entry) => entry.reports.some((report) => report.id === tabId))?.id;
}

export function indicadoresSectionBySlug(slug: string): IndicadoresSectionId | undefined {
  const key = slug
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  return INDICADORES_GROUPS.find((entry) => entry.id === key || entry.title.toLowerCase() === slug.trim().toLowerCase())?.id;
}

export function indicadoresSectionTitle(section: IndicadoresSectionId) {
  return INDICADORES_GROUPS.find((entry) => entry.id === section)?.title ?? section;
}

export const GESTAO_COLHEITA_EMBED_TABS: NativeEmbedTab[] = [
  { id: "entrada-caminhao", label: "Entrada cana caminhão", native: true },
  { id: "entrada-caminhao-completa", label: "Produção Operador", native: true },
  { id: "entrada-maquina", label: "Entrada cana máquina", native: true },
  { id: "associar-equipamento", label: "Associar equipamento", native: true },
  { id: "horas-maquina", label: "Horas máquina", native: true },
  { id: "associar-fazenda", label: "Associar fazenda", native: true },
  { id: "encerramento-ordens", label: "Encerrar ordens colheita", native: true },
  { id: "liberacao-colheita", label: "Liberação de colheita", native: true },
  { id: "resumo-transporte", label: "Resumo transporte cana", native: true },
  { id: "motoristas-canavieiros", label: "Motoristas canavieiros", native: true },
  { id: "import-aviacao", label: "Importar mapa de aviação", native: true },
  { id: "import", label: "Importar planilha", native: true },
];

export const NATIVE_EMBED_TABS: Record<string, NativeEmbedTab[]> = {
  indicadores: INDICADORES_REPORTS,
  "gestao-colheita": GESTAO_COLHEITA_EMBED_TABS,
};

export function nativeTabsForGroup(nativeKey: string | null | undefined): NativeEmbedTab[] {
  if (!nativeKey) return [];
  return NATIVE_EMBED_TABS[nativeKey] ?? [];
}

export function isNativeTabHidden(hiddenIds: string[] | undefined, tabId: string) {
  return Boolean(hiddenIds?.includes(tabId));
}
