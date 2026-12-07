# Rotina fiscal por solicitação

Na pasta `PlanejamentoAgricola`, informe o número da solicitação para examinar os itens e fornecedores sem gravar:

```powershell
npx tsx scripts/aplicar-rotina-fiscal.ts 134046
```

Troque somente o número pela solicitação desejada. A prévia mostra cotações, material, fornecedor, grupo/empresa/filial, início de vigência, preços zerados e referências. Revise a adequação fiscal antes de gravar. Para executar o mesmo levantamento e aplicar os cadastros aprovados:

```powershell
npx tsx scripts/aplicar-rotina-fiscal.ts 134046 --aplicar
```

O modo de gravação exige `ORACLE_WRITE_USER` e `ORACLE_WRITE_PASSWORD` no `.env`. Ele usa transação: uma falha ou replicação inesperada reverte o lote. Os gatilhos e validações do Oracle permanecem ativos.

O script considera itens com cálculo não efetuado, de solicitações pendentes e cotações não canceladas. Uma rotina atual só é considerada existente quando cobre o período desde o início da vigência proposta. A vigência proposta começa em 1º de janeiro do ano de geração da cotação mais antiga do mesmo material e fornecedor; isso pode ter efeito retroativo. Confirme essa data antes de aplicar.

Para preencher, exige rotina vigente de referência do mesmo material, grupo/empresa/filial, família e grupo, válida desde o início proposto; todos os campos copiados das referências encontradas precisam coincidir. Limita-se à configuração anteriormente escolhida: aplicação 2, ICMS 60, alíquota 0 e sem crédito de ICMS. Referências com contrato, operação, tipo de fornecedor ou benefício específicos são bloqueadas para revisão. A comparação não substitui a validação fiscal para o fornecedor de destino.

Se qualquer item exigir revisão, o comando com `--aplicar` não grava nada. Rotinas existentes não são substituídas. O script sinaliza itens sem preço, mas não altera preços, executa cálculos ou garante que a rotina seja aplicável ao fornecedor. Possíveis rotinas gerais não são avaliadas como substitutas da rotina individual.
