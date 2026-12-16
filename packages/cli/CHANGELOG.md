# @monitor-sefaz/cli

## 0.2.0

### Minor Changes

- 7fd3db4: Comando `watch`: lê o status de novo a cada minuto (`--interval`) e sai com 2 quando algum serviço vigiado sai do normal; com `--until-ok`, espera tudo voltar e sai com 0. `--max-wait` dá um prazo. A opção `--doc` (também no `status`) limita a um documento, como `--doc nfe`.

### Patch Changes

- 72d3d9c: README revisado: o notifier lista o evento `BRAZIL_PROBE_STALE`; o contracts explica que o histórico vai junto com a rodada em `KV_ROUND_KEY` e completa a lista da entrada `lite`; o core não diz mais que o Worker coleta; o exemplo do cli mostra os seis documentos que o monitor lê no MT, com o cStat 109 para "Indisponível". Nenhuma mudança de código.

## 0.1.0

### Minor Changes

- 3364446: Novo pacote: consulta o status da SEFAZ no terminal com `npx @monitor-sefaz/cli status MT`. Sem a UF, lista os estados com algum serviço fora do normal. Tem saída em JSON (`--json`) e código de saída 2 quando algo não está operacional, para uso em scripts.
