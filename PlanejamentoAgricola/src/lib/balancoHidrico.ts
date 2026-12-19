import type { MesAgua } from "./laminaBiometria";
import type { Chuva } from "./chuvaBiometria";
import type { ChuvaMensalCampo } from "./chuvaCampo";

export type ETo = {FAZENDA:number; DIA:string; ETO:number};
export const fases = ["Inicial", "Desenvolvimento", "Pleno desenvolvimento", "Maturação"];
export type ConfigKc = { coeficientes:Record<string,string>; faseMes:Record<string,string> };
type Valor = number | null;

function somar(valores:Valor[]) {
  if (!valores.length || valores.some(v => v == null)) return null;
  return valores.reduce<number>((s,v) => s + v!,0);
}

export function balancoHidrico(meses:MesAgua[], inicio:string, fim:string, fazendas:Set<number>,
  eto:ETo[], chuva:Chuva[], config:ConfigKc, chuvaCampos?:Map<string,ChuvaMensalCampo>) {
  const diasEto = new Map<string,Map<number,number>>();
  const diasChuva = new Map<string,Set<number>>();
  for (const r of eto) {
    if (!fazendas.has(r.FAZENDA) || !Number.isFinite(r.ETO) || r.ETO < 0) continue;
    const dia = diasEto.get(r.DIA) ?? new Map<number,number>();
    dia.set(r.FAZENDA,r.ETO);
    diasEto.set(r.DIA,dia);
  }
  for (const r of chuva) {
    if (!fazendas.has(r.FAZENDA) || !Number.isFinite(r.MM) || r.MM < 0) continue;
    const dia = diasChuva.get(r.DIA) ?? new Set<number>();
    dia.add(r.FAZENDA);
    diasChuva.set(r.DIA,dia);
  }
  const linhas = meses.map(m => {
    const mes = m.mes;
    const fase = config.faseMes[mes];
    const valor = Number(config.coeficientes[fase]?.trim().replace(",","."));
    const kc = fase && Number.isFinite(valor) && valor > 0 ? valor : null;
    const [ano, numero] = mes.split("-").map(Number);
    const ultimo = new Date(Date.UTC(ano,numero,0)).getUTCDate();
    const leituras:Valor[] = [];
    let chuvaCompleta = true;
    for (let d=1; d<=ultimo; d++) {
      const data = mes + "-" + String(d).padStart(2,"0");
      if (data < inicio || data > fim) continue;
      const dia = diasEto.get(data);
      leituras.push(dia && dia.size === fazendas.size
        ? [...dia.values()].reduce((s,v) => s+v,0) / dia.size : null);
      if (diasChuva.get(data)?.size !== fazendas.size) chuvaCompleta = false;
    }
    const campo = chuvaCampos?.get(mes);
    if (chuvaCampos) chuvaCompleta = campo?.completa ?? false;
    const chuvaMes = chuvaCampos ? campo?.mm ?? null : m.chuva;
    const referencia = somar(leituras);
    const etc = referencia != null && kc != null ? referencia * kc : null;
    const irrigacao = m.operacoes.length ? m.mm : null;
    const aporte = somar([chuvaMes,irrigacao]);
    const saldo = chuvaCompleta && aporte != null && etc != null ? aporte - etc : null;
    return {mes, fase, kc, chuva:chuvaMes, chuvaCompleta, irrigacao, aporte, eto:referencia, etc, saldo,
      pontos:campo?.pontos ?? [], campos:campo?.campos ?? []};
  });
  const total = (campo:"chuva"|"irrigacao"|"aporte"|"eto"|"etc"|"saldo") => somar(linhas.map(m => m[campo]));
  return {linhas, chuva:total("chuva"), irrigacao:total("irrigacao"), aporte:total("aporte"),
    eto:total("eto"), etc:total("etc"), saldo:total("saldo")};
}
