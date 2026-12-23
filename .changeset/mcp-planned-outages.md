---
'@monitor-sefaz/mcp': minor
---

`get_svrs_maintenance` agora traz o que o portal do SVRS diz do próximo domingo (`portal`) e as paradas anunciadas com data (`outages`). `get_sefaz_status` deixa de falar em manutenção no domingo que o portal desmentiu e liga a queda à parada anunciada para agora. Quem implementa a própria `DataSource` precisa do novo método `maintenance()`.
