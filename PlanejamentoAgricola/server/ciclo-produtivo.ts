import type { Express, Request, Response } from "express";
import { db } from "./db.js";
import { readBearerToken, verifySessionToken } from "./auth.js";
import { withOracle } from "./oracle.js";
import { ciclosCana } from "./indicadores/ciclo-cana.js";
import { carregarDescricoesFazendas } from "./indicadores/analise-biometrica.js";
import { resolveOracleCodSafra } from "./colheita/oracle-safra.js";
import { safraStartYear } from "./safras.js";
import { filtrarEntradasColhedeira, ultimosCortesEntrada, type TagColheita } from "./colheita/cortes-entrada-maquina.js";
import { avaliarAtividade, correspondeAtividade, diasCiclo, modelosCiclo, modeloConfigurado, modeloDaOperacao, type AtividadeCiclo, type RegistroCiclo, type ConfirmacaoCiclo, type RelatorioCiclo, type OperacaoCiclo } from "../src/lib/cicloProdutivo.js";

db.exec(
`CREATE TABLE IF NOT EXISTS ciclo_produtivo_atividades (
 id INTEGER PRIMARY KEY AUTOINCREMENT, codigo INTEGER NOT NULL, descricao TEXT NOT NULL,
 dac_inicio INTEGER NOT NULL, dac_limite INTEGER NOT NULL, ordem INTEGER NOT NULL,
 ativo INTEGER NOT NULL, fonte TEXT NOT NULL CHECK(fonte IN ('apontamento','biometria'))
);
CREATE TABLE IF NOT EXISTS ciclo_produtivo_cortes (
 safra TEXT NOT NULL, fazenda INTEGER NOT NULL, talhao INTEGER NOT NULL, corte TEXT NOT NULL,
 usuario TEXT NOT NULL, atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(safra,fazenda,talhao,corte)
);
CREATE TABLE IF NOT EXISTS ciclo_produtivo_cortes_auditoria (
 id INTEGER PRIMARY KEY AUTOINCREMENT, safra TEXT NOT NULL, fazenda INTEGER NOT NULL,
 talhao INTEGER NOT NULL, anterior TEXT, corte TEXT NOT NULL, usuario TEXT NOT NULL,
 registrado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS ciclo_produtivo_confirmacoes (
 safra TEXT NOT NULL, fazenda INTEGER NOT NULL, talhao INTEGER NOT NULL, corte TEXT NOT NULL,
 atividade INTEGER NOT NULL REFERENCES ciclo_produtivo_atividades(id),
 inicio TEXT NOT NULL, fim TEXT, area REAL NOT NULL, observacao TEXT NOT NULL DEFAULT '',
 usuario TEXT NOT NULL, atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(safra,fazenda,talhao,corte,atividade)
);`);
if(!(db.prepare("PRAGMA table_info(ciclo_produtivo_atividades)").all() as Array<{name:string}>).some(c=>c.name==="operacoes_json"))
 db.exec("ALTER TABLE ciclo_produtivo_atividades ADD COLUMN operacoes_json TEXT NOT NULL DEFAULT '[]'");
type AtRow = {id:number;codigo:number;descricao:string;dac_inicio:number;dac_limite:number;ordem:number;ativo:number;fonte:AtividadeCiclo["fonte"];operacoes_json:string};
function atividades():AtividadeCiclo[] {
 return (db.prepare("SELECT * FROM ciclo_produtivo_atividades ORDER BY ordem,id").all() as AtRow[])
 .map(a=>({id:a.id,codigo:a.codigo,descricao:a.descricao,dacInicio:a.dac_inicio,dacLimite:a.dac_limite,ordem:a.ordem,ativo:!!a.ativo,fonte:a.fonte,operacoes:JSON.parse(a.operacoes_json) as OperacaoCiclo[]}));
}
function access(req:Request, res:Response, edit=false) {
 const user=verifySessionToken(readBearerToken(req.headers.authorization));
 if(!user) {res.status(401).json({error:"Sessão expirada."});return null;}
 const p=user.permissions;
 const group=db.prepare("SELECT id FROM external_site_groups WHERE native_key = 'indicadores' LIMIT 1").get() as {id:number}|undefined;
 const base="nativeTab:indicadores:ciclo-produtivo";
 if(p.length && !p.includes("admin")) {
   const groupKey=group?`siteGroup:${group.id}`:"";
   const inner=p.filter(k=>k.startsWith("nativeTab:indicadores:") && !k.endsWith(":edit") || k.startsWith("siteItem:") && !k.endsWith(":edit"));
   if(!group || !p.includes(groupKey) || (inner.length>0 && !p.includes(base)) ||
      (edit && !p.includes(base+":edit") && !p.includes(groupKey+":edit"))) {
     res.status(403).json({error:"Sem permissão para esta ação."});return null;
   }
 }
 return user;
}
function dateValid(v:unknown):v is string {
 return typeof v==="string" && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
 !Number.isNaN(Date.parse(v+"T00:00:00Z")) && new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
}
function safraValid(v:unknown):v is string {return typeof v==="string" && /^\d{2,4}\/\d{2,4}$/.test(v);}
function positiveInt(v:unknown) {return Number.isSafeInteger(Number(v)) && Number(v)>0;}
function todayIso() {
 const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 return ["year","month","day"].map(k=>p.find(x=>x.type===k)?.value).join("-");
}
function fail(res:Response,e:unknown) {
 const status=(e as {status?:number}|null)?.status;
 res.status(status===400?400:500).json({error:e instanceof Error?e.message:"Falha ao consultar o ciclo produtivo."});
}
function activityInput(b:any) {
 if(!b || !positiveInt(b.codigo) || typeof b.descricao!=="string" || !b.descricao.trim() || b.descricao.length>160 ||
 !Number.isSafeInteger(b.dacInicio) || b.dacInicio<0 || !Number.isSafeInteger(b.dacLimite) ||
 b.dacLimite<b.dacInicio || b.dacLimite>3650 || !Number.isSafeInteger(b.ordem) || b.ordem<0 ||
 typeof b.ativo!=="boolean" || !["apontamento","biometria"].includes(b.fonte)) return null;
 if(b.operacoes!=null && (!Array.isArray(b.operacoes) || b.operacoes.length>100 ||
    b.operacoes.some((o:any)=>!o || !positiveInt(o.codigo) || typeof o.descricao!=="string" || !o.descricao.trim() || o.descricao.length>250))) return null;
 if(b.ativo && b.fonte==="apontamento" && !b.operacoes?.length) return null;
 return b;
}
async function relatorio(safra:string,ate?:string):Promise<RelatorioCiclo> {
 const acts=atividades().filter(a=>a.ativo);
 const year=safraStartYear(safra), referencia=[todayIso(),`${year+1}-08-31`,...(ate?[ate]:[])].sort()[0];
 const raw=await ciclosCana(safra) as Array<Record<string,unknown>>;
 const cortes=db.prepare("SELECT fazenda,talhao,corte FROM ciclo_produtivo_cortes WHERE safra=?").all(safra) as Array<{fazenda:number;talhao:number;corte:string}>;
 const cutMap=new Map<string,string>();
 for(const c of cortes.filter(c=>c.corte<=referencia)) {
   const key=`${c.fazenda}:${c.talhao}`; if(c.corte>(cutMap.get(key)??"")) cutMap.set(key,c.corte);
 }
 const localNames=await carregarDescricoesFazendas(false);
 const names=new Map([...localNames].map(([code,name])=>[Number(code),name]));
 if(raw.some(r=>!names.has(Number(r.FAZENDA)))) {
   const farms=await withOracle(async conn=>(await conn.execute(
     "SELECT cod_fazenda,descricao FROM agricola.fazenda WHERE cod_fazenda IS NOT NULL",{},{maxRows:20000}
   )).rows??[]);
   for(const f of farms as Array<Record<string,unknown>>) if(f.DESCRICAO) names.set(Number(f.COD_FAZENDA),String(f.DESCRICAO));
 }
 const entradas=db.prepare("SELECT data_iso,dados_json FROM entrada_cana_maquina_local WHERE data_iso IS NOT NULL AND data_iso<=?").all(referencia) as Array<{data_iso:string;dados_json:string}>;
 const registrosEntrada=entradas.flatMap(r=>{try {const item=JSON.parse(r.dados_json);return [{fazenda:item.fazenda,talhao:item.talhao,data:r.data_iso,maquina:item.maquina}];} catch {return [];}});
 const tagsColheita:TagColheita[]=registrosEntrada.length ? await withOracle(async conn=>{
   const result=await conn.execute(`SELECT t.tag,t.cod_equipamento,
      TO_CHAR(TRUNC(t.data_inicial),'YYYY-MM-DD') inicio,TO_CHAR(TRUNC(t.data_final),'YYYY-MM-DD') fim,
      h.cod_tipoequipamento tipo,TO_CHAR(TRUNC(h.data_inicio),'YYYY-MM-DD') tipo_inicio,
      TO_CHAR(TRUNC(h.data_fim),'YYYY-MM-DD') tipo_fim
     FROM automotivo.equipamento_tag t
     LEFT JOIN automotivo.historico_tipoequipamento h
       ON h.cod_equipamento=t.cod_equipamento AND h.cod_grupoempresa=t.cod_grupoempresa
     WHERE t.cod_grupoempresa=:grupo AND t.tag IS NOT NULL
       AND (t.data_inicial IS NULL OR TRUNC(t.data_inicial)<=TO_DATE(:referencia,'YYYY-MM-DD'))`,
     {grupo:Number(process.env.COD_GRUPOEMPRESA || 1),referencia},{maxRows:0});
   return (result.rows??[]).map((r:any)=>({tag:String(r.TAG??""),equipamento:Number(r.COD_EQUIPAMENTO),
     inicio:r.INICIO==null?null:String(r.INICIO),fim:r.FIM==null?null:String(r.FIM),
     tipo:r.TIPO==null?null:Number(r.TIPO),tipoInicio:r.TIPO_INICIO==null?null:String(r.TIPO_INICIO),tipoFim:r.TIPO_FIM==null?null:String(r.TIPO_FIM)}));
 }) : [];
 const vinculos=db.prepare("SELECT descricao_usina,cod_sistema FROM fazenda_usina_local WHERE cod_sistema IS NOT NULL").all() as Array<{descricao_usina:string;cod_sistema:number}>;
 const cortesEntrada=ultimosCortesEntrada(filtrarEntradasColhedeira(registrosEntrada,tagsColheita),[...names].map(([codigo,nome])=>({codigo,nome})),vinculos.map(v=>({descricaoUsina:v.descricao_usina,codSistema:v.cod_sistema})),referencia);
 const plots=raw.map(r=>{
   const fazenda=Number(r.FAZENDA),talhao=Number(r.TALHAO),area=Number(r.AREA), key=`${fazenda}:${talhao}`;
   const manual=cutMap.get(key), automatico=cortesEntrada.get(key), corte=manual??automatico??null;
   if (corte) cutMap.set(key,corte);
   return {fazenda,nome:names.get(fazenda)??String(fazenda),talhao,area:area>0?area:null,corte,
    corteOrigem:manual?"manual" as const:automatico?"entrada-maquina" as const:null,
    cortes:cortes.filter(c=>c.fazenda===fazenda && c.talhao===talhao).map(c=>c.corte).sort().reverse(),
    dac:corte && corte<=referencia?diasCiclo(corte,referencia):null};
 }).filter(p=>positiveInt(p.fazenda)&&positiveInt(p.talhao));
 const minCut=plots.map(p=>p.corte).filter((c):c is string=>Boolean(c)).sort()[0];
 const inicioSafra=`${year}-09-01`;
 const inicioConsulta=minCut && minCut>inicioSafra?minCut:inicioSafra;
 const records:RegistroCiclo[]=[];
 const sugeridas=new Map<string,Record<string,string>>();
 if(minCut && inicioConsulta<=referencia && modelosCiclo.some(m=>!modeloConfigurado(m.id,acts))) {
   const rows=await withOracle(async conn=>{
     const cod=await resolveOracleCodSafra(conn,safra);
     if(cod==null) throw new Error("Safra não identificada no Oracle.");
     return (await conn.execute(`SELECT v.cod_fazenda,v.cod_talhao,v.desc_operacao,
       TO_CHAR(MAX(v.data),'YYYY-MM-DD') ultima
       FROM agricola.vw_apontamento v
       WHERE v.data>=TO_DATE(:inicio,'YYYY-MM-DD') AND v.data<TO_DATE(:fim,'YYYY-MM-DD')+1
         AND REGEXP_LIKE(TRANSLATE(UPPER(v.desc_operacao),'ÁÀÂÃÉÊÍÓÔÕÚÇ','AAAAEEIOOOUC'),'SOQUEIRA|ADUB|FERTILIZA|HERBICIDA')
         AND EXISTS (SELECT 1 FROM agricola.talhao t WHERE t.cod_safra=:safra
           AND t.cod_fazenda=v.cod_fazenda AND t.cod_talhao=v.cod_talhao)
       GROUP BY v.cod_fazenda,v.cod_talhao,v.desc_operacao`,
       {inicio:inicioConsulta,fim:referencia,safra:cod},{maxRows:200001})).rows??[];
   });
   if(rows.length>200000) throw new Error("Consulta de atividades excedeu o limite de registros.");
   for(const r of rows as Array<Record<string,unknown>>) {
     const id=modeloDaOperacao(String(r.DESC_OPERACAO??"")), dia=String(r.ULTIMA??"");
     const key=`${r.COD_FAZENDA}:${r.COD_TALHAO}`, corte=cutMap.get(key);
     if(!id || !corte || dia<corte || dia>referencia) continue;
     const dates=sugeridas.get(key)??{};
     if(!dates[id] || dates[id]<dia) dates[id]=dia;
     sugeridas.set(key,dates);
   }
 }
 const codes=[...new Set(acts.filter(a=>a.fonte==="apontamento").flatMap(a=>(a.operacoes??[]).map(o=>o.codigo)))];
 if(minCut && inicioConsulta<=referencia && codes.length) {
   if(codes.length>900) throw new Error("Há atividades demais para uma consulta.");
   const rows=await withOracle(async conn=>{
     const safraOracle=await resolveOracleCodSafra(conn,safra);
     if(safraOracle==null) throw new Error("Safra não identificada no Oracle.");
     const binds:Record<string,number|string>={inicio:inicioConsulta,fim:referencia,safra:safraOracle};
     const slots=codes.map((c,i)=>{binds["op"+i]=c;return ":op"+i;});
     const result=await conn.execute(
       `SELECT cod_fazenda, cod_talhao, cod_operacao, desc_operacao, TO_CHAR(TRUNC(data),'YYYY-MM-DD') dia,
         NVL(TO_CHAR(chavearea),'') chave,
         CASE WHEN tipoinsumo='M' THEN desc_insumo END produto,
         CASE WHEN tipoinsumo='M' THEN cod_unidade END unidade,
         MAX(area) area, MAX(CASE WHEN tipoinsumo='M' THEN COALESCE(NULLIF(areamaterial,0),area) END) area_produto,
         MAX(CASE WHEN tipoinsumo='M' THEN utilizacao END) quantidade
       FROM agricola.vw_apontamento v
       WHERE EXISTS (SELECT 1 FROM agricola.talhao t WHERE t.cod_safra=:safra
          AND t.cod_fazenda=v.cod_fazenda AND t.cod_talhao=v.cod_talhao)
         AND data>=TO_DATE(:inicio,'YYYY-MM-DD')
         AND data<TO_DATE(:fim,'YYYY-MM-DD')+1 AND cod_operacao IN (${slots.join(",")})
       GROUP BY cod_fazenda,cod_talhao,cod_operacao,desc_operacao,TRUNC(data),chavearea,
         CASE WHEN tipoinsumo='M' THEN desc_insumo END, CASE WHEN tipoinsumo='M' THEN cod_unidade END
       `,binds,{maxRows:200001});
     if((result.rows?.length??0)>200000) throw new Error("Consulta excedeu o limite de registros.");
     return (result.rows??[]) as Array<Record<string,unknown>>;
   });
   for(const r of rows) records.push({fazenda:Number(r.COD_FAZENDA),talhao:Number(r.COD_TALHAO),codigo:Number(r.COD_OPERACAO),
    dia:String(r.DIA),chave:String(r.CHAVE??""),area:r.AREA==null?null:Number(r.AREA),
    produto:r.PRODUTO==null?null:String(r.PRODUTO),unidade:r.UNIDADE==null?null:String(r.UNIDADE),
    quantidade:r.QUANTIDADE==null?null:Number(r.QUANTIDADE),
    areaProduto:r.AREA_PRODUTO==null?null:Number(r.AREA_PRODUTO),descricaoOperacao:String(r.DESC_OPERACAO??""),fonte:"apontamento"});
 }
 if(minCut && inicioConsulta<=referencia && acts.some(a=>a.fonte==="biometria")) {
   const rows=db.prepare("SELECT DISTINCT farm_code,field_code,collected_at,item_code FROM analise_biometrica_lancamentos WHERE collected_at BETWEEN ? AND ?").all(inicioConsulta,referencia) as Array<{farm_code:string;field_code:string;collected_at:string;item_code:number}>;
   const bioCodes=new Set(acts.filter(a=>a.fonte==="biometria").map(a=>a.codigo));
   for(const r of rows.filter(r=>bioCodes.has(r.item_code))) records.push({
    fazenda:Number(r.farm_code),talhao:Number(r.field_code),codigo:r.item_code,dia:r.collected_at,chave:r.collected_at,
    area:null,produto:null,unidade:null,quantidade:null,fonte:"biometria"});
 }
 const byPlot=new Map<string,RegistroCiclo[]>();
 for(const r of records) {const k=`${r.fazenda}:${r.talhao}`; const v=byPlot.get(k)??[];v.push(r);byPlot.set(k,v);}
 const confirms=db.prepare("SELECT * FROM ciclo_produtivo_confirmacoes WHERE safra=?").all(safra) as Array<{fazenda:number;talhao:number;corte:string;atividade:number;inicio:string;fim:string|null;area:number;observacao:string}>;
 const cm=new Map(confirms.map(c=>[`${c.fazenda}:${c.talhao}:${c.corte}:${c.atividade}`,c]));
 const talhoes=plots.map(p=>{
   // Uma mesma operação pode aparecer em mais de uma janela. Associe cada dia
   // à janela mais próxima, com desempate pela ordem cadastrada.
   const assigned=new Map<number,RegistroCiclo[]>();
   for(const r of byPlot.get(`${p.fazenda}:${p.talhao}`)??[]) {
     if(!p.corte || r.dia<p.corte || r.dia>referencia) continue;
     const dac=diasCiclo(p.corte,r.dia);
     const candidates=acts.filter(a=>correspondeAtividade(a,r));
     const distance=(a:AtividadeCiclo)=>Math.max(a.dacInicio-dac,0,dac-a.dacLimite);
     candidates.sort((a,b)=>distance(a)-distance(b)||a.ordem-b.ordem||a.id-b.id);
     if(!candidates.length) continue;
     const id=candidates[0].id;const v=assigned.get(id)??[];v.push(r);assigned.set(id,v);
   }
   const celulas=acts.map(a=>{
     const rs=assigned.get(a.id)??[];
     const c=cm.get(`${p.fazenda}:${p.talhao}:${p.corte}:${a.id}`);
     const confirmacao:ConfirmacaoCiclo|null=c?{inicio:c.inicio,fim:c.fim,area:c.area,observacao:c.observacao}:null;
     const produtos=new Map<string,{nome:string;unidade:string|null;area:number|null;quantidade:number|null}>();
     const seen=new Set<string>();
     for(const r of rs) {
       if(!r.produto) continue;
       const event=`${r.dia}|${r.chave}|${r.produto}|${r.unidade}`;
       if(seen.has(event)) continue;seen.add(event);
       const k=`${r.produto}|${r.unidade}`, prev=produtos.get(k);
       if(!prev) produtos.set(k,{nome:r.produto,unidade:r.unidade,area:r.areaProduto??null,quantidade:r.quantidade});
       else {prev.area=prev.area==null||r.areaProduto==null?null:prev.area+r.areaProduto;
         prev.quantidade=prev.quantidade==null||r.quantidade==null?null:prev.quantidade+r.quantidade;}
     }
     return {atividadeId:a.id,ultimaAplicacao:rs.reduce<string|null>((last,r)=>!last||r.dia>last?r.dia:last,null),
       avaliacao:avaliarAtividade(p.corte,p.area,referencia,a,rs,confirmacao??undefined),
       confirmacao,produtos:[...produtos.values()].map(x=>({nome:x.nome,unidade:x.unidade,area:x.area,
         dose:x.area!=null && x.area>0 && x.quantidade!=null?x.quantidade/x.area:null}))};
   });
   return {...p,celulas,ultimasModelos:sugeridas.get(`${p.fazenda}:${p.talhao}`)??{}};
 });
 return {safra,referencia,atividades:acts,talhoes};
}


export function registerCicloProdutivoRoutes(app:Express) {
 app.get("/api/ciclo-produtivo/atividades",(req,res)=>{if(access(req,res)) res.json(atividades());});
 app.get("/api/ciclo-produtivo/operacoes",async(req,res)=>{
   if(!access(req,res)) return;
   const safra=req.query.safra;
   if(!safraValid(safra)) return res.status(400).json({error:"Selecione uma safra válida."});
   const year=safraStartYear(safra);
   const inicio=`${year}-09-01`, fim=[`${year+1}-08-31`,todayIso()].sort()[0];
   const q=String(req.query.q??"").trim().slice(0,100);
   try {
     const normalized=q.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
     const rows=await withOracle(async conn=>(await conn.execute(
       `SELECT cod_operacao,desc_operacao,TO_CHAR(MAX(data),'YYYY-MM-DD') ultima
        FROM agricola.vw_apontamento
        WHERE data>=TO_DATE(:inicio,'YYYY-MM-DD') AND data<TO_DATE(:fim,'YYYY-MM-DD')+1 AND desc_operacao IS NOT NULL
          AND (:q IS NULL OR INSTR(TRANSLATE(UPPER(desc_operacao),'ÁÀÂÃÉÊÍÓÔÕÚÇ','AAAAEEIOOOUC'),:q)>0)
        GROUP BY cod_operacao,desc_operacao ORDER BY MAX(data) DESC
       FETCH FIRST 150 ROWS ONLY`,{q:normalized||null,inicio,fim},{maxRows:150})).rows??[]);
     res.json((rows as Array<Record<string,unknown>>).map(r=>({codigo:Number(r.COD_OPERACAO),descricao:String(r.DESC_OPERACAO),ultima:r.ULTIMA})));
   } catch(e){fail(res,e);}
 });
 app.post("/api/ciclo-produtivo/atividades",(req,res)=>{
   if(!access(req,res,true)) return;
   const a=activityInput(req.body); if(!a) return res.status(400).json({error:"Confira o código, descrição e janela DAC."});
   const result=db.prepare("INSERT INTO ciclo_produtivo_atividades(codigo,descricao,dac_inicio,dac_limite,ordem,ativo,fonte,operacoes_json) VALUES(?,?,?,?,?,?,?,?)")
    .run(a.codigo,a.descricao.trim(),a.dacInicio,a.dacLimite,a.ordem,Number(a.ativo),a.fonte,JSON.stringify(a.operacoes??[]));
   res.json({id:Number(result.lastInsertRowid)});
 });
 app.put("/api/ciclo-produtivo/atividades/:id",(req,res)=>{
   if(!access(req,res,true)) return;
   const a=activityInput(req.body); if(!a || !positiveInt(req.params.id)) return res.status(400).json({error:"Atividade inválida."});
   const result=db.prepare("UPDATE ciclo_produtivo_atividades SET codigo=?,descricao=?,dac_inicio=?,dac_limite=?,ordem=?,ativo=?,fonte=?,operacoes_json=? WHERE id=?")
    .run(a.codigo,a.descricao.trim(),a.dacInicio,a.dacLimite,a.ordem,Number(a.ativo),a.fonte,JSON.stringify(a.operacoes??[]),Number(req.params.id));
   if(!result.changes) return res.status(404).json({error:"Atividade não encontrada."});
   res.json({ok:true});
 });
 app.get("/api/ciclo-produtivo/relatorio",async(req,res)=>{
   if(!access(req,res)) return;
   const safra=req.query.safra, ref=req.query.ate;
   if(!safraValid(safra) || (ref!=null && !dateValid(ref))) return res.status(400).json({error:"Safra ou data de referência inválida."});
   try {res.json(await relatorio(safra,typeof ref==="string"?ref:undefined));} catch(e){fail(res,e);}
 });
 app.put("/api/ciclo-produtivo/corte",async(req,res)=>{
   const user=access(req,res,true); if(!user) return;
   const {safra,fazenda,talhao,corte,anterior}=req.body??{};
   if(!safraValid(safra)||!positiveInt(fazenda)||!positiveInt(talhao)||!dateValid(corte)||corte>todayIso()||
      (anterior!=null && !dateValid(anterior))) return res.status(400).json({error:"Informe safra, talhão e data de corte válidos."});
   try {
     const plots=await ciclosCana(safra) as Array<Record<string,unknown>>;
     if(!plots.some(p=>Number(p.FAZENDA)===Number(fazenda)&&Number(p.TALHAO)===Number(talhao)))
       return res.status(404).json({error:"Talhão não encontrado nesta safra."});
     db.transaction(()=>{
       if(anterior && anterior!==corte) {
         const target=db.prepare("SELECT 1 FROM ciclo_produtivo_cortes WHERE safra=? AND fazenda=? AND talhao=? AND corte=?").get(safra,fazenda,talhao,corte);
         const invalid=db.prepare("SELECT 1 FROM ciclo_produtivo_confirmacoes WHERE safra=? AND fazenda=? AND talhao=? AND corte=? AND inicio<?")
           .get(safra,fazenda,talhao,anterior,corte);
         if(target || invalid) throw Object.assign(new Error("A correção conflita com outro corte ou com confirmações existentes."),{status:400});
         db.prepare("UPDATE ciclo_produtivo_confirmacoes SET corte=? WHERE safra=? AND fazenda=? AND talhao=? AND corte=?")
           .run(corte,safra,fazenda,talhao,anterior);
         db.prepare("DELETE FROM ciclo_produtivo_cortes WHERE safra=? AND fazenda=? AND talhao=? AND corte=?")
           .run(safra,fazenda,talhao,anterior);
       }
       db.prepare("INSERT INTO ciclo_produtivo_cortes(safra,fazenda,talhao,corte,usuario) VALUES(?,?,?,?,?) ON CONFLICT(safra,fazenda,talhao,corte) DO UPDATE SET usuario=excluded.usuario,atualizado_em=CURRENT_TIMESTAMP")
        .run(safra,fazenda,talhao,corte,user.nome);
       db.prepare("INSERT INTO ciclo_produtivo_cortes_auditoria(safra,fazenda,talhao,anterior,corte,usuario) VALUES(?,?,?,?,?,?)")
        .run(safra,fazenda,talhao,anterior??null,corte,user.nome);
     })();
     res.json({ok:true});
   } catch(e){fail(res,e);}
 });
 app.put("/api/ciclo-produtivo/confirmacao",async(req,res)=>{
   const user=access(req,res,true); if(!user) return;
   const {safra,fazenda,talhao,corte,atividade,inicio,fim,area,observacao,remover}=req.body??{};
   if(!safraValid(safra)||!positiveInt(fazenda)||!positiveInt(talhao)||!positiveInt(atividade)||!dateValid(corte))
     return res.status(400).json({error:"Identificação inválida."});
   const exists=db.prepare("SELECT 1 FROM ciclo_produtivo_cortes WHERE safra=? AND fazenda=? AND talhao=? AND corte=?").get(safra,fazenda,talhao,corte);
   if(!exists) {
     try {
       const atual=await relatorio(safra);
       const plot=atual.talhoes.find(p=>p.fazenda===Number(fazenda)&&p.talhao===Number(talhao));
       if (!plot || plot.corteOrigem!=="entrada-maquina" || plot.corte!==corte) return res.status(400).json({error:"A data de corte não está cadastrada ou mudou na entrada de cana. Atualize o relatório."});
     } catch(e) { fail(res,e); return; }
   }
   if(remover===true) {
     db.prepare("DELETE FROM ciclo_produtivo_confirmacoes WHERE safra=? AND fazenda=? AND talhao=? AND corte=? AND atividade=?").run(safra,fazenda,talhao,corte,atividade);
     return res.json({ok:true});
   }
   if(!dateValid(inicio)||inicio<corte||inicio>todayIso()||(fim!=null&&(!dateValid(fim)||fim<inicio||fim>todayIso()))||
     typeof area!=="number"||!Number.isFinite(area)||area<0||!atividades().some(a=>a.id===Number(atividade)))
     return res.status(400).json({error:"Confira datas, área e atividade."});
   try {
     const plots=await ciclosCana(safra) as Array<Record<string,unknown>>;
     const plot=plots.find(p=>Number(p.FAZENDA)===Number(fazenda)&&Number(p.TALHAO)===Number(talhao));
     if(!plot || !(Number(plot.AREA)>0) || area>Number(plot.AREA)+0.01)
       return res.status(400).json({error:"A área confirmada deve estar dentro da área cadastrada do talhão."});
     db.prepare(`INSERT INTO ciclo_produtivo_confirmacoes(safra,fazenda,talhao,corte,atividade,inicio,fim,area,observacao,usuario)
       VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(safra,fazenda,talhao,corte,atividade) DO UPDATE SET
       inicio=excluded.inicio,fim=excluded.fim,area=excluded.area,observacao=excluded.observacao,usuario=excluded.usuario,atualizado_em=CURRENT_TIMESTAMP`)
      .run(safra,fazenda,talhao,corte,atividade,inicio,fim??null,area,String(observacao??"").slice(0,1000),user.nome);
     res.json({ok:true});
   } catch(e){fail(res,e);}
 });
}

