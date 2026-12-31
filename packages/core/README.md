# @monitor-sefaz/core

Motor de coleta de disponibilidade dos webservices da SEFAZ: consenso
multi-fonte com precedência oficial, parsers dos portais públicos, envelopes
SOAP por documento e leitura das Notas Técnicas.

É o núcleo do [Monitor SEFAZ](https://github.com/felipesauer/monitor-sefaz), o
mesmo motor usado pelo coletor (GitHub Actions) e pela API self-host.

## Duas formas de descobrir o status

**Sem certificado digital (padrão).** Cruza fontes públicas por consenso, com
precedência para as oficiais. Roda em qualquer lugar, inclusive num Worker.

**Via SOAP (`nfeStatusServico`).** Dados mais ricos, mas exige saída de rede e,
em vários autorizadores, um certificado A1 (mTLS).

## Instalação

    npm i @monitor-sefaz/core @monitor-sefaz/catalog

O `catalog` traz os enums e os autorizadores que os exemplos abaixo importam.

## Consenso multi-fonte

Cada fonte é declarada como oficial ou não. As oficiais decidem o estado; as
demais só preenchem o que as oficiais não publicam. Uma fonte que falha é
ignorada (`allSettled`) sem derrubar a coleta.

```ts
import {
  AvailabilityCollector,
  ConsensusCollector,
  HttpAvailabilityProvider,
  IntegraNotasCollector,
  SvrsCollector,
  SvrsProvider,
  createHttpIntegraNotasFetcher,
  createHttpSvrsFetcher,
} from '@monitor-sefaz/core';

const collector = new ConsensusCollector([
  {
    name: 'svrs',
    official: true,
    collector: new SvrsCollector(new SvrsProvider(createHttpSvrsFetcher())),
  },
  {
    name: 'availability',
    official: true,
    collector: new AvailabilityCollector(new HttpAvailabilityProvider()),
  },
  {
    name: 'integranotas',
    official: false,
    collector: IntegraNotasCollector.create(createHttpIntegraNotasFetcher()),
  },
]);

const status = await collector.collect();
// [{ document: 'NFe', uf: 'SP', authorizer: 'SP', state: 'OPERATIONAL',
//    cStat: 107, latencyMs: 412, source: 'availability' }, ...]
```

`ConsensusCollector.createForNode()` já vem com as cinco fontes que o monitor usa: SVRS, Receita,
SEFA-PR, SEFAZ-MS e IntegraNotas. A lista à mão, como acima, serve para escolher quais entram.

Os _fetchers_ são injetados: em Node use os `createHttp*` prontos, e em runtimes
sem `Buffer` (Cloudflare Workers) passe o seu, feito com `fetch` nativo. É o que
deixa o mesmo motor rodar em qualquer runtime.

### Cobertura e drift

`ConsensusCollector` reporta a cobertura de cada fonte. Combinada com o piso do
catálogo, ela distingue os dois casos que um monitor não pode confundir: "o
serviço da SEFAZ caiu" e "a nossa fonte parou de responder ou mudou o HTML".

A cobertura de cada fonte é medida sobre o que ela publica. Se o coletor tem
`expectedServices()`, vale esse número (a SEFA-PR e a SEFAZ-MS, que só cobrem algumas UFs);
se tem só `supportedDocuments()`, contam as 27 UFs desses documentos (SVRS, Receita e
IntegraNotas). Assim, um documento que só parte das fontes publica não derruba as demais
abaixo do piso. Sem nenhum dos dois, o coletor é medido sobre o catálogo inteiro.

```ts
const { services, sources } = await collector.collectWithDiagnostics();
for (const s of sources) {
  if (s.official && s.degraded) console.warn(`${s.source}: ${s.collected}/${s.expected}`);
}
```

```ts
import { Catalog, Environment } from '@monitor-sefaz/catalog';

if (!new Catalog().meetsCoverageFloor(status.length, Environment.Production)) {
  throw new Error('coleta degradada, não publicar');
}
```

## Consulta SOAP direta

`CheckerFactory.create()` monta um `StatusChecker` com os builders e parsers de
todos os documentos já registrados. O alvo da consulta é a própria entrada do
catálogo:

```ts
import { AxiosSoapClient, CheckerFactory } from '@monitor-sefaz/core';
import { Catalog, DocumentType, Environment } from '@monitor-sefaz/catalog';
import { readFile } from 'node:fs/promises';

const checker = CheckerFactory.create({
  client: new AxiosSoapClient({
    // Vários autorizadores exigem certificado A1 (mTLS).
    certificate: { pfx: await readFile('cert.pfx'), passphrase: '...' },
  }),
  options: { timeoutMs: 15_000 },
});

const target = new Catalog().resolve(DocumentType.NFe, 'SP', Environment.Production);
if (target) {
  const result = await checker.check(target);
  // { state, cStat, xMotivo, latencyMs, ... }
}
```

O `AxiosSoapClient` confere se o certificado do servidor é mesmo da SEFAZ, com as raízes do
Node, as de `NODE_EXTRA_CA_CERTS` e a cadeia SSL da ICP-Brasil, que vem no pacote. Um servidor
que não confere vira `ServiceState.Error`, com o motivo em `error`. Para aceitar qualquer
certificado, passe `rejectUnauthorized: false`.

Erros de rede e de parse viram `ServiceState.Error` no resultado, em vez de
exceção: uma UF fora do ar não interrompe a varredura das outras.

## Notas Técnicas

```ts
import { TechnicalNotesProvider, createHttpTechnicalNotesFetcher } from '@monitor-sefaz/core';

const notes = await new TechnicalNotesProvider(createHttpTechnicalNotesFetcher()).fetch();
```

## NFS-e Nacional

Mede as APIs do Sistema Nacional da NFS-e (Sefin Nacional, que emite, e ADN, que guarda e
distribui), em produção e em produção restrita. Não emite nota: abre a página pública de
documentação de cada API, no mesmo servidor que atende as chamadas, e cronometra a conexão, o
TLS e a resposta. A janela de 7 dias guarda as rodadas; dela saem o arquivo `nfse.json` do site,
as quedas (duas rodadas seguidas fora do ar) e os avisos `NFSE_DOWN` e `NFSE_RECOVERED`.

```ts
import { checkNfse, nfseEvents, nfseFile, parseNfseWindow, recordNfse } from '@monitor-sefaz/core';

const before = parseNfseWindow(null); // ou a janela guardada da rodada anterior
const samples = await checkNfse();
const at = new Date().toISOString();
const window = recordNfse(before, at, samples);
const events = nfseEvents(before, window, at);
const file = nfseFile(window, samples, at);
```

Uma API que falhou sem nem abrir a conexão vem com `noConnection`: pode ser a rede de quem mede.
O `confirmNfse` pergunta a uma sonda no Brasil, que você passa, se ela alcança o servidor; se
alcança, a API fica sem leitura na rodada (`unread`) e não conta como queda.

## Aviso

Depende do HTML de portais públicos, que muda sem aviso. O repositório roda uma
verificação de _drift_ diária, mas trate uma coleta degradada como sinal para
investigar, não como indisponibilidade da SEFAZ.

Projeto independente, sem afiliação com a SEFAZ ou a Receita Federal.

## Licença

[MIT](LICENSE) © Felipe Sauer
