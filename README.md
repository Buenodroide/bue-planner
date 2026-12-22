# Bue Planner

Planejamento do ano em listas coloridas, com calendário, planejamento do próximo ano,
feriados e sincronização com a Google Agenda.

Cada pessoa entra com a **própria conta Google**. Na primeira entrada, o app cria a planilha
**Bue Planner** no Google Drive dela e, ao sincronizar, as agendas na Google Agenda dela.
Os dados ficam só nas contas de cada pessoa: o app roda no aparelho e não tem servidor.

Endereço: https://buenodroide.github.io/bue-planner/

- `index.html`, `app.css`, `app.js`: tela do app
- `dados.js`: acesso ao Google Drive, Planilhas e Agenda com a conta da pessoa
- `sw.js`, `manifest.webmanifest`, `icons/`: instalação no celular e uso sem internet
