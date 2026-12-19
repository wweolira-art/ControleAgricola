export function safraBiometria(data: string) {
  const ano = Number(data.slice(0, 4)) - (data.slice(5) < "09-01" ? 1 : 0);
  return String(ano).slice(-2) + "/" + String(ano + 1).slice(-2);
}

export function datasSafraBiometria(codigo: string, hoje: string) {
  const ano = 2000 + Number(codigo.split("/")[0].slice(-2));
  const inicio = ano + "-09-01";
  const fim = (ano + 1) + "-08-31";
  return { inicio, fim: hoje >= inicio && hoje < fim ? hoje : fim };
}

export function periodoBiometria(hoje = new Date()) {
  const ano = hoje.getFullYear();
  return {
    inicio: `${hoje.getMonth() >= 8 ? ano : ano - 1}-09-01`,
    fim: `${ano}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`,
  };
}
