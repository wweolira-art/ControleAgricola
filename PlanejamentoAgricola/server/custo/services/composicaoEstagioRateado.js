const ESTAGIOS = [
  { chave: 'tratos_soca', label: 'Tratos Soca', processo: 2 },
  { chave: 'corte_transbordo', label: 'Corte + transbordo + tombo', processo: 3 },
  { chave: 'formacao', label: 'Formação', processo: 1 },
];

// Os custos indiretos já estão incorporados aos objetos de destino.
export function montarComposicaoEstagioRateado(centros, totalPool) {
  const itens = ESTAGIOS.map(({ chave, label }) => ({ chave, label, valor: 0 }));
  let outros = 0;
  for (const centro of centros ?? []) {
    const valor = Number(centro.totalRateado) || 0;
    const idx = Number(centro.negocio) === 1
      ? ESTAGIOS.findIndex((estagio) => estagio.processo === Number(centro.processo))
      : -1;
    if (idx >= 0) itens[idx].valor += valor;
    else outros += valor;
  }
  const totalRateado = itens.reduce((sum, item) => sum + item.valor, outros);
  const saldo = (Number(totalPool) || 0) - totalRateado;
  itens.push({ chave: 'outros', label: 'Outros destinos', valor: outros });
  if (Math.abs(saldo) > 0.005) {
    itens.push({ chave: 'saldo_nao_rateado', label: 'Saldo não rateado', valor: saldo });
  }
  return itens.filter((item) => Math.abs(item.valor) > 0.005);
}
