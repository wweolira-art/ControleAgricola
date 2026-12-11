# Sincronização de fazenda/usina no outro servidor

No servidor em que a aplicação roda, faça backup de
`C:\ControleAgricola\PlanejamentoAgricola\data\planejamento.db`.

Execute no PowerShell do servidor, um comando por vez:

```powershell
Set-Location -LiteralPath 'C:\ControleAgricola'
git pull --ff-only origin main
npm run sync:fazenda-usina
```

O comando importa a coleção ORDS `fazendausina` para o SQLite desse servidor.
Confira a contagem apresentada e reinicie a aplicação. As telas passam a
consultar a cópia local; cadastros e edições continuam gravados na ORDS e são
espelhados imediatamente no SQLite.
