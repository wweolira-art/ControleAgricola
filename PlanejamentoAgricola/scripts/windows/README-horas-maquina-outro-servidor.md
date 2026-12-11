# Sincronização de horas máquina no outro servidor

No servidor em que a aplicação roda, confirme que `C:\ControleAgricola` é o
checkout Git e faça backup de
`C:\ControleAgricola\PlanejamentoAgricola\data\planejamento.db`.

Execute no PowerShell do servidor, um comando por vez:

```powershell
Set-Location -LiteralPath 'C:\ControleAgricola'
git pull --ff-only origin main
npm run sync:horas-maquina
```

O último comando importa todas as páginas da ORDS `horasmotorelevador` para o
SQLite **desse servidor**. A sincronização não substitui a cópia local caso a
leitura remota falhe ou venha vazia. Confira a contagem apresentada e reinicie
o aplicativo para que as consultas passem a usar a cópia local.
