---
'@monitor-sefaz/core': patch
---

Um portal que manda a resposta aos poucos, sem terminar, não prende mais a leitura. O `AxiosSoapClient`, o `HttpAvailabilityProvider` e os fetchers HTTP (SVRS, SEFA-PR, SEFAZ-MS, IntegraNotas, Notas Técnicas e PDFs) desistem quando a resposta inteira passa do dobro do `timeoutMs`, com o mesmo erro do timeout (`ECONNABORTED`). O `timeoutMs` continua valendo para a espera até a resposta começar e para o tempo parado.
