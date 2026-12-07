import oracledb from "oracledb";
import { getOracleConnection, loadEnvFile } from "../server/oracle.js";
import { escolherReferencia, type Registro } from "./rotina-fiscal-plano.js";

// Prévia:   npx tsx scripts/aplicar-rotina-fiscal.ts 134046
// Gravação: npx tsx scripts/aplicar-rotina-fiscal.ts 134046 --aplicar
const argumentos = process.argv.slice(2);
const aplicar = argumentos.includes("--aplicar");
const numeros = argumentos.filter((arg) => arg !== "--aplicar");
if (numeros.length !== 1 || !/^\d{1,12}$/.test(numeros[0])) {
  console.error("Uso: npx tsx scripts/aplicar-rotina-fiscal.ts <solicitação> [--aplicar]");
  process.exit(1);
}
const solicitacao = Number(numeros[0]);
const opts = { outFormat: oracledb.OUT_FORMAT_OBJECT };
type Candidato = {
  COD_MATERIAL: number; DESCRICAO: string; COD_FORNECEDOR: number;
  COD_GRUPOEMPRESA: number; COD_EMPRESA: number; COD_FILIAL: number;
  COD_FAMILIA: number; COD_GRUPOMATERIAL: number; ANO: string; NR_COTACAO: number; PRECO: number | null;
};
type Alvo = Omit<Candidato, "NR_COTACAO" | "ANO" | "PRECO"> & { inicio: string; cotacoes: number[]; semPreco: number[] };
type Plano = { alvo: Alvo; estado: "existente" | "revisar" | "criar"; motivo: string; referencia?: Registro };

async function planejar(conn: oracledb.Connection): Promise<Plano[]> {
  const resultado = await conn.execute(`
    SELECT DISTINCT i.cod_material, m.descricao, c.cod_fornecedor, c.cod_grupoempresa, c.cod_empresa, c.cod_filial,
           m.cod_familia, m.cod_grupomaterial, TO_CHAR(c.datageracao, 'YYYY') ano, i.nr_cotacao, i.preco
      FROM material.resultadocotacaoitem i
      JOIN material.cotacao c ON c.nr_cotacao=i.nr_cotacao
      JOIN material.solicitacaocompra s ON s.nr_solicitacao=i.nr_solicitacao
      JOIN material.material m ON m.cod_material=i.cod_material
     WHERE i.nr_solicitacao=:solicitacao AND s.situacao='P'
       AND c.pendente<>'C' AND i.calculoefetuado='F' AND NVL(i.situacao,'N')<>'C'
     ORDER BY i.cod_material, c.cod_fornecedor, i.nr_cotacao`, { solicitacao }, opts);
  const grupos = new Map<string, Alvo>();
  for (const row of (resultado.rows ?? []) as Candidato[]) {
    if (!/^\d{4}$/.test(row.ANO)) throw new Error(`Cotação ${row.NR_COTACAO} sem data de geração válida.`);
    const key = [row.COD_GRUPOEMPRESA, row.COD_EMPRESA, row.COD_FILIAL, row.COD_MATERIAL, row.COD_FORNECEDOR].join(":");
    const anterior = grupos.get(key);
    if (anterior && (anterior.COD_FAMILIA !== row.COD_FAMILIA || anterior.COD_GRUPOMATERIAL !== row.COD_GRUPOMATERIAL)) throw new Error("Família ou grupo divergente para o mesmo material.");
    const alvo = anterior ?? { COD_MATERIAL: row.COD_MATERIAL, DESCRICAO: row.DESCRICAO, COD_FORNECEDOR: row.COD_FORNECEDOR, COD_GRUPOEMPRESA: row.COD_GRUPOEMPRESA, COD_EMPRESA: row.COD_EMPRESA, COD_FILIAL: row.COD_FILIAL, COD_FAMILIA: row.COD_FAMILIA, COD_GRUPOMATERIAL: row.COD_GRUPOMATERIAL, inicio: `${row.ANO}-01-01`, cotacoes: [], semPreco: [] };
    if (`${row.ANO}-01-01` < alvo.inicio) alvo.inicio = `${row.ANO}-01-01`;
    if (!alvo.cotacoes.includes(row.NR_COTACAO)) alvo.cotacoes.push(row.NR_COTACAO);
    if ((row.PRECO == null || row.PRECO <= 0) && !alvo.semPreco.includes(row.NR_COTACAO)) alvo.semPreco.push(row.NR_COTACAO);
    grupos.set(key, alvo);
  }
  const planos: Plano[] = [];
  for (const alvo of grupos.values()) {
    const binds = { g: alvo.COD_GRUPOEMPRESA, e: alvo.COD_EMPRESA, f: alvo.COD_FILIAL, m: alvo.COD_MATERIAL, p: alvo.COD_FORNECEDOR, inicio: alvo.inicio };
    const historico = await conn.execute(`SELECT sequencia, cod_familia, cod_grupomaterial, cod_aplicacao, TO_CHAR(datainicio,'YYYY-MM-DD') inicio,
      TO_CHAR(datatermino,'YYYY-MM-DD') fim,
      CASE WHEN datainicio<=TO_DATE(:inicio,'YYYY-MM-DD') AND (datatermino IS NULL OR datatermino>=TRUNC(SYSDATE)) THEN 1 ELSE 0 END cobre
      FROM material.rotinafiscalentrada
      WHERE cod_grupoempresa=:g AND cod_empresa=:e AND cod_filial=:f AND cod_material=:m AND cod_fornecedor=:p
        AND (datatermino IS NULL OR datatermino>=TO_DATE(:inicio,'YYYY-MM-DD')) ORDER BY datainicio`, binds, opts);
    const existentes = (historico.rows ?? []) as { SEQUENCIA: number; COD_FAMILIA: number; COD_GRUPOMATERIAL: number; COD_APLICACAO: number; INICIO: string; FIM: string | null; COBRE: number }[];
    if (existentes.length) {
      const cobre = existentes.find((r) => r.COBRE === 1 && r.COD_FAMILIA === alvo.COD_FAMILIA && r.COD_GRUPOMATERIAL === alvo.COD_GRUPOMATERIAL && r.COD_APLICACAO === 2);
      planos.push({ alvo, estado: cobre ? "existente" : "revisar", motivo: cobre ? `Rotina ${cobre.SEQUENCIA} cobre a vigência para a aplicação 2; confirme sua aplicação no cálculo.` : "Há histórico com vigência, família, grupo ou aplicação diferentes; é necessária revisão." });
      continue;
    }
    const referencias = await conn.execute(`SELECT * FROM material.rotinafiscalentrada
      WHERE cod_grupoempresa=:g AND cod_empresa=:e AND cod_filial=:f AND cod_material=:m
        AND cod_familia=:familia AND cod_grupomaterial=:grupo
        AND datainicio<=TO_DATE(:inicio,'YYYY-MM-DD') AND (datatermino IS NULL OR datatermino>=TRUNC(SYSDATE))
      ORDER BY sequencia`, { g: binds.g, e: binds.e, f: binds.f, m: binds.m, familia: alvo.COD_FAMILIA, grupo: alvo.COD_GRUPOMATERIAL, inicio: binds.inicio }, opts);
    const escolha = escolherReferencia((referencias.rows ?? []) as Registro[]);
    if (!escolha.referencia) { planos.push({ alvo, estado: "revisar", motivo: escolha.motivo ?? "Sem referência." }); continue; }
    const ref = escolha.referencia;
    if (Number(ref.NUMEROCONTRATO ?? 0) !== 0 || ref.NUMERO_OPERACAO != null || ref.COD_TIPOFORNECEDOR != null || ref.COD_BENEFICIO != null) {
      planos.push({ alvo, estado: "revisar", motivo: "A referência tem contrato, operação, tipo de fornecedor ou benefício específico." }); continue;
    }
    planos.push({ alvo, estado: "criar", motivo: `Copiar referência ${ref.SEQUENCIA}; confirme a adequação para o fornecedor.`, referencia: ref });
  }
  return planos;
}

function mostrar(planos: Plano[]) {
  if (!planos.length) { console.log("Nenhum item com cálculo pendente encontrado para esta solicitação."); return; }
  console.table(planos.map(({ alvo: a, estado, motivo }) => ({ material: a.COD_MATERIAL, descricao: a.DESCRICAO, fornecedor: a.COD_FORNECEDOR, gef: `${a.COD_GRUPOEMPRESA}/${a.COD_EMPRESA}/${a.COD_FILIAL}`, cotacoes: a.cotacoes.join(", "), inicio: a.inicio, sem_preco: a.semPreco.join(", ") || "—", situacao: estado, detalhe: motivo })));
  const exibidas = new Set<unknown>();
  for (const plano of planos) {
    const ref = plano.referencia;
    if (plano.estado !== "criar" || !ref || exibidas.has(ref.SEQUENCIA)) continue;
    exibidas.add(ref.SEQUENCIA);
    console.log(`Campos da referência ${ref.SEQUENCIA}:`, JSON.stringify(ref, null, 2));
  }
}

loadEnvFile();
const leitor = await getOracleConnection();
try {
  const planos = await planejar(leitor);
  mostrar(planos);
  if (!aplicar) {
    console.log("PRÉVIA: nenhum dado foi alterado. Revise as referências com o responsável fiscal antes de usar --aplicar.");
  } else if (planos.some((p) => p.estado === "revisar")) {
    console.error("Gravação cancelada: há casos que exigem revisão; nenhuma rotina foi inserida.");
    process.exitCode = 1;
  } else if (!planos.some((p) => p.estado === "criar")) {
    console.log("Nenhuma rotina precisa ser criada.");
  } else {
    if (!process.env.ORACLE_WRITE_USER || !process.env.ORACLE_WRITE_PASSWORD) throw new Error("Configure ORACLE_WRITE_USER e ORACLE_WRITE_PASSWORD no .env.");
    const writer = await oracledb.getConnection({ user: process.env.ORACLE_WRITE_USER, password: process.env.ORACLE_WRITE_PASSWORD, connectString: process.env.ORACLE_CONNECT_STRING || process.env.ORACLE_DSN || process.env.DB_CONNECT_STRING });
    writer.callTimeout = 15000;
    try {
      const atual = await planejar(writer);
      const resumo = (p: Plano[]) => JSON.stringify(p.map(x => ({ alvo: x.alvo, estado: x.estado, referencia: x.referencia })));
      if (resumo(atual) !== resumo(planos)) throw new Error("Os dados mudaram desde a prévia; execute novamente antes de gravar.");
      const cols = ((await writer.execute(`SELECT column_name FROM all_tab_columns WHERE owner='MATERIAL' AND table_name='ROTINAFISCALENTRADA' ORDER BY column_id`, {}, opts)).rows as { COLUMN_NAME: string }[]).map(x => x.COLUMN_NAME);
      if (!cols.includes("SEQUENCIA")) throw new Error("Estrutura da tabela não encontrada.");
      const criadas: { material: number; fornecedor: number; sequencia: unknown }[] = [];
      for (const { alvo: a, referencia } of atual.filter(p => p.estado === "criar")) {
        if (!referencia) throw new Error("Referência ausente.");
        const before = (await writer.execute(`SELECT sequencia FROM material.rotinafiscalentrada WHERE cod_material=:m AND cod_fornecedor=:p`, { m: a.COD_MATERIAL, p: a.COD_FORNECEDOR }, opts)).rows as { SEQUENCIA: number }[];
        const idsAntes = new Set(before.map(x => x.SEQUENCIA));
        const binds: Record<string, unknown> = { inicio: a.inicio };
        const valores = cols.map((nome, i) => {
          if (nome === "DATAINICIO") return "TO_DATE(:inicio,'YYYY-MM-DD')";
          if (nome === "SEQUENCIA") return "0";
          binds[`v${i}`] = nome === "COD_FORNECEDOR" ? a.COD_FORNECEDOR : referencia[nome];
          return `:v${i}`;
        });
        const inserted = await writer.execute(`INSERT INTO material.rotinafiscalentrada (${cols.join(",")}) VALUES (${valores.join(",")})`, binds);
        if (inserted.rowsAffected !== 1) throw new Error("Quantidade inesperada de linhas inseridas.");
        const after = (await writer.execute(`SELECT * FROM material.rotinafiscalentrada WHERE cod_material=:m AND cod_fornecedor=:p`, { m: a.COD_MATERIAL, p: a.COD_FORNECEDOR }, opts)).rows as Registro[];
        const novas = after.filter(x => !idsAntes.has(Number(x.SEQUENCIA)));
        const nova = novas[0];
        if (novas.length !== 1 || nova.COD_GRUPOEMPRESA !== a.COD_GRUPOEMPRESA || nova.COD_EMPRESA !== a.COD_EMPRESA || nova.COD_FILIAL !== a.COD_FILIAL || nova.COD_FAMILIA !== a.COD_FAMILIA || nova.COD_GRUPOMATERIAL !== a.COD_GRUPOMATERIAL || !escolherReferencia([referencia, nova]).referencia) throw new Error("Conferência falhou ou houve replicação inesperada; lote revertido.");
        const vigencia = (await writer.execute(`SELECT COUNT(*) total FROM material.rotinafiscalentrada WHERE sequencia=:seq AND datainicio=TO_DATE(:inicio,'YYYY-MM-DD')`, { seq: nova.SEQUENCIA, inicio: a.inicio }, opts)).rows as { TOTAL: number }[];
        if (vigencia[0]?.TOTAL !== 1) throw new Error("A vigência gravada difere da prévia; lote revertido.");
        criadas.push({ material: a.COD_MATERIAL, fornecedor: a.COD_FORNECEDOR, sequencia: nova.SEQUENCIA });
      }
      await writer.commit();
      console.log("Rotinas gravadas:", criadas);
    } catch (error) {
      await writer.rollback();
      throw error;
    } finally { await writer.close(); }
  }
} catch (error) {
  console.error("Falha:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await leitor.close();
  // O pool do projeto mantém conexões abertas; encerra o processo após a liberação.
  process.exit(process.exitCode || 0);
}
