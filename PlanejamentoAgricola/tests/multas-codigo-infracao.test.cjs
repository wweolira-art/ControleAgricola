const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const esbuild = require('esbuild');
const Database = require('better-sqlite3');
const express = require('express');

test('lançamentos guardam código e resolvem a descrição, preservando registros antigos', async () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE multas (id INTEGER PRIMARY KEY, data TEXT NOT NULL, hora TEXT NOT NULL DEFAULT '', infracao TEXT NOT NULL, gravidade TEXT NOT NULL DEFAULT '', pontos REAL NOT NULL DEFAULT 0, valor REAL NOT NULL DEFAULT 0, matricula TEXT NOT NULL DEFAULT '', motorista TEXT NOT NULL DEFAULT '', veiculo TEXT NOT NULL DEFAULT '', vencimento TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Pendente');
    INSERT INTO multas(data,infracao) VALUES('2026-01-01','Descrição antiga');`);
  globalThis.__multasTestDb = db;
  const mocks = {
    './db.js': 'module.exports = {db: globalThis.__multasTestDb}',
    './auth.js': 'module.exports = {readBearerToken: () => "teste", verifySessionToken: () => ({id: 1, permissions: ["admin"]})}',
    './permissions.js': 'module.exports = {canAccessPermission: () => true, canEditPermission: () => true, siteGroupPermissionKey: () => ""}',
    './oracle.js': 'module.exports = {withOracle: () => {throw new Error("Oracle não esperado no teste")}}',
  };
  const result = await esbuild.build({
    entryPoints: [path.resolve('server/multas.ts')], bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false,
    plugins: [{name: 'dependencias-isoladas', setup(build) {
      build.onResolve({filter: /^\.\/(db|auth|permissions|oracle)\.js$/}, args => ({path: args.path, namespace: 'teste'}));
      build.onLoad({filter: /.*/, namespace: 'teste'}, args => ({contents: mocks[args.path], loader: 'js'}));
    }}],
  });
  const filename = path.resolve('server/multas-teste.cjs');
  const mod = new Module(filename, module);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(result.outputFiles[0].text, filename);
  const app = express(); app.use(express.json()); mod.exports.registerMultasRoutes(app);
  const server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  const base = `http://127.0.0.1:${server.address().port}/api/indicadores/controle-multas`;
  const request = async (url = '', method = 'GET', body) => {
    const response = await fetch(base + url, {method, headers: {'content-type':'application/json'}, ...(body ? {body: JSON.stringify(body)} : {})});
    const text = await response.text();
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error(`${method} ${url}: HTTP ${response.status}: ${text}`); }
    return {status: response.status, body: parsed};
  };
  try {
    const catalogo = await request('/infracoes', 'POST', {artigo:'745-5',nome:'Infração cadastrada',valor:130,gravidade:'Média',pontos:4,suspende:''});
    assert.equal(catalogo.status, 201);
    const dados = {data:'2026-12-05',hora:'',infracao:'texto ignorado',infracao_codigo:'745-5',gravidade:'Média',pontos:4,valor:130,matricula:'',motorista:'',veiculo:'',vencimento:'',status:'Pendente',oracle_numero:''};
    const gravada = await request('', 'POST', dados);
    assert.equal(gravada.status, 201);
    assert.equal(gravada.body.infracao, 'Infração cadastrada');
    assert.deepEqual(db.prepare('SELECT infracao,infracao_codigo FROM multas WHERE id=?').get(gravada.body.id), {infracao:'',infracao_codigo:'745-5'});
    const invalida = await request('', 'POST', {...dados,infracao_codigo:'inexistente'});
    assert.equal(invalida.status, 400);
    const duplicada = await request('/infracoes', 'POST', {artigo:'745-5',nome:'Outra',valor:0,gravidade:'',pontos:0,suspende:''});
    assert.equal(duplicada.status, 409);
    const atualizada = await request(`/infracoes/${catalogo.body.id}`, 'PUT', {artigo:'746-3',nome:'Descrição atualizada',valor:130,gravidade:'Média',pontos:4,suspende:''});
    assert.equal(atualizada.status, 200);
    const lista = await request();
    const vinculado = lista.body.find(item => item.id === gravada.body.id);
    assert.equal(vinculado.infracao_codigo, '746-3');
    assert.equal(vinculado.infracao, 'Descrição atualizada');
    assert.equal(lista.body.find(item => item.infracao === 'Descrição antiga').infracao_codigo, '');
    const legado = lista.body.find(item => item.infracao === 'Descrição antiga');
    const editadoLegado = await request(`/${legado.id}`, 'PUT', {...legado,valor:10});
    assert.equal(editadoLegado.status, 200);
    assert.equal(editadoLegado.body.infracao, 'Descrição antiga');
    const editada = await request(`/${gravada.body.id}`, 'PUT', {...dados,infracao_codigo:'746-3',valor:150});
    assert.equal(editada.status, 200);
    assert.equal(editada.body.infracao, 'Descrição atualizada');
    assert.equal(db.prepare('SELECT infracao FROM multas WHERE id=?').get(gravada.body.id).infracao, '');
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close(); delete globalThis.__multasTestDb;
  }
});
