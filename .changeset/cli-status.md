---
'@monitor-sefaz/cli': minor
---

Novo pacote: consulta o status da SEFAZ no terminal com `npx @monitor-sefaz/cli status MT`. Sem a UF, lista os estados com algum serviço fora do normal. Tem saída em JSON (`--json`) e código de saída 2 quando algo não está operacional, para uso em scripts.
