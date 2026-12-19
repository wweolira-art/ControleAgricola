import fs from "node:fs";
import {db} from "../db.js";
import {geojsonPath} from "./mapa-fazendas.js";

db.exec(`CREATE TABLE IF NOT EXISTS biometria_meteo (
  fazenda INTEGER NOT NULL, latitude REAL NOT NULL, longitude REAL NOT NULL,
  dia TEXT NOT NULL, fonte TEXT NOT NULL, consultado_em TEXT NOT NULL,
  eto REAL, chuva REAL, PRIMARY KEY(fazenda,latitude,longitude,dia,fonte)
)`);

export function coordenadasFazendas() {
  const arquivo = JSON.parse(fs.readFileSync(geojsonPath(),"utf8"));
  const pontos = new Map<number,number[]>();
  for (const f of arquivo.features ?? []) {
    const cod = Number(f.properties?.Cod_fazend);
    if (!cod || pontos.has(cod)) continue;
    const g = f.geometry;
    const anel = g?.type === "Polygon" ? g.coordinates?.[0] :
      g?.type === "MultiPolygon" ? g.coordinates?.[0]?.[0] : null;
    if (!anel?.length) continue;
    const valido = anel.filter((p:number[]) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (!valido.length) continue;
    const lon = valido.reduce((s:number,p:number[])=>s+p[0],0)/valido.length;
    const lat = valido.reduce((s:number,p:number[])=>s+p[1],0)/valido.length;
    if (Math.abs(lat)<=90 && Math.abs(lon)<=180) pontos.set(cod,[lat,lon]);
  }
  return pontos;
}

type Linha = {fazenda:number; latitude:number; longitude:number; dia:string; fonte:string;
  consultado_em:string; eto:number|null; chuva:number|null};
const pendentes = new Map<string,Promise<void>>();
let ativos=0, bloqueadoAte=0;
const fila:Array<()=>void>=[];
async function consultar(url:URL) {
  if (ativos>=4) await new Promise<void>(resolve=>fila.push(resolve));
  else ativos++;
  try {
    if (Date.now()<bloqueadoAte) throw new Error("Limite temporário da Open-Meteo.");
    const resposta=await fetch(url,{signal:AbortSignal.timeout(25000)});
    if (resposta.status===429) {
      const segundos=Number(resposta.headers.get("retry-after"));
      bloqueadoAte=Date.now()+(segundos>0?Math.min(segundos,3600):60)*1000;
    }
    return resposta;
  } finally {
    const proximo=fila.shift();
    if (proximo) proximo();
    else ativos--;
  }
}
const salvar = db.prepare(`INSERT INTO biometria_meteo VALUES (@fazenda,@latitude,@longitude,@dia,@fonte,@consultado_em,@eto,@chuva)
  ON CONFLICT(fazenda,latitude,longitude,dia,fonte) DO UPDATE SET
  consultado_em=excluded.consultado_em,eto=excluded.eto,chuva=excluded.chuva`);
const ler = db.prepare(`SELECT * FROM biometria_meteo WHERE fazenda=? AND latitude=? AND longitude=?
  AND dia BETWEEN ? AND ? AND fonte=? ORDER BY dia`);

async function baixar(fazenda:number, lat:number, lon:number, inicio:string, fim:string, fonte:"archive"|"forecast") {
  const url = new URL(fonte === "archive" ? "https://archive-api.open-meteo.com/v1/archive" : "https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({latitude:String(lat),longitude:String(lon),start_date:inicio,end_date:fim,
    daily:"et0_fao_evapotranspiration,precipitation_sum",timezone:"America/Maceio"}).toString();
  const resposta = await consultar(url);
  if (!resposta.ok) throw new Error("Open-Meteo HTTP " + resposta.status);
  const body = await resposta.json() as {daily_units?:Record<string,string>; daily?:{
    time:string[]; et0_fao_evapotranspiration:(number|null)[]; precipitation_sum:(number|null)[]}};
  const d=body.daily;
  if (!d || body.daily_units?.et0_fao_evapotranspiration !== "mm" || body.daily_units?.precipitation_sum !== "mm")
    throw new Error("Resposta meteorológica inválida.");
  const valido = (v:number|null) => v != null && Number.isFinite(v) && v >= 0 ? v : null;
  const consultado_em = new Date().toISOString();
  db.transaction(()=>{
    d.time.forEach((dia,i)=>{
      if (dia < inicio || dia > fim) return;
      salvar.run({fazenda,latitude:lat,longitude:lon,dia,fonte,consultado_em,
        eto:valido(d.et0_fao_evapotranspiration[i]),chuva:valido(d.precipitation_sum[i])});
    });
  })();
}

export async function meteorologiaFazendas(fazendas:number[],inicio:string,fim:string) {
  const pontos=coordenadasFazendas();
  const hoje=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Maceio"});
  const limite=new Date(Date.parse(hoje+"T00:00:00Z")+15*86400000).toISOString().slice(0,10);
  const ontem=new Date(Date.parse(hoje+"T00:00:00Z")-86400000).toISOString().slice(0,10);
  const rows:Linha[]=[]; const avisos:string[]=[];
  for (const fazenda of [...new Set(fazendas)]) {
    const p=pontos.get(fazenda);
    if (!p) {avisos.push("Sem coordenadas para fazenda "+fazenda);continue;}
    const [lat,lon]=p;
    for (const fonte of ["archive","forecast"] as const) {
      const de=fonte==="archive"?inicio:inicio>hoje?inicio:hoje;
      const ate=fonte==="archive"?(fim<ontem?fim:ontem):(fim<limite?fim:limite);
      if (de>ate) continue;
      let cache=ler.all(fazenda,lat,lon,de,ate,fonte) as Linha[];
      const dias=(Date.parse(ate)-Date.parse(de))/86400000+1;
      const fresco=cache.length===dias && cache.every(r=>r.eto!=null && r.chuva!=null &&
        (fonte==="archive" || Date.now()-Date.parse(r.consultado_em)<6*3600000));
      if (!fresco) {
        const chave=[fazenda,lat,lon,de,ate,fonte].join("|");
        let job=pendentes.get(chave);
        if (!job) {
          job=baixar(fazenda,lat,lon,de,ate,fonte).finally(()=>pendentes.delete(chave));
          pendentes.set(chave,job);
        }
        try {await job;} catch {avisos.push("Open-Meteo indisponível para fazenda "+fazenda);}
        cache=ler.all(fazenda,lat,lon,de,ate,fonte) as Linha[];
      }
      rows.push(...cache);
    }
  }
  return {rows,avisos};
}
