---
'@monitor-sefaz/core': minor
---

O core passa a medir a NFS-e Nacional (Sefin Nacional e ADN), a mesma medição que a coleta do site usava por conta própria: `checkNfse` mede as APIs, `recordNfse` guarda a rodada na janela de 7 dias, `nfseFile` monta o arquivo `nfse.json`, `nfseIncidents` lista as quedas e `nfseEvents` dá os avisos `NFSE_DOWN` e `NFSE_RECOVERED`. O `confirmNfse` recebe uma sonda no Brasil para separar a falha da rede de quem mede de uma queda de verdade. Os tipos (`NfseFile`, `NfseEvent` e os outros) têm o formato do `nfse.json` e dos avisos do `@monitor-sefaz/contracts`, sem depender dele.
