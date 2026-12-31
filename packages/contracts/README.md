# @monitor-sefaz/contracts

Schemas [Zod](https://zod.dev) e DTOs compartilhados do
[Monitor SEFAZ](https://github.com/felipesauer/monitor-sefaz): status de
serviço, resumo agregado, histórico, incidentes e eventos de notificação.

É o contrato entre o coletor, a API, o Cloudflare Worker e o dashboard: quem
consome a API pública do monitor pode validar as respostas com os mesmos
schemas que o servidor usa para produzi-las.

## Instalação

    npm i @monitor-sefaz/contracts

## Uso

```ts
import { statusSnapshotSchema, summarySchema, isUp } from '@monitor-sefaz/contracts';

const snapshot = statusSnapshotSchema.parse(await res.json());

// "No ar" inclui contingência: a SEFAZ responde e ainda dá para emitir.
const noAr = snapshot.services.filter((s) => isUp(s.state));
```

Estados possíveis: `OPERATIONAL`, `CONTINGENCY`, `SLOWDOWN`, `DOWN`, `ERROR`.

### Filtros de status

O `statusListQuerySchema` valida a query de `/status`, normalizando os filtros
`uf` e `document` (inclusive listas separadas por vírgula e parâmetros
repetidos) para listas de valores canônicos. O `statusQuerySchema` continua
validando um valor por filtro, para quem já depende desse contrato.

### Validação resiliente

Para um painel, uma resposta parcialmente inválida é melhor que uma tela de
erro. O schema resiliente descarta os itens ruins e mantém o resto:

```ts
import { resilientStatusSnapshotSchema } from '@monitor-sefaz/contracts';

const snapshot = resilientStatusSnapshotSchema.parse(data); // serviços inválidos são omitidos
```

### Histórico compacto

O histórico de 72h do monitor não é um ponto por checagem: o estado é guardado
como _run-length_ (segmento novo só quando muda) e a latência é agregada por
hora. Isso mantém 72h de 216 serviços em ~260 KB em vez de megabytes, sem perder
o instante exato de cada queda.

```ts
import {
  compactHistorySchema,
  expandCompactHistory,
  LATENCY_BUCKET_MS,
} from '@monitor-sefaz/contracts';

const history = compactHistorySchema.parse(await res.json());

// Expande de volta para pontos, na resolução que você precisa.
const detalhe = expandCompactHistory(history, 'NFe:SP');
const grosso = expandCompactHistory(history, 'NFe:SP', { stepMs: LATENCY_BUCKET_MS });
```

Como a grade de saída é regular, "operacionais / total de pontos" já é a fração
de **tempo** no ar: não é preciso ponderar os intervalos.

Numa grade grossa, uma queda curta pode cair entre dois pontos. Com `worstState: true`, cada
ponto traz também o `worstState`, o pior estado até o ponto seguinte, para um gráfico não a
esconder. A disponibilidade continua saindo do `state`:

```ts
const grafico = expandCompactHistory(history, 'NFe:SP', {
  stepMs: LATENCY_BUCKET_MS,
  worstState: true,
});
```

Para acumular rodadas, `CompactHistoryStore` lê, acrescenta, poda a janela de 72h
e grava o blob numa chave só (`COMPACT_HISTORY_KEY`), sobre qualquer armazenamento
chave → texto. No monitor, o histórico vai junto com o resumo e o snapshot numa chave
só do Workers KV (`KV_ROUND_KEY`, montada com `encodeKvRound` e lida com `decodeKvRound`):
quem grava é a coleta do GitHub Actions, pela API REST, e quem lê é o Cloudflare Worker,
pelo binding.

```ts
import { CompactHistoryStore, type TextStore } from '@monitor-sefaz/contracts';

const memoria = new Map<string, string>();
const store: TextStore = {
  get: async (key) => memoria.get(key) ?? null,
  put: async (key, value) => void memoria.set(key, value),
};

const history = new CompactHistoryStore(store);
await history.append(
  [{ id: 'NFe:SP', state: 'OPERATIONAL', cStat: 107, latencyMs: 240 }],
  Date.now()
);
```

### Entrada `lite`, sem Zod

Quem só precisa das funções e constantes (no navegador, por exemplo) pode
importar de `@monitor-sefaz/contracts/lite`, que não carrega o Zod:

```ts
import { isUp, PERIOD_MS, expandAllSeries, uptimeDay } from '@monitor-sefaz/contracts/lite';
```

Ela traz `isUp`, `averageLatency`, `compareTechnicalNotes`, `technicalNoteSortKey`,
`PERIOD_MS`, `LATENCY_BUCKET_MS`, `expandCompactHistory`, `expandAllSeries`, `uptimeDay`,
`UPTIME_DAILY_TIME_ZONE`, `emptyUptimeDaily`, `monthlyUptime`, `emptyIncidentArchive`,
`recordIncidentRound` e os enums `DocumentType` e `Environment`. E também:

- o resumo da leitura: `isFailing` e `summarizeServices`;
- as fontes: `STATUS_SOURCES` e `isKnownStatusSource`;
- as publicações: `newsYear`, `newsSortKey`, `isPortalFileLink`, `latestNotes`, `noteKey`,
  `noteNumber`, `noteVersion`, `NOTE_DATES_MAX_AGE_MS`, `CLASS_TRIB_NEWS_PREFIX` e
  `CLASS_TRIB_PAGE_URL`;
- as paradas previstas: `SVRS_WINDOW`, `brasiliaDay`, `freshWindow`, `isWindowClear`,
  `nextSvrsWindow`, `outageSpan` e `upcomingOutages`;
- a agenda das Notas Técnicas, as datas de homologação e de produção da tabela
  "Histórico de atualizações" (`rollout` do `news.json`): `agendaNotes` (cada NT na versão mais
  nova, com o nome e o aviso do portal que mexe nas datas dela), `noteEntries` (as datas de uma
  NT), `rolloutDate`, `rolloutDates`, `exactRolloutDate` (a data da célula, só quando ela traz
  uma), `compareAgendaEntries`, `agendaDocumentLabel` e `AGENDA_KIND_LABEL`, com os tipos
  `AgendaNote`, `AgendaEntry`, `AgendaPart` e `AgendaKind`. O site monta a página Agenda com
  isso, e a coleta, os lembretes `TECHNICAL_NOTE_REMINDER`;
- os nomes dos meses: `MONTH_NAMES` e `MONTH_ABBREVIATIONS`.

Os schemas e os tipos continuam na entrada principal.

## Licença

[MIT](LICENSE) © Felipe Sauer
