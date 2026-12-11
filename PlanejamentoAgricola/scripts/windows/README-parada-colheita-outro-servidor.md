# Sincronização de paradas da colheita no outro servidor

No servidor em que a aplicação roda, faça backup de
`C:\ControleAgricola\PlanejamentoAgricola\data\planejamento.db`.

Execute no PowerShell do servidor, um comando por vez:

```powershell
Set-Location -LiteralPath 'C:\ControleAgricola'
git pull --ff-only origin main
npm run sync:parada-colheita
```

O comando importa a coleção ORDS `paradacolheita` para o SQLite desse servidor.
Os ajustes da tabela `paradas_colheita_local` são preservados. Confira a
contagem apresentada e reinicie a aplicação. As consultas da aba Paradas na
colheita e dos indicadores de produção passam a usar a cópia local; inclusões,
edições e exclusões continuam gravadas na ORDS e são espelhadas no SQLite.
