---
'@monitor-sefaz/cli': minor
---

- `status` e `watch` saem com `2` também quando o BP-e, a NFCom ou a NF3e somem da leitura: hoje todos têm fonte pública, menos a NF3e do MT.
- `--url` aceita usuário e senha (`https://usuario:senha@endereco`), que vão só no cabeçalho; antes o comando falhava e mostrava a senha no erro.
- `--interval` vai até 86400 (um dia): acima de uns 24 dias o Node não esperava nada entre as leituras.
