const ESTAGIOS = [
  { chave: 'tratos_soca', label: 'Tratos Soca', processo: 2 },
  { chave: 'corte_transbordo', label: 'Corte + transbordo + tombo', processo: 3 },
  { chave: 'formacao', label: 'Formação', processo: 1 },
];

// Os custos indiretos já estão incorporados aos objetos de destino.
export function montarComposicaoEstagioRateado(centros, totalPool) {
  const itens = ESTAGIOS.map(({ chave, label }) => ({ chave, label, valor: 0 }));
  let outros = 0;
  let transporte = 0;
  let arrendamento = 0;
  let apoioAdm = 0;
  for (const centro of centros ?? []) {
    const transporteCentro = Number(centro.transporteRateado) || 0;
    const arrendamentoCentro = Number(centro.arrendamentoRateado) || 0;
    const apoioAdmCentro = Number(centro.apoioAdmRateado) || 0;
    transporte += transporteCentro;
    arrendamento += arrendamentoCentro;
    apoioAdm += apoioAdmCentro;
    const valor = (Number(centro.totalRateado) || 0) - transporteCentro - arrendamentoCentro - apoioAdmCentro;
    const idx = Number(centro.negocio) === 1
      ? ESTAGIOS.findIndex((estagio) => estagio.processo === Number(centro.processo))
      : -1;
    if (idx >= 0) itens[idx].valor += valor;
    else outros += valor;
  }
  const totalRateado = itens.reduce((sum, item) => sum + item.valor, outros + transporte + arrendamento + apoioAdm);
  const saldo = (Number(totalPool) || 0) - totalRateado;
  itens.push({ chave: 'transporte', label: 'Transporte', valor: transporte });
  itens.push({ chave: 'arrendamento', label: 'Arrendamento', valor: arrendamento });
  itens.push({ chave: 'apoio_adm', label: 'Apoio + adm + bituca', valor: apoioAdm });
  itens.push({ chave: 'outros', label: 'Outros destinos', valor: outros });
  if (Math.abs(saldo) > 0.005) {
    itens.push({ chave: 'saldo_nao_rateado', label: 'Saldo não rateado', valor: saldo });
  }
  return itens.filter((item) => Math.abs(item.valor) > 0.005);
}
