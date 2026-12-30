# @monitor-sefaz/mcp

## 0.9.1

### Patch Changes

- 8eca618: O pacote passa a declarar `mcpName` (`io.github.felipesauer/monitor-sefaz`), o que permite publicar o servidor no registro oficial de MCP. Nada muda no uso.

## 0.9.0

### Minor Changes

- 0c37b3a: Ferramenta nova, `get_nfse_status`: diz se a Sefin Nacional e o ADN da NFS-e Nacional estão no ar, com a disponibilidade e as quedas dos últimos 7 dias. Uma medição sem leitura aparece como "sem leitura", e não como queda. Pedir "NFS-e" nas outras ferramentas agora aponta para ela. Quem implementa a própria `DataSource` precisa do novo método `nfse()`.

### Patch Changes

- fd8dcd8: A lista de ocorrências diz "sem leitura desde 09:20" quando o monitor deixou de ler o serviço no meio da queda. Antes ela dizia que ele tinha voltado, ou que a queda seguia em andamento. O `structuredContent` traz a hora em `lastReadAt`.
- 24d6963: Textos mais claros nos avisos ("Fonte oficial com falha", "Saiu da contingência"), nas respostas do MCP, nos READMEs e na documentação do código.

## 0.8.0

### Minor Changes

- 52ac644: Atrás de um proxy, a falha de conexão diz o que fazer: o Node só usa `HTTPS_PROXY` com `NODE_USE_ENV_PROXY=1`, no 22.21 ou mais novo da linha 22 e do 24 em diante. O README explica como ligar.

### Patch Changes

- cdb8bb2: O comando sempre termina depois do erro: no Node 22, com um proxy que derruba a conexão, o processo ficava preso. A mensagem de falha também deixa de mostrar um "(0)" quando o proxy recusa o site.

## 0.7.0

### Minor Changes

- 7aac0eb: `require()` do pacote funciona nos Nodes que carregam ESM com ele (20.19, 22.12 ou mais novo); antes falhava com `ERR_PACKAGE_PATH_NOT_EXPORTED`. O `import` não muda.

## 0.6.0

### Minor Changes

- 7b9409c: `get_sefaz_timeline` e `list_sefaz_changes` trazem as datas de homologação e produção das Notas Técnicas de todos os documentos, e não só do BP-e. `list_sefaz_changes` aceita `document` para filtrar; sem ele, responde por todos. Quando um aviso posterior do portal mexe nas datas de uma NT, a resposta avisa e dá o link (`laterNotice` no conteúdo estruturado). Pedir NFC-e traz também as Notas Técnicas da NF-e, que valem para as duas.
- 3a3b0b5: - `list_sefaz_changes` aceita "NT 2026.006", como o `get_sefaz_timeline`; antes dizia que a NT não tinha prazo lido.
  - `list_sefaz_news` com `document: "NFCe"` traz também as Notas Técnicas da NF-e, que valem para as duas.
  - `get_sefaz_timeline` com `note` e sem `document` procura em todos os documentos, e a resposta traz no máximo as 60 publicações mais recentes.
  - `get_svrs_maintenance` devolve `stale: null` e `notices: null` quando não consegue ler os avisos.
  - O servidor local confere `--url` ao iniciar, aceita `--help` e `--version`, e lê instância com usuário e senha no endereço sem mostrá-los no erro.
- 1ab8106: `get_svrs_maintenance` agora traz o que o portal do SVRS diz do próximo domingo (`portal`) e as paradas anunciadas com data (`outages`). `get_sefaz_status` deixa de falar em manutenção no domingo que o portal desmentiu e liga a queda à parada anunciada para agora. Quem implementa a própria `DataSource` precisa do novo método `maintenance()`.

## 0.5.0

### Minor Changes

- d8ccac8: As ferramentas não afirmam mais o que o monitor não leu:

  - Com a coleta parada, todas avisam a idade dos dados (`stale: true` no `structuredContent`): depois de 20 minutos no status, nas ocorrências e na disponibilidade, e de 3 horas nas publicações. A `list_sefaz_incidents` deixa de dizer "nenhuma queda" do período sem leitura, e a queda em andamento conta só até a última leitura.
  - No `get_sefaz_status`, serviço sem dados sai com `up: null`, e não `false`. Ele fica fora de `total` e do "2 de 3 no ar", e é contado em `noData`.
  - `list_sefaz_news` com `days: null` vale como sem o parâmetro (antes filtrava 30 dias calado).
  - Cada leitura do site desiste depois de 10 segundos, e a falha de rede diz o código (`ENOTFOUND`, `ECONNREFUSED`).
  - Um lote aceita até 20 mensagens (`MAX_BATCH`), e o corpo HTTP para de ser lido quando passa de 64 KB.

### Patch Changes

- c02b32a: A `get_sefaz_timeline` diz quais Notas Técnicas estão sem a tabela de datas lida, com número e versão, em vez de um aviso genérico.

## 0.4.0

### Minor Changes

- ab6a9d0: Ferramenta nova, `get_sefaz_uptime`: a disponibilidade da SEFAZ em porcentagem num mês (`AAAA-MM`) ou nos últimos dias (até 180), por UF e documento, com as leituras no ar e no total. Quem implementa `DataSource` precisa dos métodos novos `uptimeDaily()` e `monthlyReports()`.

## 0.3.0

### Minor Changes

- f1fc69e: MCP: ferramenta nova `get_sefaz_timeline`, a linha do tempo de um assunto. Recebe o documento e, se quiser, uma Nota Técnica ou um termo, e devolve as publicações agrupadas pela NT citada no título, em ordem de data, cada uma com a fonte, o tipo (ato, Nota Técnica, Informe Técnico, aviso do portal ou notícia) e o link. As datas de homologação, de produção e de emissão obrigatória vêm com a publicação de onde foram lidas. A ferramenta não diz o que está em vigor.

## 0.2.0

### Minor Changes

- 3a234c4: Área do BP-e: `newsItemSchema` ganha `summary`, `taxReform` e `rollout` (o cronograma de
  implantação da Nota Técnica), os avisos no navegador aceitam `BPE` e `BPE_NT`, e o core lê os
  avisos, as notícias e os schemas do portal DF-e do SVRS com `parseSvrsPublications`.
  No MCP, o `list_sefaz_news` mostra a data de produção das Notas Técnicas que a têm.
- 3a234c4: MCP: ferramenta nova `list_sefaz_changes`, com o que vai mudar no BP-e, o prazo, os eventos, as
  rejeições e em que cada Nota Técnica mexe. O `list_sefaz_news` ganha busca por palavra, período e
  reforma tributária, e o `get_svrs_maintenance` mostra os avisos de parada. As respostas dizem o que
  o monitor não lê, em vez de "nenhuma queda", e um parâmetro desconhecido volta como erro. No
  contrato, `newsItemSchema` ganha `note` e `incidentArchiveSchema` ganha `readSince`.

### Patch Changes

- 3a234c4: Ajustes da revisão da área do BP-e. No contrato, `NEWS_MAX_ITEMS` passa de 150 para 200, para as
  publicações do BP-e não tirarem do feed as Notas Técnicas mais antigas dos outros documentos;
  `newsItemSchema` ganha o `noteAttempts` opcional (quantas vezes a leitura do PDF falhou); e o
  `isTaxReform` só reconhece as siglas IBS, CBS, RTC e CGIBS em maiúsculas. No MCP, todo texto vindo
  do `news.json` (título, fonte, resumo, cronograma, conteúdo da NT e datas) sai sem caracteres de
  controle e com tamanho limitado, e o conteúdo fora do formato é descartado item a item em vez de
  derrubar a ferramenta.

## 0.1.0

### Minor Changes

- 0fb1c28: Novo pacote: servidor MCP do Monitor SEFAZ. Com `npx -y @monitor-sefaz/mcp`, o Claude Desktop, o Claude Code, o Cursor e outros assistentes respondem se a SEFAZ de uma UF está no ar, listam as quedas recentes, as últimas Notas Técnicas e a janela de manutenção do SVRS. Sem dependências; exporta também o tratador HTTP (`handleMcpHttp`) que o Worker usa em `/mcp`.
