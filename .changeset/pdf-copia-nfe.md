---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/core': minor
---

Os PDFs do Portal da NF-e passam a abrir no leitor do site. O Worker não alcança esse portal (a raiz do certificado dele, ISRG Root YR, ainda não é reconhecida pelo `fetch` do Cloudflare), então a coleta, que confia nessa raiz, guarda uma cópia dos PDFs recentes. Novos em `@monitor-sefaz/contracts`: o campo opcional `pdfCopy` das publicações, `PDF_COPY_HOSTS` e `wantsPdfCopy`. Novo em `@monitor-sefaz/core`: `createHttpPdfFetcher`, que baixa um PDF dos portais e só devolve os bytes quando a resposta é mesmo um PDF.
