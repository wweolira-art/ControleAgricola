import { createHash, createHmac, timingSafeEqual } from "crypto";
import { PERMISSION_ADMIN } from "./permissions.js";
import { db } from "./db.js";
import { getUserPermissions } from "./user-permissions.js";
import { verifyPasswordHash } from "./password-verification.js";

export type AuthUser = {
  id: number;
  nome: string;
  email: string;
  permissions: string[];
};

type OrdsUsuario = {
  id_usuario: number;
  cod_funcionario?: number | null;
  perfil?: number | null;
  nome: string;
  email: string;
  senha_hash: string;
  ativo: number | boolean;
  data_cadastro?: string | null;
  data_ultimo_login?: string | null;
  links?: { rel: string; href: string }[];
};

type LocalUsuario = Omit<OrdsUsuario, "links">;

function ensureLocalUsersTable() {
  db.exec(`CREATE TABLE IF NOT EXISTS usuarios_local (
    id_usuario INTEGER PRIMARY KEY,
    cod_funcionario INTEGER,
    perfil INTEGER,
    nome TEXT NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE,
    senha_hash TEXT NOT NULL,
    ativo INTEGER NOT NULL DEFAULT 1,
    data_cadastro TEXT,
    data_ultimo_login TEXT,
    sincronizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_usuarios_local_email ON usuarios_local(email COLLATE NOCASE);
  CREATE INDEX IF NOT EXISTS idx_usuarios_local_funcionario ON usuarios_local(cod_funcionario);`);
}

function localUsuarioPorEmail(email: string) {
  ensureLocalUsersTable();
  return db.prepare("SELECT * FROM usuarios_local WHERE email = ? COLLATE NOCASE ORDER BY id_usuario DESC LIMIT 1").get(email.trim()) as LocalUsuario | undefined;
}

function localUsuarioPorFuncionario(codigo: number) {
  ensureLocalUsersTable();
  return db.prepare("SELECT * FROM usuarios_local WHERE cod_funcionario = ? ORDER BY id_usuario DESC LIMIT 1").get(codigo) as LocalUsuario | undefined;
}

function localUsuarioPorId(id: number) {
  ensureLocalUsersTable();
  return db.prepare("SELECT * FROM usuarios_local WHERE id_usuario = ?").get(id) as LocalUsuario | undefined;
}

function nowIso() {
  return new Date().toISOString();
}

/** Perfil exigido pela tabela ADMIN.USUARIO_API ao incluir um novo usuário. */
function defaultUsuarioPerfil() {
  const configured = Number(process.env.ORDS_USUARIO_PERFIL_PADRAO ?? 7);
  return Number.isSafeInteger(configured) && configured > 0 ? configured : 7;
}

function usuarioCollectionUrl() {
  const direct = process.env.ORDS_USUARIO_URL?.trim();
  if (direct) return direct.replace(/\/?$/, "/");
  throw new Error("Defina ORDS_USUARIO_URL no arquivo .env para acessar a API de usuários.");
}

function authSecret() {
  return process.env.AUTH_SECRET?.trim() || process.env.JWT_SECRET?.trim() || "planejamento-agricola-dev-secret";
}

function hashPassword(password: string) {
  return createHash("sha256").update(password, "utf8").digest("hex");
}

/**
 * Credencial local opcional para o administrador.
 * Quando ADMIN_PASSWORD estiver definida no .env, o login do administrador não
 * consulta a senha cadastrada na API ORDS.
 */
function adminFromEnv() {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return null;
  const email = (process.env.ADMIN_EMAIL?.trim() || "admin@agrocontrol.app").toLowerCase();
  const nome = process.env.ADMIN_NAME?.trim() || "Administrador";
  const rawId = Number(process.env.ADMIN_USER_ID ?? 1);
  const id = Number.isFinite(rawId) && rawId > 0 ? rawId : 1;
  return { email, password, nome, id };
}

function permissionsForUser(user: Pick<AuthUser, "id" | "email">) {
  const permissions = getUserPermissions(user.id);
  if (user.email.trim().toLowerCase() !== "admin@agrocontrol.app") return permissions;
  return permissions.includes(PERMISSION_ADMIN) ? permissions : [...permissions, PERMISSION_ADMIN].sort();
}

export function withUserPermissions(user: Omit<AuthUser, "permissions">): AuthUser {
  return { ...user, permissions: permissionsForUser(user) };
}

async function fetchOrdUsers(): Promise<OrdsUsuario[]> {
  type OrdsUsuarioCollection = {
    items?: OrdsUsuario[];
    hasMore?: boolean;
    limit?: number;
    offset?: number;
    links?: { rel?: string; href?: string }[];
  };

  const rows: OrdsUsuario[] = [];
  const visited = new Set<string>();
  let pageUrl = usuarioCollectionUrl();

  // ORDS paginates collection responses. Follow its `next` link so the user
  // table and the next-ID calculation see the same complete set as email
  // duplicate checks, which use a filtered collection request.
  for (let page = 0; page < 1000; page += 1) {
    const normalizedUrl = new URL(pageUrl).toString();
    if (visited.has(normalizedUrl)) {
      throw new Error("A API de usuários retornou um ciclo na paginação.");
    }
    visited.add(normalizedUrl);

    const res = await fetch(normalizedUrl, { headers: { Accept: "application/json" }, cache: "no-store" });
    if (!res.ok) {
      throw new Error(`API de usuários retornou ${res.status}: ${await readOrdsError(res)}`);
    }
    const data = (await res.json()) as OrdsUsuarioCollection;
    const items = data.items ?? [];
    rows.push(...items);
    if (!data.hasMore) return rows;

    const nextHref = data.links?.find((link) => link.rel?.toLowerCase() === "next")?.href;
    if (nextHref) {
      pageUrl = new URL(nextHref, normalizedUrl).toString();
      continue;
    }

    // Some ORDS handlers omit the `next` link but still provide the standard
    // page metadata, so construct the next offset as a fallback.
    const limit = Number(data.limit);
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new Error("A API de usuários indicou mais páginas, mas não informou o link ou o limite da próxima página.");
    }
    const nextUrl = new URL(normalizedUrl);
    nextUrl.searchParams.set("offset", String(Number(data.offset ?? 0) + limit));
    pageUrl = nextUrl.toString();
  }

  throw new Error("A API de usuários excedeu o limite de páginas consultadas.");
}

/** Importa os cadastros ORDS para o SQLite, preservando o hash original da senha. */
export async function sincronizarUsuariosOrds() {
  const rows = await fetchOrdUsers();
  ensureLocalUsersTable();
  const upsert = db.prepare(`INSERT INTO usuarios_local
    (id_usuario, cod_funcionario, perfil, nome, email, senha_hash, ativo, data_cadastro, data_ultimo_login, sincronizado_em)
    VALUES (@id_usuario, @cod_funcionario, @perfil, @nome, @email, @senha_hash, @ativo, @data_cadastro, @data_ultimo_login, CURRENT_TIMESTAMP)
    ON CONFLICT(id_usuario) DO UPDATE SET
      cod_funcionario=excluded.cod_funcionario, perfil=excluded.perfil, nome=excluded.nome,
      email=excluded.email, senha_hash=excluded.senha_hash, ativo=excluded.ativo,
      data_cadastro=excluded.data_cadastro, data_ultimo_login=excluded.data_ultimo_login,
      sincronizado_em=CURRENT_TIMESTAMP`);
  const transaction = db.transaction((users: OrdsUsuario[]) => {
    let importados = 0;
    for (const user of users) {
      const id = Number(user.id_usuario);
      const nome = String(user.nome ?? "").trim();
      const email = String(user.email ?? "").trim().toLowerCase();
      const senhaHash = String(user.senha_hash ?? "").trim();
      if (!Number.isSafeInteger(id) || id <= 0 || !nome || !email || !senhaHash) continue;
      const ativo = user.ativo === true || user.ativo === 1 || String(user.ativo).trim().toLowerCase() === "true";
      upsert.run({
        id_usuario: id,
        cod_funcionario: user.cod_funcionario == null ? null : Number(user.cod_funcionario),
        perfil: user.perfil == null ? null : Number(user.perfil),
        nome,
        email,
        senha_hash: senhaHash,
        ativo: ativo ? 1 : 0,
        data_cadastro: user.data_cadastro ?? null,
        data_ultimo_login: user.data_ultimo_login ?? null,
      });
      importados += 1;
    }
    return importados;
  });
  const importados = transaction(rows);
  return { importados, registrosOrds: rows.length };
}

export async function adminUserEmail(id: number): Promise<string> {
  const user = localUsuarioPorId(id);
  const email = user?.email?.trim().toLowerCase();
  if (!email) throw new Error("Usuário não encontrado no cadastro local.");
  return email;
}

/** A coluna legada de e-mail é obrigatória, mas não precisa ser informada. */
function generatedEmail(codFuncionario: number) {
  return `funcionario-${codFuncionario}@agrocontrol.local`;
}

export type AdminUserRow = {
  id: number;
  codFuncionario: number | null;
  nome: string;
  email: string;
  ativo: boolean;
  permissions: string[];
};

export async function listAdminUsers(): Promise<AdminUserRow[]> {
  ensureLocalUsersTable();
  const rows = db.prepare("SELECT * FROM usuarios_local ORDER BY nome COLLATE NOCASE").all() as LocalUsuario[];
  return rows
    .map((row) => ({
      id: row.id_usuario,
      codFuncionario: row.cod_funcionario ?? null,
      nome: row.nome,
      email: row.email,
      ativo: Boolean(row.ativo),
      permissions: permissionsForUser({ id: row.id_usuario, email: row.email }),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export async function createAdminUser(input: {
  codFuncionario?: number | null;
  nome: string;
  email?: string;
  password: string;
  ativo?: boolean;
}) {
  const nome = input.nome.trim();
  const codFuncionario = input.codFuncionario == null ? null : Number(input.codFuncionario);
  const suppliedEmail = input.email?.trim().toLowerCase() ?? "";
  const email = suppliedEmail || (codFuncionario != null ? generatedEmail(codFuncionario) : "");
  const password = input.password;
  if ((codFuncionario != null && (!Number.isSafeInteger(codFuncionario) || codFuncionario <= 0 || codFuncionario > 9999999999)) || !nome || !password || !email) {
    throw new Error("Informe nome, senha e código do funcionário ou e-mail válido.");
  }
  if (password.length < 6) {
    throw new Error("A senha deve ter pelo menos 6 caracteres.");
  }
  ensureLocalUsersTable();
  const existingFuncionario = codFuncionario == null ? null : localUsuarioPorFuncionario(codFuncionario);
  if (existingFuncionario) throw new Error("Já existe um usuário para este código de funcionário.");
  const existing = localUsuarioPorEmail(email);
  if (existing) throw new Error(suppliedEmail ? "Já existe um usuário com este e-mail." : "Já existe um usuário para este código de funcionário.");
  const id = Number((db.prepare("SELECT COALESCE(MAX(id_usuario), 0) + 1 AS id FROM usuarios_local").get() as { id: number }).id);
  const ativo = input.ativo === false ? 0 : 1;
  db.prepare(`INSERT INTO usuarios_local (id_usuario, cod_funcionario, perfil, nome, email, senha_hash, ativo, data_cadastro, data_ultimo_login)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`).run(id, codFuncionario, defaultUsuarioPerfil(), nome, email, hashPassword(password), ativo, nowIso());
  return {
    id,
    codFuncionario,
    nome,
    email,
    ativo: Boolean(ativo),
    permissions: getUserPermissions(id),
  } satisfies AdminUserRow;
}

export async function updateAdminUser(
  id: number,
  input: { codFuncionario?: number | null; nome?: string; email?: string; password?: string; ativo?: boolean },
) {
  const user = localUsuarioPorId(id);
  if (!user) throw new Error("Usuário não encontrado.");

  const nome = input.nome?.trim() || user.nome;
  const codFuncionario = input.codFuncionario === undefined ? user.cod_funcionario ?? null : input.codFuncionario == null ? null : Number(input.codFuncionario);
  if (codFuncionario !== null && (!Number.isSafeInteger(codFuncionario) || codFuncionario <= 0 || codFuncionario > 9999999999)) throw new Error("Código de funcionário inválido.");
  const email = (input.email?.trim() || user.email).toLowerCase();
  const nextHash = input.password?.trim() ? hashPassword(input.password.trim()) : user.senha_hash;
  const ativo = input.ativo == null ? Boolean(user.ativo) : input.ativo;

  if (input.password?.trim() && input.password.trim().length < 6) {
    throw new Error("A senha deve ter pelo menos 6 caracteres.");
  }

  if (codFuncionario !== null && codFuncionario !== user.cod_funcionario) {
    const existing = localUsuarioPorFuncionario(codFuncionario);
    if (existing && existing.id_usuario !== id) throw new Error("Já existe um usuário para este código de funcionário.");
  }
  const existingEmail = localUsuarioPorEmail(email);
  if (existingEmail && existingEmail.id_usuario !== id) throw new Error("Já existe um usuário com este e-mail.");
  db.prepare(`UPDATE usuarios_local SET cod_funcionario=?, nome=?, email=?, senha_hash=?, ativo=? WHERE id_usuario=?`)
    .run(codFuncionario, nome, email, nextHash, ativo ? 1 : 0, id);

  return {
    id,
    codFuncionario,
    nome,
    email,
    ativo,
    permissions: getUserPermissions(id),
  } satisfies AdminUserRow;
}

export async function verifyStoredPassword(email: string, password: string) {
  const localAdmin = adminFromEnv();
  if (localAdmin && email.trim().toLowerCase() === localAdmin.email) {
    const ok = safeEqualText(password, localAdmin.password);
    return { ok, reason: ok ? null : "Senha incorreta." };
  }
  const user = localUsuarioPorEmail(email);
  if (!user) return { ok: false as const, reason: "Usuário não encontrado." };
  if (!user.ativo || user.ativo === 0) return { ok: false as const, reason: "Usuário inativo." };
  const ok = await verifyPasswordHash(password, user.senha_hash);
  return { ok, reason: ok ? null : "Senha incorreta." };
}

function safeEqualText(a: string, b: string) {
  const left = Buffer.from(String(a), "utf8");
  const right = Buffer.from(String(b), "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function readOrdsError(res: Response) {
  const text = await res.text();
  try {
    const data = JSON.parse(text) as { message?: string; error?: string };
    return data.message || data.error || text.slice(0, 200);
  } catch {
    return text.slice(0, 200) || `HTTP ${res.status}`;
  }
}

export async function loginWithCredentials(identifier: string, password: string): Promise<AuthUser> {
  const trimmedIdentifier = identifier.trim();
  const trimmedPassword = password;
  if (!trimmedIdentifier || !trimmedPassword) {
    throw new Error("Informe e-mail ou código do funcionário e senha.");
  }

  const localAdmin = adminFromEnv();
  if (localAdmin && trimmedIdentifier.toLowerCase() === localAdmin.email) {
    if (!safeEqualText(trimmedPassword, localAdmin.password)) {
      throw new Error("E-mail ou senha incorretos.");
    }
    return withUserPermissions({
      id: localAdmin.id,
      nome: localAdmin.nome,
      email: localAdmin.email,
    });
  }

  const code = Number(trimmedIdentifier);
  const user = Number.isSafeInteger(code) && code > 0
    ? localUsuarioPorFuncionario(code)
    : localUsuarioPorEmail(trimmedIdentifier);
  if (!user) {
    throw new Error("E-mail ou senha incorretos.");
  }
  if (!user.ativo || user.ativo === 0) {
    throw new Error("Usuário inativo. Peça liberação ao administrador.");
  }

  if (!(await verifyPasswordHash(trimmedPassword, user.senha_hash))) {
    throw new Error("E-mail ou senha incorretos.");
  }

  db.prepare("UPDATE usuarios_local SET data_ultimo_login = ? WHERE id_usuario = ?").run(nowIso(), user.id_usuario);

  return withUserPermissions({
    id: user.id_usuario,
    nome: user.nome,
    email: user.email,
  });
}

type SessionPayload = AuthUser & { exp?: number };

export function createSessionToken(user: AuthUser) {
  // A sessão permanece válida neste dispositivo até o usuário sair ou a chave
  // AUTH_SECRET ser alterada. Tokens antigos com expiração continuam sendo
  // aceitos somente até a data que já carregam.
  const payload: SessionPayload = { ...user };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", authSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): AuthUser | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", authSecret()).update(body).digest("base64url");
  if (!safeEqualText(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!payload?.id || !payload.email || !payload.nome) return null;
    if (payload.exp != null && (!Number.isFinite(payload.exp) || payload.exp < Date.now())) return null;
    return withUserPermissions({ id: payload.id, nome: payload.nome, email: payload.email });
  } catch {
    return null;
  }
}

export function readBearerToken(header: string | undefined) {
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}
