# @monitor-sefaz/notifier

Detecção de transições de estado e entrega de notificações para o
[Monitor SEFAZ](https://github.com/felipesauer/monitor-sefaz), por Discord, Slack,
Telegram, Microsoft Teams, Google Chat, ntfy ou webhook genérico.

Compara dois snapshots, deriva os eventos e envia. Todo I/O passa por um
`fetch` injetável, então dá para testar sem rede e rodar em qualquer runtime.

## Instalação

    npm i @monitor-sefaz/notifier

## Eventos

| Evento                                       | Quando dispara                            |
| -------------------------------------------- | ----------------------------------------- |
| `SERVICE_DOWN` / `SERVICE_RECOVERED`         | Um serviço caiu ou ficou lento / voltou   |
| `CONTINGENCY_ENTERED` / `CONTINGENCY_EXITED` | Entrou / saiu de contingência (SVC)       |
| `TECHNICAL_NOTE`                             | Nova Nota Técnica publicada               |
| `TECHNICAL_NOTE_REMINDER`                    | Uma data de Nota Técnica está perto       |
| `OFFICIAL_PUBLICATION`                       | Ajuste SINIEF, Informe ou cClassTrib novo |
| `SOURCE_DEGRADED`                            | Uma fonte oficial ficou degradada (drift) |
| `SOURCE_RECOVERED`                           | A fonte degradada voltou ao normal        |
| `DAILY_DIGEST`                               | Resumo diário de saúde                    |
| `COLLECTION_STALE`                           | A coleta parou há tempo demais            |
| `COLLECTION_RECOVERED`                       | A coleta voltou depois de parar           |
| `BRAZIL_PROBE_STALE`                         | A medida de latência de São Paulo parou   |
| `BRAZIL_PROBE_RECOVERED`                     | A medida de São Paulo voltou              |
| `NFSE_DOWN` / `NFSE_RECOVERED`               | A Sefin Nacional ou o ADN caiu / voltou   |
| `MAINTENANCE_ANNOUNCED`                      | O SVRS anunciou uma parada com data       |
| `MAINTENANCE_CHANGED`                        | Parada mudou de horário ou cancelada      |

Contingência é tratada à parte de queda de propósito: em SVC o serviço continua
emitindo, então entrar em contingência **não** é um `SERVICE_DOWN`.

Um `SERVICE_DOWN` com `currentState: 'SLOWDOWN'` é lentidão, e não queda: nos canais ele sai como
"🟡 Serviço instável". Se o serviço lento cair de vez, sai um `SERVICE_DOWN` novo, com `DOWN`.
Falha de leitura (`ERROR`) não gera queda, volta nem saída de contingência.

## Uso

```ts
import { detectTransitions, Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';

// 1. O que mudou entre a coleta anterior e a atual? O instante é explícito
//    para o evento carregar a hora da COLETA, não a do envio. Em `anterior`, guarde
//    o último estado LIDO de cada serviço: com um `ERROR` ali, a volta de uma queda
//    não é avisada, e uma queda pode ser avisada de novo.
const events = detectTransitions(anterior, atual, new Date().toISOString());

// 2. Os canais vêm do ambiente. Sem variáveis definidas, o notifier é no-op:
//    nenhuma chamada de rede, nenhum erro, o pipeline segue idêntico.
const notifier = new Notifier(parseNotifierConfig(process.env));
await notifier.notify(events);
```

Variáveis reconhecidas: `NOTIFY_DISCORD_WEBHOOK_URL`, `NOTIFY_SLACK_WEBHOOK_URL`,
`NOTIFY_TELEGRAM_BOT_TOKEN` + `NOTIFY_TELEGRAM_CHAT_ID`, `NOTIFY_TEAMS_WEBHOOK_URL`,
`NOTIFY_GOOGLE_CHAT_WEBHOOK_URL`, `NOTIFY_NTFY_URL` + `NOTIFY_NTFY_TOKEN` (tópico protegido),
`NOTIFY_WEBHOOK_URL` + `NOTIFY_WEBHOOK_SECRET` (assinatura),
`NOTIFY_EVENTS`, `NOTIFY_UFS` e `NOTIFY_DOCUMENTS` (filtros) e
`NOTIFY_DIGEST_HOUR`.

Os filtros são listas separadas por vírgula, em qualquer caixa. `NOTIFY_UFS` (`MT,MS`) e
`NOTIFY_DOCUMENTS` (`NFe,CTe`) só valem para o evento que tem `uf` e `document`, o de um serviço; os
outros passam sempre. A exceção são as paradas do SVRS (`MAINTENANCE_ANNOUNCED` e
`MAINTENANCE_CHANGED`): a `NOTIFY_DOCUMENTS` vale para elas pela lista `payload.documents`, e a
parada passa quando um dos documentos está no filtro. O webhook genérico também segue os filtros.

## Erro de configuração e falha de entrega

O que está configurado errado e deixaria os avisos calados (um endereço sem o `https://` ou entre
aspas, o ntfy sem o tópico, um tipo que não existe em `NOTIFY_EVENTS`, uma UF que não existe em
`NOTIFY_UFS`, o token do Telegram sem o chat, o segredo do webhook sem a URL, uma
`NOTIFY_DIGEST_HOUR` que não é um número de 0 a 23) vem em `notifier.warnings`. O `notify` devolve
quantos avisos saíram (`sent`) e quantos se perderam (`failed`) e, quando algo falhou, `failures`: o
canal, o motivo e o código HTTP.

```ts
import { describeFailures } from '@monitor-sefaz/notifier';

for (const linha of notifier.warnings) console.warn(linha);
const resultado = await notifier.notify(events);
for (const linha of describeFailures(resultado)) console.warn(linha); // "discord: HTTP 404 (3 avisos)"
```

Nenhuma dessas linhas traz a URL do webhook nem o token: dá para pôr no log.

Um endereço que redireciona (HTTP 301, 302, 303, 307 ou 308) conta como falha e não é seguido:
configure o endereço final, por exemplo com `https://` em vez de `http://`. A exceção é o Google Apps
Script, que processa o aviso e só depois redireciona para a página da resposta: esse conta como
entregue. Se o script não aceita qualquer pessoa, o Google redireciona para o login, e é falha.

## Link da publicação

O `TECHNICAL_NOTE`, o `TECHNICAL_NOTE_REMINDER`, o `OFFICIAL_PUBLICATION` e as paradas do SVRS com `payload.link` levam o link em todos os canais, na
marcação de cada um; no ntfy, ele vai no texto e no `click`, que abre a página ao tocar no aviso.
Só entra endereço `http` ou `https`.

## Tentar de novo na rodada seguinte

O que um canal não recebeu volta em `resultado.undelivered`: o evento e os nomes dos canais que
falharam, sem URL nem token. Guarde-o até a rodada seguinte e passe-o ao `notify`, que o manda só a
esses canais, dentro do mesmo teto de tempo. O `pendingToRetry` tira antes o que já não vale (o
serviço mudou de estado, a parada já passou) e o que passou de 1 hora (3 dias, para as
Notas Técnicas, as publicações e as paradas do SVRS). O lembrete de Nota Técnica (`TECHNICAL_NOTE_REMINDER`) só vale no
dia de Brasília em que saiu, porque diz quanto falta para a data:

```ts
import { pendingToRetry } from '@monitor-sefaz/notifier';

const { retry, dropped } = pendingToRetry(
  pendentes,
  (evento) => estadoDe(evento.serviceId),
  Date.now()
);
for (const linha of dropped) console.warn(linha);
const { undelivered } = await notifier.notify(events, retry);
pendentes = undelivered ?? [];
```

Para não perder o aviso se o processo parar no meio do envio, guarde o que vai sair antes de mandar e
tire o que cada canal recebe. O `deliveriesFor` dá a lista, já com os filtros aplicados, e o terceiro
argumento do `notify` é chamado a cada mensagem entregue, com os mesmos objetos de evento:

```ts
guardar([...retry, ...notifier.deliveriesFor(events)]);
const { undelivered } = await notifier.notify(events, retry, (canal, recebidos) => {
  tirarDosGuardados(canal, recebidos);
});
guardar(undelivered ?? []);
```

O canal que redireciona fica de fora: só mudar o endereço resolve. Se o canal recebeu o aviso mas a
resposta se perdeu, ele pode chegar duas vezes.

## Quantas mensagens saem

Uma queda do SVRS são mais de 150 eventos numa rodada. Nos canais que uma pessoa lê, eles saem
juntos: uma mensagem por tipo de mudança, com uma linha por documento e autorizador.

    🔴 Serviço fora do ar
    SVRS: NF-e fora do ar em AC, AL, AP
    CT-e fora do ar em MT, SP

A mensagem que passa do limite do canal é dividida. O webhook genérico segue com um evento por
envio, com o autorizador em `payload.authorizer`.

Cada canal manda uma mensagem por vez (o webhook, até quatro) e, num HTTP 429, espera o que o
canal pede no `Retry-After` antes de tentar de novo. Um `notify` leva no máximo 30 s por canal,
com os canais em paralelo, e nos últimos 10% desse tempo nenhum envio começa, para não ser cortado
no meio; o que não saiu conta em `failed`. Para mudar o teto:
`parseNotifierConfig(process.env, { maxTotalMs: 15_000 })`.

`sent` e `failed` contam eventos, e não mensagens. Um canal próprio (a interface `Channel`)
recebe um `send` por evento, a não ser que implemente `messages`.

## Teams e Google Chat

- **Microsoft Teams**: no canal, abra _Workflows_ e crie um fluxo a partir do modelo
  "Postar em um canal quando uma solicitação de webhook for recebida". A URL que o fluxo
  mostra vai em `NOTIFY_TEAMS_WEBHOOK_URL`. O aviso chega como um Adaptive Card. Os
  Incoming Webhooks antigos do Office 365 foram aposentados pela Microsoft e não são
  suportados.
- **Google Chat**: no espaço, abra _Apps e integrações_ > _Webhooks_, adicione um webhook e
  copie a URL para `NOTIFY_GOOGLE_CHAT_WEBHOOK_URL`. O aviso chega como uma mensagem de
  texto, com o título em negrito.

As duas URLs dão acesso de escrita ao canal: guarde-as como segredo (secret do
repositório ou `wrangler secret put`), nunca no código.

## ntfy (push no celular)

O [ntfy](https://ntfy.sh) entrega notificação push sem conta. Escolha um tópico, assine-o no
aplicativo do celular e ponha o endereço dele em `NOTIFY_NTFY_URL`: `https://ntfy.sh/meu-topico`
ou o de um servidor próprio. A queda chega com prioridade alta; o resto, com a normal.

No ntfy.sh, quem souber o nome do tópico lê os avisos e pode publicar nele: use um nome longo e
aleatório, ou um tópico protegido com `NOTIFY_NTFY_TOKEN` (enviado como `Authorization: Bearer`).

## Assinatura do webhook

Com `NOTIFY_WEBHOOK_SECRET` definido, o webhook genérico assina cada envio com
HMAC-SHA256 e manda dois headers:

| Header                      | Valor                                                             |
| --------------------------- | ----------------------------------------------------------------- |
| `X-Monitor-Sefaz-Timestamp` | Segundos Unix do envio.                                           |
| `X-Monitor-Sefaz-Signature` | `sha256=` + hex do HMAC de `${timestamp}.${corpo}` com o segredo. |

Quem recebe confere a assinatura com o corpo cru (antes do `JSON.parse`) e recusa
timestamps com mais de 5 minutos, para barrar reenvios antigos:

```ts
import { verifyWebhookSignature } from '@monitor-sefaz/notifier';

const body = await request.text();
const ok = await verifyWebhookSignature(
  process.env.NOTIFY_WEBHOOK_SECRET!,
  body,
  request.headers.get('X-Monitor-Sefaz-Timestamp'),
  request.headers.get('X-Monitor-Sefaz-Signature')
);
if (!ok) return new Response('assinatura inválida', { status: 401 });
const event = JSON.parse(body);
```

Em outra linguagem, a conta é a mesma: HMAC-SHA256 de `timestamp + "." + corpo` com o
segredo, em hexadecimal, comparado em tempo constante. Use um segredo longo e aleatório
(por exemplo `openssl rand -hex 32`) e grave o mesmo valor no receptor, no secret
`NOTIFY_WEBHOOK_SECRET` do repositório e no Worker (`wrangler secret put`). Sem o segredo,
o webhook sai sem assinatura, como antes.

Os formatadores são funções puras (evento → payload) e ficam exportados, caso
você queira montar a entrega por conta própria:

```ts
import {
  toDiscordPayload,
  toGoogleChatPayload,
  toNtfyPayload,
  toSlackPayload,
  toTeamsPayload,
  toTelegramPayload,
} from '@monitor-sefaz/notifier';
```

## Licença

[MIT](LICENSE) © Felipe Sauer
