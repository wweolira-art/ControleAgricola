export type OperacaoCiclo = {codigo:number;descricao:string};
export const modelosCiclo=[
 {id:"soqueira",descricao:"Tratamento de soqueira",busca:"SOQUEIRA"},
 {id:"adubacao1",descricao:"Primeira adubação",busca:"ADUB"},
 {id:"herbicida",descricao:"Aplicação de herbicida",busca:"HERBICIDA"},
 {id:"adubacao2",descricao:"Segunda adubação",busca:"ADUB"}
] as const;
export function modeloConfigurado(id:string,atividades:AtividadeCiclo[]) {
 const modelo=modelosCiclo.find(m=>m.id===id);
 return !!modelo && atividades.some(a=>a.ativo && normalizarCiclo(a.descricao)===normalizarCiclo(modelo.descricao));
}
export function normalizarCiclo(s:string) {
 return s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().trim();
}
export function modeloDaOperacao(descricao:string):string|null {
 const d=normalizarCiclo(descricao);
 if(/TRANSPORTE|CARREG|APOIO|AJUDANTE|PASTO|CAPIM|MILHO/.test(d)) return null;
 if(/TRATAMENTO.*SOQUEIRA/.test(d)) return "soqueira";
 if(/APLIC.*HERBICIDA/.test(d)) return "herbicida";
 if(/ADUB|FERTILIZA/.test(d)) {
   if(/(^|[^0-9])(1[ªº°]?|PRIMEIR[AO])\s*(?:ADUB|APLIC|FERT)/.test(d)) return "adubacao1";
   if(/(^|[^0-9])(2[ªº°]?|SEGUND[AO])\s*(?:ADUB|APLIC|FERT)/.test(d)) return "adubacao2";
 }
 return null;
}
export type AtividadeCiclo = {id:number;codigo:number;descricao:string;dacInicio:number;dacLimite:number;ordem:number;ativo:boolean;fonte:"apontamento"|"biometria";operacoes?:OperacaoCiclo[]};
export type RegistroCiclo = {fazenda:number;talhao:number;codigo:number;dia:string;chave:string;area:number|null;
  produto:string|null;unidade:string|null;quantidade:number|null;areaProduto?:number|null;descricaoOperacao?:string;fonte:"apontamento"|"biometria"};
export type ConfirmacaoCiclo = {inicio:string;fim:string|null;area:number;observacao:string};
export type StatusCiclo = "aguardando"|"pendente"|"execucao"|"prazo"|"fora"|"vencido"|"sem-corte";
export const statusCiclo:Record<StatusCiclo,string> = {
  aguardando:"Aguardando",pendente:"Pendente",execucao:"Em execução",prazo:"Concluído no prazo",
  fora:"Concluído fora do prazo",vencido:"Vencido","sem-corte":"Sem data de corte"
};
const ms=86400000;
export function correspondeAtividade(a:AtividadeCiclo,r:RegistroCiclo) {
 if(a.fonte!==r.fonte) return false;
 if(a.fonte==="apontamento")
   return Boolean(a.operacoes?.some(o=>o.codigo===r.codigo && o.descricao.trim().toUpperCase()===r.descricaoOperacao?.trim().toUpperCase()));
 return a.codigo===r.codigo;
}
export function diasCiclo(a:string,b:string) {
  return Math.round((Date.parse(b+"T00:00:00Z")-Date.parse(a+"T00:00:00Z"))/ms);
}
export function somarDiasCiclo(d:string,n:number) {
  return new Date(Date.parse(d+"T00:00:00Z")+n*ms).toISOString().slice(0,10);
}
export function avaliarAtividade(corte:string|null,area:number|null,ref:string,atividade:AtividadeCiclo,
  registros:RegistroCiclo[],confirmacao?:ConfirmacaoCiclo) {
  const vazio={status:"sem-corte" as StatusCiclo,inicioPrevisto:null as string|null,limite:null as string|null,
    inicio:null as string|null,conclusao:null as string|null,dacConclusao:null as number|null,atraso:null as number|null,
    areaAtendida:null as number|null,percentual:null as number|null};
  if(!corte || !/^\d{4}-\d{2}-\d{2}$/.test(corte) || corte>ref) return vazio;
  const inicioPrevisto=somarDiasCiclo(corte,atividade.dacInicio),limite=somarDiasCiclo(corte,atividade.dacLimite);
  const validos=registros.filter(r=>r.dia>=corte && r.dia<=ref && correspondeAtividade(atividade,r))
    .sort((a,b)=>a.dia.localeCompare(b.dia));
  const manual=confirmacao && confirmacao.inicio>=corte && confirmacao.inicio<=ref &&
    (!confirmacao.fim || (confirmacao.fim>=confirmacao.inicio && confirmacao.fim<=ref)) ? confirmacao : undefined;
  const inicio=manual?.inicio ?? validos[0]?.dia ?? null;
  // Sem polígonos ou identificação de áreas disjuntas, o maior registro é
  // um limite inferior seguro. Somar chaves distintas poderia duplicar área.
  const areaMinima=validos.reduce<number|null>((s,r)=>r.area!=null && r.area>0?Math.max(s??0,r.area):s,null);
  const areaAtendida=manual?.area ?? areaMinima;
  const percentual=area!=null && area>0 && areaAtendida!=null?Math.min(100,100*areaAtendida/area):null;
  const completa=area!=null && area>0 && areaAtendida!=null && areaAtendida>=area-0.01;
  const conclusao=completa ? (manual?.fim ?? (manual?null:validos.find(r=>r.area!=null && r.area>=area!-0.01)?.dia??null)) : null;
  let status:StatusCiclo;
  if(conclusao && inicio) status=inicio>=inicioPrevisto && conclusao<=limite?"prazo":"fora";
  else if(ref>limite) status="vencido";
  else if(inicio) status="execucao";
  else if(ref<inicioPrevisto) status="aguardando";
  else status="pendente";
  return {status,inicioPrevisto,limite,inicio,conclusao,dacConclusao:conclusao?diasCiclo(corte,conclusao):null,
    atraso:conclusao?Math.max(0,diasCiclo(limite,conclusao)):Math.max(0,diasCiclo(limite,ref)),areaAtendida,percentual};
}

export type CelulaCiclo = {
  atividadeId:number;
  ultimaAplicacao:string|null;
  avaliacao:ReturnType<typeof avaliarAtividade>;
  produtos:Array<{nome:string;unidade:string|null;dose:number|null;area:number|null}>;
  confirmacao:ConfirmacaoCiclo|null;
};
export type TalhaoCiclo = {
  fazenda:number;nome:string;talhao:number;area:number|null;corte:string|null;dac:number|null;celulas:CelulaCiclo[];
  cortes:string[];
  corteOrigem?:"manual"|"entrada-maquina"|null;
  ultimasModelos?:Record<string,string>;
};
export type RelatorioCiclo = {safra:string;referencia:string;atividades:AtividadeCiclo[];talhoes:TalhaoCiclo[]};

