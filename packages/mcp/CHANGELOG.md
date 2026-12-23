# @monitor-sefaz/mcp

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
