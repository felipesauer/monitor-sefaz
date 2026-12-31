# @monitor-sefaz/cli

O status dos webservices da SEFAZ no terminal, lido do
[Monitor SEFAZ](https://felipesauer.github.io/monitor-sefaz/). Sem instalar nada:

    npx @monitor-sefaz/cli status MT

    SEFAZ-MT · atualizado em 15/12/2026 às 13:00 (Brasília)
      ● NF-e   Operacional
      ● NFC-e  Operacional
      ● CT-e   Indisponível  cStat 109
      ● MDF-e  Operacional
      ● DC-e   Operacional
      ● NFCom  Operacional
      ● BP-e   Operacional
      Sem leitura: NF3e.

O que o monitor não leu aparece em "Sem leitura": não dá para dizer se está no ar. A NF3e
de MT, por exemplo, não tem fonte pública. Quando a leitura tem mais de 20 minutos, o
quadro avisa que a coleta pode estar parada.

Também aceita o nome do estado (com ou sem acento) e o prefixo `SEFAZ-`:

    npx @monitor-sefaz/cli status "Mato Grosso"
    npx @monitor-sefaz/cli status "Sao Paulo"
    npx @monitor-sefaz/cli status SEFAZ-MT

Sem a UF, lista só os estados com algum serviço fora do normal, e o que ficou sem leitura:

    npx @monitor-sefaz/cli status

Com a contingência ativa, o quadro diz qual SVC atende o estado:

    npx @monitor-sefaz/cli status SP --doc nfe

    SEFAZ-SP · atualizado em 15/12/2026 às 13:00 (Brasília)
      ● NF-e  Contingência (SVC-AN)

Com `--doc`, só os documentos pedidos (`nfe`, `nfce`, `cte`, `mdfe`, `dce`, `bpe`, `nfcom`,
`nf3e`; com ou sem hífen), separados por vírgula e sem espaço:

    npx @monitor-sefaz/cli status MT --doc nfe,cte

Para mais de um estado, escreva um depois do outro. Sai um quadro para cada um, e um código de
saída só para tudo:

    npx @monitor-sefaz/cli status SP MG --doc nfe,cte

    SEFAZ-SP · atualizado em 15/12/2026 às 13:00 (Brasília)
      ● NF-e  Operacional
      ● CT-e  Operacional

    SEFAZ-MG · atualizado em 15/12/2026 às 13:00 (Brasília)
      ● NF-e  Operacional
      ● CT-e  Indisponível  cStat 108

O `watch` aceita as mesmas listas. Nome com espaço vai entre aspas: `status SP "Mato Grosso"`.

A NFS-e Nacional não passa pela SEFAZ e é uma só para o país. Peça sem a UF:

    npx @monitor-sefaz/cli status --doc nfse

    NFS-e Nacional · atualizado em 15/12/2026 às 13:00 (Brasília)
      ● Sefin Nacional                    No ar
      ● ADN (Ambiente de Dados Nacional)  Fora do ar  HTTP 503

A Sefin Nacional emite, e o ADN guarda e distribui as notas. O quadro e o código de saída olham só
a produção; o `--json` traz também a produção restrita, que é o ambiente de testes. Os sistemas
próprios das prefeituras não entram.

## Vigiando

`watch` lê o status de novo a cada minuto e fica esperando. A primeira leitura mostra o
quadro; depois, só aparece o que mudou. Ele sai com `2` assim que algum serviço vigiado sai
do normal, fica sem leitura ou a coleta para (leitura com mais de 20 minutos, avisando que foi
a coleta e não a SEFAZ), e na hora, se já estiver assim:

    npx @monitor-sefaz/cli watch MT --doc nfe

    SEFAZ-MT · atualizado em 15/12/2026 às 13:00 (Brasília)
      ● NF-e  Operacional
    SEFAZ-MT NF-e: Operacional → Indisponível (cStat 109) · atualizado em 15/12/2026 às 13:20 (Brasília)

Com `--until-ok`, faz o contrário: espera tudo voltar ao normal e sai com `0`. Só vale uma
leitura de menos de 20 minutos e com todos os serviços que ele já viu: se a NF-e cai e some da
leitura seguinte, ele continua esperando. Serve para segurar um lote até a SEFAZ voltar:

    npx @monitor-sefaz/cli watch SP --until-ok --max-wait 60 && ./emitir-lote.sh

A NFS-e Nacional também pode ser vigiada, com as mesmas opções e sem a UF. Aqui, o lote espera a
Sefin e o ADN voltarem:

    npx @monitor-sefaz/cli watch --doc nfse --until-ok --max-wait 60 && ./emitir-nfse.sh

Para quem já emite pelo SVC, a contingência não é um bloqueio. Com `--accept-contingency`, ela conta
como no ar, no `watch` e no código de saída do `status`:

    npx @monitor-sefaz/cli watch SP --doc nfe --until-ok --accept-contingency

| Opção do `watch`   | O que faz                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `--interval <s>`   | Segundos entre leituras. Padrão 60, de 30 a 86400 (o site muda a cada 5 minutos)           |
| `--until-ok`       | Espera voltar ao normal em vez de esperar cair                                             |
| `--max-wait <min>` | Espera esse tempo, lê uma última vez e desiste: sai com `0` vigiando, `2` com `--until-ok` |

No fim do `--max-wait`, a vigia sai com `2` se a coleta parou no meio (a última leitura tem mais
de 20 minutos) e com `1` se nenhuma leitura deu certo. Cada leitura tem 15 segundos para
responder. Uma leitura que falha vai para o stderr e o `watch` tenta de novo; depois de 3 falhas
seguidas, sai com `1`. As mensagens de andamento vão para o stderr, e o quadro e as
mudanças, para o stdout.

### Um JSON por mudança

Com `--json`, o stdout leva um objeto JSON por linha (NDJSON), e todo o resto vai para o stderr. A
primeira linha é a leitura inicial, com os mesmos `services` e `unread` do `status --json`; depois,
uma linha para cada serviço que muda de estado:

    npx @monitor-sefaz/cli watch MT --doc nfe --json

    {"type":"reading","generatedAt":"2026-12-15T16:00:00.000Z","services":[{"document":"NFe","uf":"MT","state":"OPERATIONAL","cStat":107,"xMotivo":null}],"unread":[]}
    {"type":"change","generatedAt":"2026-12-15T16:20:00.000Z","document":"NFe","uf":"MT","from":"OPERATIONAL","to":"DOWN","cStat":109,"xMotivo":null}

`ERROR` é "sem dados": o monitor perdeu a leitura do serviço, e não quer dizer que ele caiu. Na
NFS-e Nacional (`--doc nfse`), a mudança traz `id`, `name`, `from`, `to` e `detail`, com os estados
`online`, `slow`, `offline` e `unread` (sem leitura). Os códigos de saída são os mesmos. Quem lê as
linhas deve ignorar um `type` que não conhece.

## Quedas e instabilidades recentes

`incidents` consulta o arquivo de ocorrências publicado pelo Monitor SEFAZ. Não é a leitura de
status atual: mostra o que foi registrado no período pedido (últimos 7 dias por padrão).

    npx @monitor-sefaz/cli incidents MT --doc nfe,cte --days 3
    npx @monitor-sefaz/cli incidents SP "Mato Grosso" --doc nfe --days 30
    npx @monitor-sefaz/cli incidents --days 90 --json

Sem UF ou documento, lista todos, do início mais recente para o mais antigo. Cada linha é de um
serviço em uma UF, com início, fim e duração medida no horário de Brasília. Uma queda que começou
antes do período, mas ainda estava aberta nele, entra com sua duração inteira. Se ela ainda está
aberta, a duração vai só até a última leitura; "sem leitura desde" significa que o monitor perdeu
a leitura durante a queda e não sabe quando (nem se) ela terminou.

O arquivo guarda até 90 dias. Se a coleta parou há mais de 20 minutos ou o arquivo cobre apenas
parte do período (inclusive por serviço), o comando avisa: ausência de registro não prova ausência
de queda. A NFS-e Nacional não entra neste arquivo; use `status --doc nfse` para o estado atual.

Em `incidents`, o código de saída significa:

| Código | Significado                                                                            |
| ------ | -------------------------------------------------------------------------------------- |
| `0`    | Consulta histórica válida sem trecho aberto no arquivo, mesmo se houve queda encerrada |
| `2`    | Trecho ainda aberto, leitura velha, data no futuro ou cobertura do período incompleta  |
| `1`    | Erro de uso, leitura ou formato do arquivo                                             |

Com `--json`, os avisos saem também no stderr. No stdout fica só o JSON: `since` e `updatedAt`
indicam a cobertura do arquivo; `requestedFrom` e `coveredFrom` (ou `null` quando nenhuma parte do
período está coberta) indicam o período da consulta; `stale`, `incomplete`, `lateReadings` e
`warnings` sinalizam as limitações. Cada item de `incidents` contém `document`, `uf`,
`authorizer`, `state`, `start`, `end`, `status`, `open`, `observedUntil` e `durationMs`. As datas
no JSON são instantes ISO 8601. O `status` pode ser `closed` (fim confirmado), `ongoing` (em andamento
na última leitura recente), `unread` (perdeu-se a leitura do serviço) ou `unconfirmed` (aberta
num arquivo cuja atualidade é incerta). Nos três últimos, `end` é `null`; `open` indica se o
trecho ainda está aberto no arquivo (não prova que o serviço continua fora do ar). A duração vai de `start` a `observedUntil`, sem adivinhar a hora
da volta. Assim, uma queda já encerrada não torna o código de saída `2`; um trecho ainda aberto,
mesmo sem leitura, requer atenção. Para decidir se deve emitir agora, use `status`.

## O que vem pela frente

`agenda` lista as paradas que o portal do SVRS anunciou e as datas de homologação e produção das
Notas Técnicas, da mais perto para a mais longe. É a mesma leitura da página Agenda do site.

    npx @monitor-sefaz/cli agenda
    npx @monitor-sefaz/cli agenda --doc nfe,cte --days 30
    npx @monitor-sefaz/cli agenda --json

As datas são as que a tabela de cada nota traz, na versão mais nova dela. Quando um aviso do portal
muda as datas de uma nota, ele aparece junto. A nota cuja data o monitor não leu sai numa lista
no fim, com o link: uma agenda vazia só quer dizer "nada marcado" se essa lista também estiver
vazia. As notas da NFC-e saem na lista da NF-e e valem para as duas. A agenda é nacional, então não
há filtro de UF.

O código de saída é `0` com a leitura feita, mesmo sem nada marcado, `2` quando a leitura tem mais
de 3 horas e `1` em erro de uso, de leitura ou de formato de um dos dois arquivos.

Com `--json`, `entries` traz as datas, cada uma com `type` (`maintenance`, `homologation`,
`production` ou `obligation`), `date` (`AAAA-MM-DD`, ou `AAAA-MM` quando a nota só diz o mês),
`documents`, `title` e `link`. `noticed` são as notas sem data adiante, mas com aviso recente do
portal sobre as datas; `unread`, as que não foram lidas; `svrsWindow`, a próxima janela de domingo.

## Disponibilidade de um mês

`uptime` diz quanto tempo cada serviço ficou no ar num mês ou nos últimos dias. A conta é a do
relatório mensal do site e da API (`/api/v1/uptime`): leituras no ar, contando a contingência, sobre
as leituras com dado. A leitura que falhou não entra, nem como no ar nem como fora. A porcentagem tem
duas casas cortadas, sem arredondar para cima: uma leitura fora do ar não deixa o mês em 100%.

    npx @monitor-sefaz/cli uptime SP --doc nfe --month 2026-12

    Disponibilidade da SEFAZ (SP; NF-e) · atualizado em 31/12/2026 às 13:00 (Brasília)
    Período: dezembro de 2026 (de 01/12/2026 a 31/12/2026). Dias de Brasília.
      NF-e em SP   99,87%  (8.907 de 8.918 leituras no ar)

    npx @monitor-sefaz/cli uptime MT --days 30 --json

Sem `--month` nem `--days`, é o mês em andamento, até hoje. Os dias são os de Brasília, e
`--days 30` conta hoje. O site guarda 200 dias de medida, então `--days` vai de 1 a 200. Sem UF ou
documento, entram todos.

O número só vale para os dias medidos. Quando parte do período não foi medida (o mês em que o
monitor começou a guardar, ou dias em que a coleta parou), o comando avisa desde que dia há medida e
em quantos dias:

    Atenção: período medido em parte: há medida em 21 dos 30 dias, desde 10/11/2026. O número vale para os dias medidos, e não para o período inteiro.

Um período sem nenhuma medida não vira 0%: o comando diz que não há medida e de quando a quando o
site guarda. Um serviço sem leitura no período sai em "Sem leitura no período", fora da conta. Ao
lado de cada serviço, "em 20 dos 30 dias" diz quando ele teve leitura em menos dias que os medidos.
A NFS-e Nacional não entra: a disponibilidade dela sai no relatório do mês, no site.

O código de saída é `0` com o período medido por inteiro e todo o pedido com leitura; `2` com o
período medido em parte ou sem medida, um serviço pedido sem leitura (a NF3e de MT, que não tem
fonte, só conta quando pedida pelo nome) ou a coleta parada há mais de 20 minutos num período que
chega até o dia da última coleta; `1` em erro de uso, de leitura ou de formato do arquivo.

Com `--json`, os avisos saem também no stderr. `from`, `to`, `complete`, `since`, `updatedAt` e
`services` são os mesmos da API; cada serviço traz `id`, `document`, `uf`, `up`, `total`, `percent`
e `days` (dias com leitura). Além deles: `month` ou `days` (o que foi pedido), `periodDays` e
`measuredDays` (dias do período e dias com medida), `measuredFrom` e `measuredTo` (o primeiro e o
último dia medido no período, ou `null`), `unread` (o que ficou sem leitura), `stale`, `incomplete` e
`warnings`.

## Opções

| Opção                  | O que faz                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `--doc <documentos>`   | Só estes, separados por vírgula (`nfe,cte`), ou `nfse` sozinha e sem a UF no `status` e `watch`                                 |
| `--accept-contingency` | A contingência conta como no ar no código de saída                                                                              |
| `--json`               | Imprime em JSON; no `watch`, um objeto por linha                                                                                |
| `--days <dias>`        | Período em dias: em `incidents`, padrão 7, de 1 a 90; em `agenda`, os próximos, de 1 a 365; em `uptime`, os últimos, de 1 a 200 |
| `--month <AAAA-MM>`    | Em `uptime`, um mês, como `2026-12`; não vai junto com `--days`                                                                 |
| `--url <site>`         | Lê de outra instância do Monitor SEFAZ                                                                                          |
| `-h`, `--help`         | Ajuda                                                                                                                           |
| `-v`                   | Versão                                                                                                                          |

As opções `--interval`, `--until-ok` e `--max-wait` são exclusivas do `watch`; `--days` só vale
em `incidents`, `agenda` e `uptime`, que não aceitam `--accept-contingency`; `--month`, só em
`uptime`. Usá-las em outro comando retorna código `1` e indica o correto.

## Em scripts

No `status` e `watch`, o código de saída diz como está a SEFAZ, então dá para usar antes de uma
rotina de emissão (`incidents`, `agenda` e `uptime` têm os códigos descritos nas seções deles):

| Código | Significado                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------ |
| `0`    | Tudo operacional, numa leitura de menos de 20 minutos                                                  |
| `2`    | Algum serviço fora do normal (queda, contingência ou instabilidade), sem leitura, ou a leitura é velha |
| `1`    | Erro de uso ou o site não respondeu                                                                    |

Se falta na leitura um serviço que tem fonte pública, o código é `2`. Só a NF3e de MT não tem: a
falta dela aparece em "Sem leitura" e não muda o código, a não ser que você peça a NF3e de MT pelo
nome (`status MT --doc nf3e` ou `status MT --doc nfe,nf3e`).

No `--json`, `unread` lista o que ficou sem leitura, e o aviso de leitura velha vai para o stderr.

    npx @monitor-sefaz/cli status SP || echo "SEFAZ-SP com problema, adiando o lote"

Num pipeline, o `watch` com `--max-wait` vira um portão com prazo:

    # Falha o job se a NF-e de SP cair durante os 30 minutos da janela de emissão
    npx @monitor-sefaz/cli watch SP --doc nfe --max-wait 30

Para uma instância com senha, use `--url https://usuario:senha@endereco`: ela vai só no cabeçalho da
requisição.

Atrás de um proxy de empresa, ligue `NODE_USE_ENV_PROXY=1`: sem ela o Node ignora o `HTTPS_PROXY`,
mesmo que o `npx` consiga instalar. Funciona no Node 22.21 ou mais novo da linha 22, e do 24 em
diante.

    NODE_USE_ENV_PROXY=1 npx @monitor-sefaz/cli status MT

No PowerShell, rode antes `$env:NODE_USE_ENV_PROXY = '1'`.

Os dados são os mesmos do site, atualizados a cada 5 minutos. Requer Node 20 ou mais novo.

## Uso como biblioteca

```ts
import { fetchStatus, servicesOf } from '@monitor-sefaz/cli';

const snapshot = await fetchStatus('https://felipesauer.github.io/monitor-sefaz/');
console.log(servicesOf(snapshot, 'MT'));
```

## Licença

[MIT](LICENSE) © Felipe Sauer
