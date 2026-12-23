---
'@monitor-sefaz/contracts': minor
---

`newsItemSchema` ganha dois campos opcionais: `rolloutReadAt`, com a hora em que a tabela de datas da Nota Técnica foi lida, e `dateNotice`, com as Notas Técnicas (documento e número) cujas datas um aviso do portal muda. `rollout` passa a vir também nas Notas Técnicas dos outros documentos, sem o `note`, que segue só no BP-e e nos atos. Novas funções para lidar com as versões de uma NT: `noteNumber`, `noteVersion`, `noteKey`, `latestNotes` e `isSchemaPackage`. Os arquivos sem os campos novos continuam válidos.
