# Preços por raio no outro servidor Windows

Na instalação em `C:\ControleAgricola`, confirme que esta pasta é o repositório
Git que contém `PlanejamentoAgricola\package.json`. Faça backup de
`PlanejamentoAgricola\data\planejamento.db` antes de
atualizar a aplicação. No PowerShell do servidor, execute um comando por vez:

```powershell
Set-Location -LiteralPath 'C:\ControleAgricola'
git status --short --branch
git pull --ff-only origin main
Select-String -Path '.\PlanejamentoAgricola\package.json' -Pattern 'sync:preco-raio'
npm run sync:preco-raio
```

Se `C:\ControleAgricola` não for um checkout Git, publique a versão atualizada
do aplicativo nessa pasta antes do último comando. O `npm run` não baixa código
do repositório automaticamente.

A sincronização lê a coleção ORDS `precoraio` e grava os registros em
`C:\ControleAgricola\PlanejamentoAgricola\data\planejamento.db`. Confirme a quantidade exibida no
terminal. Reinicie o aplicativo para que ele consulte os preços locais.
