import type Database from "better-sqlite3";

function invalido(mensagem: string): never {
  const erro = new Error(mensagem) as Error & { status: number };
  erro.status = 400;
  throw erro;
}

export function criarCadastroFrentistas(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS transporte_frentistas (
    id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL COLLATE NOCASE UNIQUE
  );
  CREATE TABLE IF NOT EXISTS transporte_caminhao_frentista (
    caminhao TEXT PRIMARY KEY, frentista_id INTEGER NOT NULL,
    FOREIGN KEY (frentista_id) REFERENCES transporte_frentistas(id)
  );
  CREATE TABLE IF NOT EXISTS transporte_frentista_combustivel (
    frentista_id INTEGER NOT NULL, data_inicio TEXT NOT NULL, data_fim TEXT NOT NULL,
    valor REAL NOT NULL, PRIMARY KEY (frentista_id, data_inicio, data_fim),
    FOREIGN KEY (frentista_id) REFERENCES transporte_frentistas(id)
  );`);
  const listar = () => db.prepare("SELECT id, nome FROM transporte_frentistas ORDER BY nome COLLATE NOCASE").all();
  const vinculos = () => db.prepare(`SELECT v.caminhao, f.id AS frentistaId, f.nome AS frentista
    FROM transporte_caminhao_frentista v JOIN transporte_frentistas f ON f.id = v.frentista_id ORDER BY v.caminhao`).all();
  const caminhoes = () => (db.prepare("SELECT DISTINCT caminhao FROM entrada_cana_caminhao_local WHERE caminhao IS NOT NULL AND TRIM(caminhao) <> '' ORDER BY caminhao").all() as { caminhao: string }[]).map((row) => row.caminhao);
  const salvar = (nomeValor: unknown, idValor?: unknown) => {
    const nome = String(nomeValor ?? "").trim();
    if (!nome) invalido("Informe o nome do fornecedor.");
    const duplicado = db.prepare("SELECT id FROM transporte_frentistas WHERE nome = ? COLLATE NOCASE AND id <> ?").get(nome, Number(idValor) || 0);
    if (duplicado) invalido("Já existe um fornecedor com esse nome.");
    if (idValor != null) {
      const id = Number(idValor);
      if (!Number.isSafeInteger(id) || id <= 0 || !db.prepare("UPDATE transporte_frentistas SET nome = ? WHERE id = ?").run(nome, id).changes) invalido("Fornecedor não encontrado.");
    } else db.prepare("INSERT INTO transporte_frentistas (nome) VALUES (?)").run(nome);
    return listar();
  };
  const excluir = (idValor: unknown) => {
    const id = Number(idValor);
    if (!Number.isSafeInteger(id) || id <= 0) invalido("Fornecedor inválido.");
    if (db.prepare("SELECT 1 FROM transporte_caminhao_frentista WHERE frentista_id = ? LIMIT 1").get(id)) invalido("Remova os vínculos dos caminhões antes de excluir o fornecedor.");
    if (db.prepare("SELECT 1 FROM transporte_frentista_combustivel WHERE frentista_id = ? LIMIT 1").get(id)) invalido("Este fornecedor possui valores de combustível registrados e não pode ser excluído.");
    if (!db.prepare("DELETE FROM transporte_frentistas WHERE id = ?").run(id).changes) invalido("Fornecedor não encontrado.");
    return listar();
  };
  const vincular = (caminhaoValor: unknown, idValor: unknown) => {
    const caminhao = String(caminhaoValor ?? "").trim();
    const id = Number(idValor);
    if (!caminhao) invalido("Informe o caminhão.");
    if (!Number.isSafeInteger(id) || id <= 0 || !db.prepare("SELECT 1 FROM transporte_frentistas WHERE id = ?").get(id)) invalido("Selecione um fornecedor cadastrado.");
    db.prepare(`INSERT INTO transporte_caminhao_frentista (caminhao, frentista_id) VALUES (?, ?)
      ON CONFLICT(caminhao) DO UPDATE SET frentista_id = excluded.frentista_id`).run(caminhao, id);
    return vinculos();
  };
  const desvincular = (caminhao: string) => {
    db.prepare("DELETE FROM transporte_caminhao_frentista WHERE caminhao = ?").run(caminhao);
    return vinculos();
  };
  const combustivel = (id: number, inicio: string, fim: string) => {
    const row = db.prepare("SELECT valor FROM transporte_frentista_combustivel WHERE frentista_id = ? AND data_inicio = ? AND data_fim = ?").get(id, inicio, fim) as { valor: number } | undefined;
    return row?.valor ?? 0;
  };
  const salvarCombustivel = (idValor: unknown, inicioValor: unknown, fimValor: unknown, valorEntrada: unknown) => {
    const id = Number(idValor), inicio = String(inicioValor ?? ""), fim = String(fimValor ?? ""), valor = Number(valorEntrada);
    if (!Number.isSafeInteger(id) || id <= 0 || !db.prepare("SELECT 1 FROM transporte_frentistas WHERE id = ?").get(id)) invalido("Selecione um fornecedor cadastrado.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim) || inicio > fim) invalido("Informe um período válido para o combustível.");
    if (!Number.isFinite(valor) || valor < 0) invalido("Informe um valor de combustível válido.");
    const centavos = Math.round(valor * 100) / 100;
    if (centavos === 0) db.prepare("DELETE FROM transporte_frentista_combustivel WHERE frentista_id = ? AND data_inicio = ? AND data_fim = ?").run(id, inicio, fim);
    else db.prepare(`INSERT INTO transporte_frentista_combustivel VALUES (?, ?, ?, ?) ON CONFLICT(frentista_id, data_inicio, data_fim) DO UPDATE SET valor = excluded.valor`).run(id, inicio, fim, centavos);
    return { valor: centavos };
  };
  return { listar, salvar, excluir, vinculos, vincular, desvincular, caminhoes, combustivel, salvarCombustivel };
}
