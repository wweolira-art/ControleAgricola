const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');

async function simular({ replicar = false } = {}) {
  const referencia = {COD_GRUPOEMPRESA:1,COD_EMPRESA:1,COD_FILIAL:1,COD_MATERIAL:123,COD_FORNECEDOR:10,COD_FAMILIA:34,COD_GRUPOMATERIAL:2,COD_APLICACAO:2,DATAINICIO:new Date('2020-01-01T00:00:00Z'),DATATERMINO:null,SEQUENCIA:77,COD_TRIBUTACAOICMS:60,ALIQUOTA_ICMS:0,GERACREDITOICMS:'N',NUMEROCONTRATO:0,NUMERO_OPERACAO:null,COD_TIPOFORNECEDOR:null,COD_BENEFICIO:null};
  const alvo = {COD_MATERIAL:123,DESCRICAO:'Peça',COD_FORNECEDOR:99,COD_GRUPOEMPRESA:1,COD_EMPRESA:1,COD_FILIAL:1,COD_FAMILIA:34,COD_GRUPOMATERIAL:2,ANO:'2026',NR_COTACAO:456,PRECO:10};
  const estado = {criadas:[],commit:false,rollback:false};
  const conexao = {
    async execute(sql, binds = {}) {
      if (sql.includes('FROM material.resultadocotacaoitem')) return {rows:[alvo]};
      if (sql.includes('SELECT sequencia, cod_familia')) return {rows:[]};
      if (sql.includes('SELECT * FROM material.rotinafiscalentrada') && sql.includes('cod_familia=:familia')) return {rows:[referencia]};
      if (sql.includes('FROM all_tab_columns')) return {rows:Object.keys(referencia).map(COLUMN_NAME => ({COLUMN_NAME}))};
      if (sql.includes('SELECT sequencia FROM material.rotinafiscalentrada')) return {rows:estado.criadas.map(x=>({SEQUENCIA:x.SEQUENCIA}))};
      if (sql.startsWith('INSERT INTO material.rotinafiscalentrada')) {
        const criado = {...referencia,COD_FORNECEDOR:99,DATAINICIO:new Date('2026-01-01T00:00:00Z'),SEQUENCIA:78};
        assert.equal(binds.inicio,'2026-01-01');
        estado.criadas.push(criado);
        if(replicar) estado.criadas.push({...criado,SEQUENCIA:79,COD_FILIAL:2});
        return {rowsAffected:1};
      }
      if (sql.includes('SELECT * FROM material.rotinafiscalentrada') && sql.includes('cod_fornecedor=:p')) return {rows:estado.criadas};
      if (sql.includes('SELECT COUNT(*) total FROM material.rotinafiscalentrada WHERE sequencia=')) return {rows:[{TOTAL:1}]};
      throw new Error(`Consulta inesperada: ${sql}`);
    },
    async commit(){estado.commit=true}, async rollback(){estado.rollback=true;estado.criadas=[]}, async close(){},
  };
  globalThis.__rotinaTest = {conexao};
  const mocks = {
    'oracledb': 'export default {OUT_FORMAT_OBJECT: 4002, getConnection: async () => globalThis.__rotinaTest.conexao}',
    '../server/oracle.js': 'export const getOracleConnection = async () => globalThis.__rotinaTest.conexao; export const loadEnvFile = () => {}',
  };
  const result=await esbuild.build({entryPoints:[path.resolve('scripts/aplicar-rotina-fiscal.ts')],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'oracle-simulado',setup(build){build.onResolve({filter:/^(oracledb|\.\.\/server\/oracle\.js)$/},args=>({path:args.path,namespace:'teste'}));build.onLoad({filter:/.*/,namespace:'teste'},args=>({contents:mocks[args.path],loader:'js'}));}}]});
  const argv=process.argv, exit=process.exit, exitCode=process.exitCode, log=console.log, error=console.error, table=console.table;
  const oldUser=process.env.ORACLE_WRITE_USER, oldPassword=process.env.ORACLE_WRITE_PASSWORD;
  process.argv=['node','teste','12345','--aplicar'];process.exitCode=0;process.env.ORACLE_WRITE_USER='teste';process.env.ORACLE_WRITE_PASSWORD='teste';
  console.log=()=>{};console.error=()=>{};console.table=()=>{};
  const sentinel=new Error('fim simulado');process.exit=()=>{throw sentinel};
  try {await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text+`\n// ${Math.random()}`).toString('base64')}`)} catch(e){if(e!==sentinel)throw e} finally {
    process.argv=argv;process.exit=exit;process.exitCode=exitCode;console.log=log;console.error=error;console.table=table;
    if(oldUser===undefined)delete process.env.ORACLE_WRITE_USER;else process.env.ORACLE_WRITE_USER=oldUser;
    if(oldPassword===undefined)delete process.env.ORACLE_WRITE_PASSWORD;else process.env.ORACLE_WRITE_PASSWORD=oldPassword;
    delete globalThis.__rotinaTest;
  }
  return estado;
}

test('grava apenas a rotina conferida e confirma a transação',async()=>{
  const estado=await simular();assert.equal(estado.commit,true);assert.equal(estado.rollback,false);assert.equal(estado.criadas.length,1);assert.equal(estado.criadas[0].COD_FORNECEDOR,99);
});

test('reverte o lote ao detectar replicação para outra filial',async()=>{
  const estado=await simular({replicar:true});assert.equal(estado.commit,false);assert.equal(estado.rollback,true);assert.equal(estado.criadas.length,0);
});
