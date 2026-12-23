---
'@monitor-sefaz/catalog': minor
'@monitor-sefaz/cli': minor
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/core': minor
'@monitor-sefaz/mcp': minor
'@monitor-sefaz/notifier': minor
---

`require()` do pacote funciona nos Nodes que carregam ESM com ele (20.19, 22.12 ou mais novo); antes falhava com `ERR_PACKAGE_PATH_NOT_EXPORTED`. O `import` não muda.
