---
'@monitor-sefaz/cli': patch
---

No `watch` sem `--until-ok`, sai com código `2` assim que a leitura fica velha (mais de 20 minutos ou sem data), informando no stderr que a coleta parou e não se trata de queda confirmada da SEFAZ. Com `--until-ok`, o comportamento continua igual.
