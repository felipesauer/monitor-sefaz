---
'@monitor-sefaz/core': minor
---

O `SvrsCollector` descarta a leitura do portal do SVRS com mais de 15 minutos (`SVRS_MAX_AGE_MS`): se o robô do SVRS travar com a página no ar, os serviços passam para a próxima fonte, em vez de seguirem no ar.
