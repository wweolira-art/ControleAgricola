export const PERMISSION_ADMIN = "admin";
export const PERMISSION_USERS_ADMIN = "admin:users";
export const PERMISSION_MAPA_CONFIG = "mapa:settings";
export const PERMISSION_BIOMETRIA_EDIT = "biometria:edit";
export const PERMISSION_BIOMETRIA_TAB_EDIT = "nativeTab:indicadores:analise-biometrica:edit";
export const PERMISSION_INDICADORES_EDIT = "siteGroup:3:edit";
export const PERMISSION_AUTORGAS_INSERT = "autorgas:insert";
export const PERMISSION_PRESENTATION = "page:presentation";

export function canConfigureFarmMap(permissions: string[] = []): boolean {
  return permissions.includes(PERMISSION_ADMIN) || permissions.includes(PERMISSION_MAPA_CONFIG);
}

/** A edição da subaba nativa também libera a edição dos seus lançamentos. */
export function canEditBiometria(permissions: string[] = []): boolean {
  return permissions.includes(PERMISSION_ADMIN)
    || permissions.includes(PERMISSION_BIOMETRIA_EDIT)
    || permissions.includes(PERMISSION_BIOMETRIA_TAB_EDIT)
    // Compatibilidade com a edição liberada para todo o grupo Indicadores.
    || permissions.includes(PERMISSION_INDICADORES_EDIT);
}

export const PAGE_PERMISSIONS = [
  { key: PERMISSION_PRESENTATION, label: "Gerar apresentação" },
  { key: PERMISSION_AUTORGAS_INSERT, label: "Acompanhamento Autorgas" },
  { key: "page:recursosHumanos", label: "Recursos Humanos" },
  { key: "page:contracts", label: "Controle de contratos" },
  { key: "page:externalSites", label: "Sites incorporados" },
  { key: PERMISSION_USERS_ADMIN, label: "Usuários e permissões" },
] as const;

export const COST_PLANNING_TABS = [
  { key: "tab:dash", label: "Visão geral" },
  { key: "tab:custoTalhao", label: "Custo por Talhão" },
  { key: "tab:premissas", label: "Premissas" },
  { key: "tab:autoCalc", label: "Cálculo automático" },
  { key: "tab:orcadoRealizado", label: "Orçado x realizado" },
  { key: "tab:resumo", label: "Relatório consolidado" },
  { key: "tab:activityLinks", label: "Associar realizado" },
  { key: "tab:subempenhos", label: "Subempenho" },
  { key: "tab:materials", label: "Materiais" },
] as const;

export function editPermissionKey(baseKey: string) {
  return `${baseKey}:edit`;
}

export function sheetPermissionKey(sheetId: number) {
  return `sheet:${sheetId}`;
}

export function siteGroupPermissionKey(groupId: number) {
  return `siteGroup:${groupId}`;
}

export function permissionCatalog() {
  return {
    admin: [{ key: PERMISSION_ADMIN, label: "Acesso total (administrador)" }, { key: PERMISSION_MAPA_CONFIG, label: "Configurar Mapa fazendas" }, { key: PERMISSION_BIOMETRIA_EDIT, label: "Editar análise biométrica" }],
    costPlanning: COST_PLANNING_TABS,
    pages: PAGE_PERMISSIONS,
    dynamic: {
      sheets: "Centros de custo individuais (sheet:{id})",
      siteGroups: "Sites e colheita (siteGroup:{id})",
      nativeTabs: "Subabas nativas (nativeTab:{nativeKey}:{tabId})",
      siteItems: "Subabas externas (siteItem:{id})",
    },
    editSuffix: ":edit",
  };
}

export function canAccessPermission(permissions: string[], key: string): boolean {
  if (!permissions.length) return true;
  if (permissions.includes(PERMISSION_ADMIN)) return true;
  return permissions.includes(key);
}

export function canEditPermission(permissions: string[], baseKey: string): boolean {
  if (!permissions.length) return true;
  if (permissions.includes(PERMISSION_ADMIN)) return true;
  if (baseKey === PERMISSION_ADMIN) return false;
  if (!canAccessPermission(permissions, baseKey)) return false;
  return permissions.includes(editPermissionKey(baseKey));
}

export function canManageUsers(permissions: string[]): boolean {
	return permissions.includes(PERMISSION_ADMIN);
}

export function canInsertAutorgas(permissions: string[] = []): boolean {
  return permissions.includes(PERMISSION_ADMIN) || permissions.includes(editPermissionKey(PERMISSION_AUTORGAS_INSERT));
}
