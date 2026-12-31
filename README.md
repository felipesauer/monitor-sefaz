<p align="center">
  <a href="https://felipesauer.github.io/monitor-sefaz/">
    <img src="docs/social-preview.png" width="100%" alt="Monitor SEFAZ: status ao vivo dos webservices da SEFAZ para NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e nas 27 UFs">
  </a>
</p>

[![Star no GitHub](https://img.shields.io/badge/%E2%AD%90_Star_no_GitHub-felipesauer%2Fmonitor--sefaz-f5c518?style=for-the-badge&logo=github)](https://github.com/felipesauer/monitor-sefaz)

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.12-brightgreen)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/typescript-strict-3178c6)](https://www.typescriptlang.org)
[![CI](https://img.shields.io/badge/CI-lint%20%C2%B7%20typecheck%20%C2%B7%20test-2ea44f)](.github/workflows/ci.yml)

Status page da disponibilidade dos webservices da SEFAZ para os documentos
fiscais eletrônicos brasileiros: **NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom e NF3e, nas 27 UFs**.
Cruza fontes públicas por consenso, mostra o histórico de disponibilidade num painel e
avisa quando algo cai. Open source, independente, sem vínculo com a SEFAZ ou a
Receita Federal.

**→ [Acesse o monitor online](https://felipesauer.github.io/monitor-sefaz/)**

Se o monitor te ajudou, [deixe uma ⭐ no repositório](https://github.com/felipesauer/monitor-sefaz):
é o que faz o projeto aparecer para mais gente.

## Páginas do site

| Página                                                                          | Para que serve                                                                                                                               |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| [Painel](https://felipesauer.github.io/monitor-sefaz/)                          | O Brasil agora: mapa por estado, cada documento nas últimas 24 horas e ocorrências recentes.                                                 |
| [Página do estado](https://felipesauer.github.io/monitor-sefaz/sefaz-mt/)       | Status da SEFAZ de uma UF, quem autoriza cada documento e o que fazer quando ela cai.                                                        |
| [Contingência](https://felipesauer.github.io/monitor-sefaz/contingencia/)       | Quem está em contingência, para qual SVC (SEFAZ Virtual de Contingência) vão a NF-e e o CT-e de cada estado e como emitir em cada documento. |
| [Ocorrências](https://felipesauer.github.io/monitor-sefaz/ocorrencias/)         | Cada queda ou lentidão dos últimos 90 dias, com início, fim e duração.                                                                       |
| [Disponibilidade](https://felipesauer.github.io/monitor-sefaz/disponibilidade/) | Ranking mensal das 27 UFs, no geral e por documento.                                                                                         |
| [Notícias](https://felipesauer.github.io/monitor-sefaz/noticias/)               | Notas Técnicas, Informes Técnicos, Ajustes SINIEF e comunicados da Receita.                                                                  |
| [Integrações](https://felipesauer.github.io/monitor-sefaz/integracoes/)         | Selo, quadro para iframe, RSS, CLI, servidor MCP e API, com o código pronto para copiar.                                                     |
| [NFS-e Nacional](https://felipesauer.github.io/monitor-sefaz/nfse-nacional/)    | Se a emissão (Sefin) e a consulta (ADN) da NFS-e respondem, e se o seu município já aderiu e já opera.                                       |
| [Agenda](https://felipesauer.github.io/monitor-sefaz/agenda/)                   | As próximas datas de homologação e produção das Notas Técnicas de todos os documentos, com RSS e calendário.                                 |
| [BP-e](https://felipesauer.github.io/monitor-sefaz/bpe/)                        | O BP-e em cada estado, a data de produção de cada Nota Técnica, a reforma tributária e alertas por assunto.                                  |
| [Relatórios mensais](https://felipesauer.github.io/monitor-sefaz/relatorios/)   | Um relatório fixo por mês: disponibilidade de cada estado e documento e as ocorrências mais longas.                                          |
| [Ambiente virtual](https://felipesauer.github.io/monitor-sefaz/svrs/)           | SVRS, SVAN ou SVSP: os estados e documentos que ele autoriza, como está agora, as quedas e a contingência.                                   |

Mais detalhes de cada página em [O site](#o-site).

## Destaques

- **216 serviços monitorados**: os 8 documentos × 27 UFs, resolvendo sozinho qual
  autorizador atende cada estado (próprio, SVRS, SVAN, Ambiente Nacional…).
- **Consenso multi-fonte**: cruza [várias fontes](#como-obtém-os-dados) com precedência para
  as oficiais, em vez de depender de uma só; se uma cai, as outras sustentam.
- **Notificações multicanal**: Discord, Slack, Telegram, Teams, Google Chat, ntfy ou webhook
  quando um serviço cai, volta ou entra em contingência, ou quando sai uma Nota Técnica; e avisos no
  próprio navegador, por UF.
- **Aviso de fonte quebrada**: diz quando uma fonte oficial para de responder ou muda de
  formato, em vez de esconder a falha.
- **Zero-infra por padrão**: roda como site 100% estático no GitHub Pages; sem
  banco, sem servidor, sem certificado.

## O que ele monitora

Os oito documentos fiscais eletrônicos, nas 27 UFs, **216 serviços** no total. Em 215
deles há status lido das fontes públicas; o que sobra (a NF3e de MT, com autorizador
próprio) não aparece em nenhuma fonte pública, e o site mostra só se o servidor dele
responde:

- NF-e: Nota Fiscal Eletrônica (modelo 55)
- NFC-e: Nota Fiscal de Consumidor Eletrônica (modelo 65)
- CT-e: Conhecimento de Transporte Eletrônico
- MDF-e: Manifesto Eletrônico de Documentos Fiscais
- DC-e: Declaração de Conteúdo eletrônica
- BP-e: Bilhete de Passagem Eletrônico (modelo 63)
- NFCom: Nota Fiscal Fatura de Serviços de Comunicação Eletrônica (modelo 62)
- NF3e: Nota Fiscal de Energia Elétrica Eletrônica (modelo 66)

Cada serviço fica em uma de cinco situações:

| Estado           | Significado                                                         |
| ---------------- | ------------------------------------------------------------------- |
| **Operacional**  | Serviço em operação.                                                |
| **Contingência** | Operando pelo ambiente de contingência (SVC): ainda dá para emitir. |
| **Instável**     | Paralisação momentânea ou lentidão.                                 |
| **Indisponível** | Paralisação sem previsão.                                           |
| **Sem dados**    | Não foi possível ler o status naquele momento.                      |

Na consulta SOAP, os estados correspondem ao cStat 107, 108 e 109. Nas fontes públicas o
estado vem do indicador da página (a cor do ícone de cada webservice no SVRS, a "bola" de
cada serviço na Receita); o `cStat` que a API devolve depende da fonte (veja
[Limitações](#limitações)).

Fora dos oito documentos, acompanha também a **NFS-e Nacional**, que não passa pela SEFAZ
dos estados: a cada coleta, abre a página pública de documentação da Sefin Nacional (emissão)
e do ADN (consulta e distribuição), em produção e em produção restrita, e mede a conexão, o
TLS e a resposta. Resposta abaixo de HTTP 500 conta como no ar, acima de 5 s como lenta, e
erro 5xx, recusa ou 15 s sem resposta como fora do ar. O ADN pede certificado digital já
no handshake: a recusa por falta de certificado mostra que o servidor respondeu e conta como
no ar. Quando a coleta não consegue nem abrir a conexão, uma sonda da
[Globalping](https://globalping.io) no Brasil confere com um ping TCP: se ela alcança o servidor, a
falha é da rede da coleta, e a API fica "sem leitura" na rodada (`unread` no `nfse.json`), fora do
uptime, das quedas e dos avisos. Se a sonda também falha, ou não está disponível, vale a queda.
Nenhuma nota é emitida (a API pede certificado A1). O resultado vai para `nfse.json`, com as últimas 24 horas em faixas de 15
minutos e o uptime de 24 horas e 7 dias, e aparece na página
[NFS-e Nacional](https://felipesauer.github.io/monitor-sefaz/nfse-nacional/). Por dia, a
coleta guarda também as medições e as quedas da Sefin e do ADN de produção em
`nfse-daily.json` (200 dias), para o relatório mensal.

A mesma página tem uma busca por município: se ele aderiu à NFS-e Nacional, se já opera por ela e
desde quando, e se habilitou o emissor nacional. Os dados saem da
[lista oficial de municípios conveniados](https://www.gov.br/nfse/pt-br/municipios/monitoramento-adesoes),
lida uma vez por semana (`pnpm --filter @monitor-sefaz/collector nfse-municipalities`) para o
`nfse-municipalities.json`, com a data da lista. "Em operação" é o convênio que a lista traz como
ativo e cujo início de vigência já passou. Se a leitura falha, ou a planilha encolhe ou muda de
colunas, vale a última lista.

Também acompanha as **Notas Técnicas** de cada documento, exibidas no dashboard com filtro por
documento: as da NF-e/NFC-e, da NF3e e da NFCom saem do portal da NF-e; as do CT-e e do BP-e, do
portal do CT-e; as do MDF-e e da DC-e, do portal DF-e do SVRS.

A aba **Notícias** (`/noticias/`) junta, de hora em hora, as Notas Técnicas acima, os Informes
Técnicos e os Ajustes SINIEF do portal da NF-e e as notícias da Receita Federal, do Ministério
da Fazenda e do Comitê Gestor do IBS que falam de documentos fiscais (filtradas por termos como
NF-e, CT-e, SPED, CBS/IBS). O feed é gerado no
GitHub Actions pelo `collect.yml` (`pnpm --filter @monitor-sefaz/collector news`), sem repetir
publicação que aparece em mais de uma fonte, e guarda as mais recentes em `news.json`.

O mesmo passo lê uma vez por dia a
[tabela de CST e cClassTrib do IBS e da CBS](https://dfe-portal.svrs.rs.gov.br/DFE/TabelaClassificacaoTributaria)
no portal do SVRS e compara com a leitura anterior: códigos que entraram, saíram ou mudaram (nome,
vigência, redução de alíquota, documentos aceitos, anexo). Cada leitura com mudança vira uma publicação só
no feed, com aviso (`OFFICIAL_PUBLICATION`) e RSS (`noticias/cclasstrib.xml`), e aparece na aba
Notícias. A leitura fica em `cclasstrib.json`. É automática: vale a tabela oficial.

A página **Agenda** (`/agenda/`) põe em ordem de data o que vai mudar em cada documento: a
homologação e a produção das Notas Técnicas, lidas da tabela "Histórico de atualizações" do PDF
da versão mais nova de cada NT dos últimos dois anos. Uma NT cuja tabela não deu para ler
aparece como "sem data lida", sem data deduzida. O portal às vezes adia uma NT por aviso, sem
publicar o PDF de novo: quando um aviso posterior do SVRS cita a NT, ele aparece ao lado da data,
com o link. A primeira carga leva algumas horas, de até 8 PDFs por hora.

A página **BP-e** (`/bpe/`) junta o que é do Bilhete de Passagem: o status por autorizador, as
publicações e o histórico de falhas. Além das fontes acima, o feed lê os avisos, as
notícias e os pacotes de schemas do [portal do BP-e no SVRS](https://dfe-portal.svrs.rs.gov.br/Bpe),
que dizem quando cada NT entra em homologação e em produção. As datas de cada NT vêm da tabela
"Histórico de atualizações" do próprio PDF, lido uma vez só por NT (`rollout` no `news.json`),
com o texto como a NT o escreve ("14/12/2026", "Implementação futura"). Do mesmo PDF saem o que a NT muda, os eventos e as rejeições
que ela cita (`note`), e em que ela mexe: evento, campos do XML, validação, imposto ou valor. O feed
lê também os avisos do SVRS publicados na página do CT-e que citam o BP-e, onde saem paradas que
pegam os dois, e os atos conjuntos da Receita e do Comitê Gestor do IBS, com as datas em que a emissão
passa a ser obrigatória (`deadlines`).

Os PDFs das Notas Técnicas abrem num leitor dentro da própria página, com o botão de baixar
direto da fonte ao lado. Os do portal do CT-e passam pela rota `/pdf` do Worker. Os do portal
da NF-e não: o certificado dele vem de uma raiz (ISRG Root YR) que o Cloudflare ainda não
reconhece. Para esses, a mesma coleta guarda uma cópia dos 40 mais recentes em `data/pdf/`, e
o leitor abre a cópia.

## Status por estado

Cada UF tem uma página com o status ao vivo dos oito documentos, quem autoriza
cada um (a própria SEFAZ, o SVRS ou o SVAN) e o que fazer quando a SEFAZ cai.

<!-- uf-pages:start, gerado de packages/catalog; atualize com `pnpm --filter @monitor-sefaz/web readme` -->

| Norte                                                              | Nordeste                                                                     | Sudeste                                                                 | Sul                                                                        | Centro-Oeste                                                                |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Acre](https://felipesauer.github.io/monitor-sefaz/sefaz-ac/)      | [Alagoas](https://felipesauer.github.io/monitor-sefaz/sefaz-al/)             | [Espírito Santo](https://felipesauer.github.io/monitor-sefaz/sefaz-es/) | [Paraná](https://felipesauer.github.io/monitor-sefaz/sefaz-pr/)            | [Distrito Federal](https://felipesauer.github.io/monitor-sefaz/sefaz-df/)   |
| [Amapá](https://felipesauer.github.io/monitor-sefaz/sefaz-ap/)     | [Bahia](https://felipesauer.github.io/monitor-sefaz/sefaz-ba/)               | [Minas Gerais](https://felipesauer.github.io/monitor-sefaz/sefaz-mg/)   | [Rio Grande do Sul](https://felipesauer.github.io/monitor-sefaz/sefaz-rs/) | [Goiás](https://felipesauer.github.io/monitor-sefaz/sefaz-go/)              |
| [Amazonas](https://felipesauer.github.io/monitor-sefaz/sefaz-am/)  | [Ceará](https://felipesauer.github.io/monitor-sefaz/sefaz-ce/)               | [Rio de Janeiro](https://felipesauer.github.io/monitor-sefaz/sefaz-rj/) | [Santa Catarina](https://felipesauer.github.io/monitor-sefaz/sefaz-sc/)    | [Mato Grosso](https://felipesauer.github.io/monitor-sefaz/sefaz-mt/)        |
| [Pará](https://felipesauer.github.io/monitor-sefaz/sefaz-pa/)      | [Maranhão](https://felipesauer.github.io/monitor-sefaz/sefaz-ma/)            | [São Paulo](https://felipesauer.github.io/monitor-sefaz/sefaz-sp/)      |                                                                            | [Mato Grosso do Sul](https://felipesauer.github.io/monitor-sefaz/sefaz-ms/) |
| [Rondônia](https://felipesauer.github.io/monitor-sefaz/sefaz-ro/)  | [Paraíba](https://felipesauer.github.io/monitor-sefaz/sefaz-pb/)             |                                                                         |                                                                            |                                                                             |
| [Roraima](https://felipesauer.github.io/monitor-sefaz/sefaz-rr/)   | [Pernambuco](https://felipesauer.github.io/monitor-sefaz/sefaz-pe/)          |                                                                         |                                                                            |                                                                             |
| [Tocantins](https://felipesauer.github.io/monitor-sefaz/sefaz-to/) | [Piauí](https://felipesauer.github.io/monitor-sefaz/sefaz-pi/)               |                                                                         |                                                                            |                                                                             |
|                                                                    | [Rio Grande do Norte](https://felipesauer.github.io/monitor-sefaz/sefaz-rn/) |                                                                         |                                                                            |                                                                             |
|                                                                    | [Sergipe](https://felipesauer.github.io/monitor-sefaz/sefaz-se/)             |                                                                         |                                                                            |                                                                             |

<!-- uf-pages:end -->

## Como obtém os dados

O modo padrão **não exige certificado digital**. O monitor cruza fontes públicas
por consenso, com precedência para as oficiais:

1. **SVRS**: portal de disponibilidade do SVRS (oficial).
2. **Receita**: página de disponibilidade da NF-e/CT-e (oficial).
3. **SEFA-PR**: API pública do [Monitor Nacional DF-e](https://monitornacionaldfe.com.br/)
   (oficial), só para os autorizadores próprios do BP-e e da NF3e, que não têm outra fonte.
4. **SEFAZ-MS**: [página de disponibilidade](https://disponibilidade.sefaz.ms.gov.br/) da
   SEFAZ-MS (oficial), só para os documentos de MS com autorizador próprio.
5. **IntegraNotas**: API pública (não-oficial), mais completa.

A coleta faz duas requisições por rodada à API da SEFA-PR, sem novas tentativas, e para de
chamá-la quando ela recusa por limite (HTTP 429), até o prazo que ela informa, ou por 30
minutos depois de 4 falhas seguidas. Nesse intervalo, os serviços dela ficam sem leitura.
Da SEFAZ-MS é uma requisição por rodada, com uma nova tentativa só se a primeira falhar.

As fontes oficiais decidem o estado de cada serviço; o IntegraNotas preenche
as UFs e documentos que elas não publicam. Uma fonte que falha não derruba as demais,
e há um **piso de cobertura (75%)** abaixo do qual a coleta é considerada degradada e
não é publicada, evitando exibir "tudo no ar" por engano.

### Documentos × fontes

Quem decide o estado de cada documento. "n/a" é sem fonte pública: o serviço aparece como
**Sem dados**, ou só no modo `soap`.

| Documento | SVRS (oficial)                      | Receita (oficial)                   | SEFA-PR (oficial)   | SEFAZ-MS (oficial) | IntegraNotas (não oficial) | Detalhe por operação no painel |
| --------- | ----------------------------------- | ----------------------------------- | ------------------- | ------------------ | -------------------------- | ------------------------------ |
| NF-e      | SVRS e RS                           | 14 autorizadores, com SVC-AN/SVC-RS | n/a                 | MS                 | 27 UFs                     | Sim, produção e homologação    |
| NFC-e     | SVRS e RS (página da própria NFC-e) | 7 autorizadores, pela linha da NF-e | n/a                 | MS                 | 27 UFs                     | Só SVRS e RS                   |
| CT-e      | SVRS                                | 8 autorizadores, com SVSP           | n/a                 | MS                 | 27 UFs                     | Sim, produção e homologação    |
| MDF-e     | SVRS (27 UFs)                       | derivado da linha do SVRS           | n/a                 | n/a                | 27 UFs                     | Sim (SVRS)                     |
| DC-e      | página do MDF-e no SVRS             | derivado da linha do SVRS           | n/a                 | n/a                | 27 UFs                     | Não                            |
| BP-e      | SVRS (22 UFs)                       | n/a                                 | MG, MS, MT, PR e SP | MS                 | n/a                        | Só SVRS                        |
| NFCom     | SVRS (24 UFs)                       | n/a                                 | n/a                 | MS                 | 27 UFs                     | Só SVRS                        |
| NF3e      | SVRS (23 UFs)                       | n/a                                 | MG e PR             | MS                 | n/a                        | Só SVRS                        |

Além do estado por UF, cada coleta publica o **detalhe por serviço** em
`details.json`: as operações de cada autorizador (autorização, consulta, eventos,
status…) como o SVRS e a Receita as publicam, em produção e, para NF-e e CT-e, em
homologação. No CT-e, a Receita mostra ali também a recepção do CT-e OS e da GTV-e,
que não têm consulta de status própria. O detalhe é lido das mesmas páginas que a
coleta já baixa; só as duas páginas de homologação são buscadas a mais. Quando o portal
nacional está lento e a página de um autorizador não carrega, ele fica com a última
leitura por até 30 minutos (`readAt` no `details.json`), e o painel diz o horário dela.
No painel de cada serviço, a seção **Serviços do autorizador** mostra essas operações
do autorizador da UF, da contingência SVC que também a atende e, recolhida, da
homologação. Quando o SVRS e a Receita publicam o mesmo autorizador, vale o SVRS, como
no consenso. Fica sem a seção o serviço que não tem página própria de operações: a DC-e,
a NFC-e fora do SVRS e o BP-e dos autorizadores próprios.

Cada coleta mede a **cobertura por fonte** e marca quando uma fonte oficial fica
degradada (cobertura abaixo do piso), o sinal que distingue "a fonte parou de
responder / mudou o HTML" de "o serviço da SEFAZ caiu".

A consulta SOAP direta aos webservices (modo `soap`) fornece dados mais ricos, mas
exige saída de rede e, em vários autorizadores, um certificado A1 (mTLS). É
opcional e desativada por padrão.

## Limitações

- **O cStat do SVRS não é o da consulta de status.** O SVRS publica, para cada
  webservice, o código que a sonda dele recebeu, e o estado vem da cor do ícone. Com tudo
  no ar, o "WS Status" aparece com 410 (NF-e do SVRS), 252 (MDF-e), 239 (BP-e) ou 107 (RS
  e CT-e). O `cStat` da API, nos serviços cuja fonte é o SVRS, é esse código; na Receita
  e no IntegraNotas, que não publicam código, ele é derivado do estado (107/108/109).
- **DC-e por procuração.** A DC-e não tem página de disponibilidade própria: o estado é o
  do SVRS na página do MDF-e (mesma infraestrutura), não uma medição da DC-e.
- **NFC-e dos autorizadores próprios pela linha da NF-e.** A página da Receita só publica a
  NF-e: a NFC-e de AM, GO, MG, MS, MT, PR e SP leva o estado da NF-e do mesmo autorizador
  (mesma infraestrutura), não uma medição da NFC-e.
- **BP-e e NF3e dos autorizadores próprios pela SEFA-PR.** O BP-e de MG, MS, MT, PR e SP e a
  NF3e de MG e PR não têm página própria de disponibilidade: o estado e o cStat são os da
  consulta de status que a SEFA-PR faz a cada minuto. Leitura com mais de 15 minutos não vale.
- **Documentos de MS pela SEFAZ-MS.** A página da SEFAZ-MS publica a cor (verde, amarelo ou
  vermelho) da consulta de status que ela faz a cada minuto, sem o código: o cStat é derivado do
  estado. Amarelo é a primeira resposta negativa e vira instável; vermelho, negativas seguidas.
  Ela só decide onde as fontes acima não leem: hoje, a NF3e e a NFCom de MS.
- **Autorizador próprio sem fonte pública.** A NF3e de MT não tem página oficial nem
  IntegraNotas, e a SEFA-PR a publica no SVRS, e não no autorizador do estado: ela fica fora da coleta padrão (o mapa
  a mostra como **Sem leitura**) e só é lida no modo `soap`, que exige certificado A1. Na
  página da UF, quando o servidor dele responde à conexão de teste feita de São Paulo, o card
  diz **Servidor responde**: o servidor está acessível, mas isso não confirma que esteja
  autorizando notas.
- **Tempo do servidor não é o tempo de autorizar uma nota.** Desde 15/12/2026, a cada
  coleta o collector abre uma conexão com o webservice de cada autorizador (o endereço do
  catálogo) e mede o handshake TLS, da conexão aberta até o servidor responder; nenhum dado é
  enviado, e o DNS e as novas tentativas de conexão TCP ficam de fora. O site mostra a **mediana da última hora** desse host
  (`latencyKind: "server"`), então UFs no mesmo autorizador (SVRS, SVAN) mostram o mesmo
  número. A medição sai dos servidores do GitHub Actions, fora do Brasil, e não inclui o
  processamento do serviço, que exigiria certificado A1. Quando o servidor não responde na
  coleta, fica o tempo de baixar a página da fonte (`latencyKind: "source"`), igual para as
  UFs de um documento; antes de 15/12/2026 o histórico só tem essa medida. Quando o servidor
  responde ao Worker de teste perto de São Paulo, o card mostra essa medida no lugar
  (`latencyFrom: "sao-paulo"`): da conexão aberta até a primeira resposta a um ClientHello
  de TLS, mediana da última hora, guardada em `brazil-latency-window.json`. O Worker
  desiste de um servidor que não abre a conexão em 3 s e mede de novo, uma vez, os que
  esgotaram o prazo. A medida dos EUA
  fica para os servidores que recusam a Cloudflare e para a comparação na página da UF, que
  também desenha as últimas 24 h de São Paulo de cada documento (mediana de cada 15 minutos).
  Servidores que aceitam a conexão mas não respondem ao ClientHello ganham um número
  estimado pelo tempo da conexão, na proporção que os outros mostraram na mesma rodada, e
  aparecem marcados como estimados (`estimated` no `brazil-latency.json`). Antes da
  estimativa, a coleta pede esses servidores (os que recusam a Cloudflare) a uma sonda da
  rede aberta [Globalping](https://globalping.io) no Brasil: um HEAD em HTTPS, da conexão
  ao fim do handshake TLS, no máximo 12 servidores por rodada, dentro do limite gratuito
  sem conta (`GLOBALPING_TOKEN` é opcional e sobe o limite; `GLOBALPING=off` desliga, aqui e
  na conferência da NFS-e Nacional, que gasta no máximo mais 4 testes por rodada).
  Quando faltam mais de 12, a sonda mede em rodízio, começando pelos medidos há mais
  tempo, e cada medida vale por 30 minutos (`globalping-memory.json`).
  Esses aparecem marcados como Globalping (`globalping` no `brazil-latency.json`). Os
  servidores que pedem certificado de cliente (os do AM, GO e MT, e às vezes o MG e o PR)
  cortam o TLS da sonda; para eles a sonda faz um ping TCP na porta 443, só a conexão, e o
  número sai estimado por ela, marcado como estimado e Globalping. Depois de um dia só no
  ping TCP, a sonda tenta o HTTPS de novo.
- **Cadência.** O Worker pede uma coleta a cada 5 minutos, mas o Actions não garante
  nenhuma: uma rodada pode atrasar ou falhar, e uma instabilidade mais curta que o
  intervalo pode não aparecer no histórico.
- **Manutenção do SVRS.** O SVRS tem janela de manutenção programada aos domingos, das 7h
  às 9h (horário de Brasília); o painel avisa, e quedas nesse intervalo são esperadas. Nem
  todo domingo tem parada: de hora em hora a coleta lê o quadro "Janela de Manutenção" e os
  avisos do [portal do SVRS](https://dfe-portal.svrs.rs.gov.br) e grava o `maintenance.json`.
  Se o quadro diz que não há manutenção, o painel diz isso, com a hora da leitura. Um aviso
  com data vira uma faixa no site; sem uma data clara, aparece só o título com o link. A
  manutenção também sai como calendário para assinar (veja [Feed RSS e selos](#feed-rss-e-selos)).
- **Histórico.** O histórico de 72h vem do KV do Worker, com cada mudança de estado e a
  latência agregada por hora. Se o Worker cair, o painel usa o `history.json` estático: 7 dias, com todas as
  leituras da última hora e, antes dela, um ponto por hora (o pior estado da hora). Os minigráficos leem a versão
  compacta dele, `history-compact.json`, com as mesmas 72h e o mesmo formato do Worker. Nos
  gráficos de um ponto por hora, cada ponto leva o pior estado da hora; a disponibilidade sai
  da leitura de cada instante.
- **Homologação só da Receita.** O detalhe de homologação existe para NF-e e CT-e, lido
  das páginas `hom.*` da Receita; o monitor não lê homologação no SVRS.
- **NFS-e sem status oficial.** O padrão nacional da NFS-e não tem consulta de status nem
  página de disponibilidade: o monitor mede se as APIs respondem, não o que elas dizem.

## Notificações

Opcionalmente, o monitor alerta quando o estado muda. Cada canal só é ativado
quando suas variáveis de ambiente existem; **sem nenhuma configuração, a
notificação fica desligada** e o pipeline segue idêntico.

Eventos:

| Evento                                       | Quando dispara                                             |
| -------------------------------------------- | ---------------------------------------------------------- |
| `SERVICE_DOWN` / `SERVICE_RECOVERED`         | Um serviço caiu ou ficou lento / voltou ao normal.         |
| `CONTINGENCY_ENTERED` / `CONTINGENCY_EXITED` | Entrou / saiu de contingência (SVC).                       |
| `TECHNICAL_NOTE`                             | Nova Nota Técnica publicada, com o documento.              |
| `TECHNICAL_NOTE_REMINDER`                    | Faltam 7 dias ou 1 dia para uma data de Nota Técnica.      |
| `OFFICIAL_PUBLICATION`                       | Ajuste SINIEF, Informe Técnico ou mudança no cClassTrib.   |
| `SOURCE_DEGRADED` / `SOURCE_RECOVERED`       | Uma fonte oficial ficou degradada (drift) / voltou.        |
| `DAILY_DIGEST`                               | Resumo diário de saúde (opcional, por hora configurável).  |
| `COLLECTION_STALE`                           | A coleta parou: nenhuma rodada nova há 30 min ou mais.     |
| `COLLECTION_RECOVERED`                       | A coleta voltou depois de parar.                           |
| `BRAZIL_PROBE_STALE`                         | A medida de latência de São Paulo parou há 30 min ou mais. |
| `BRAZIL_PROBE_RECOVERED`                     | A medida de São Paulo voltou depois de parar.              |
| `NFSE_DOWN` / `NFSE_RECOVERED`               | A Sefin Nacional ou o ADN da NFS-e caiu / voltou.          |
| `MAINTENANCE_ANNOUNCED`                      | O SVRS anunciou uma parada com data.                       |
| `MAINTENANCE_CHANGED`                        | Uma parada anunciada mudou de horário ou foi cancelada.    |

Canais: **Discord**, **Slack**, **Telegram**, **Microsoft Teams**, **Google Chat**,
**ntfy** (push no celular, sem conta) e **webhook genérico** (recebe o evento como JSON cru; com `NOTIFY_WEBHOOK_SECRET`, cada envio
leva uma assinatura HMAC-SHA256 que o receptor confere, veja o
[README do notifier](packages/notifier/README.md#assinatura-do-webhook)). As variáveis
(`NOTIFY_DISCORD_WEBHOOK_URL`, `NOTIFY_SLACK_WEBHOOK_URL`, `NOTIFY_TELEGRAM_BOT_TOKEN` +
`NOTIFY_TELEGRAM_CHAT_ID`, `NOTIFY_TEAMS_WEBHOOK_URL`, `NOTIFY_GOOGLE_CHAT_WEBHOOK_URL`,
`NOTIFY_NTFY_URL`, `NOTIFY_NTFY_TOKEN`, `NOTIFY_WEBHOOK_URL`, `NOTIFY_WEBHOOK_SECRET`, `NOTIFY_EVENTS`, `NOTIFY_UFS`,
`NOTIFY_DOCUMENTS`, `NOTIFY_DIGEST_HOUR`) estão
documentadas em
[`.env.example`](.env.example). A `NOTIFY_DIGEST_HOUR` é a hora UTC do resumo diário, que
sai uma vez por dia.

A coleta do GitHub Actions, com o Worker, manda todos os eventos da tabela. O
[self-host](#deploy) (API) usa os mesmos canais e manda só os que saem da coleta dele:

- `SERVICE_DOWN`, `SERVICE_RECOVERED`, `CONTINGENCY_ENTERED` e `CONTINGENCY_EXITED`;
- `DAILY_DIGEST`, com a `NOTIFY_DIGEST_HOUR` definida;
- `COLLECTION_STALE`, quando nenhuma rodada é gravada por 30 minutos (fonte bloqueada, portal
  que mudou, certificado recusado, Redis recusando escrita), e de novo a cada 6 horas enquanto seguir assim. Quem
  avisa é a própria API: se o contêiner ou o servidor parar, nada sai. Reiniciar a API recomeça
  a contagem;
- `COLLECTION_RECOVERED`, quando ela volta, se o aviso da parada chegou a algum canal;
- `NFSE_DOWN` e `NFSE_RECOVERED`, com a medição da NFS-e Nacional da própria instalação (veja
  [Deploy](#deploy)).

As Notas Técnicas, as outras publicações, as paradas do SVRS, a fonte degradada e a medida de São
Paulo só são lidas na coleta do Actions, e o self-host não avisa sobre elas.

Para receber só o que interessa, `NOTIFY_EVENTS` escolhe os tipos de aviso, `NOTIFY_UFS` as UFs
(`MT,MS`) e `NOTIFY_DOCUMENTS` os documentos (`NFe,CTe`), em listas separadas por vírgula. As duas
últimas valem para os avisos de um serviço: queda, volta e contingência. A `NOTIFY_DOCUMENTS` vale
também para as paradas do SVRS, que saem quando atingem um dos documentos da lista. O resumo diário
(que segue com os números do país todo), as Notas Técnicas e publicações, a coleta parada, a fonte
degradada e a NFS-e Nacional saem sempre; para esses, use `NOTIFY_EVENTS`. Um valor que não existe é ignorado,
com um aviso no log. Os avisos de Nota Técnica e de publicação levam o link do documento; no ntfy,
tocar no aviso abre a página.

Se um canal estiver fora do ar na hora, o aviso é tentado de novo nas rodadas seguintes, só nele,
por até 1 hora (3 dias, para as Notas Técnicas, as publicações e as paradas do SVRS, desde que a
parada ainda não tenha passado, e até o fim do dia, para o lembrete de Nota Técnica). O que deixa de valer nesse meio-tempo (o serviço voltou) é descartado, com registro
no log. No Actions, a fila passa de uma coleta para a outra no `notifier-state.json`, que é
publicado: ela leva só o nome do canal e o evento. No self-host, fica na memória, com uma cópia no
Redis: o aviso que um reinício interrompeu sai na primeira rodada depois dele, só nos canais que
faltavam. Se o contêiner parar entre o canal receber o aviso e a API anotar, ele pode chegar duas
vezes.

O aviso de Ajuste SINIEF e Informe Técnico (`OFFICIAL_PUBLICATION`) sai do passo do feed de
notícias, que lê o Portal da NF-e no máximo uma vez por hora: cada publicação nova vira um
aviso com o tipo, os documentos citados no título e o título. A primeira leitura só guarda
o que já existe, e uma leitura com mais de 5 novas de uma vez (um lote do CONFAZ, ou a fonte
que mudou de formato) vira um aviso só, com a contagem e os primeiros títulos; no webhook,
`payload.items` traz a lista inteira. As Notas Técnicas seguem no aviso próprio,
`TECHNICAL_NOTE`, com o mesmo resumo por documento.

O lembrete de Nota Técnica (`TECHNICAL_NOTE_REMINDER`) sai do mesmo passo, 7 dias e 1 dia antes de
cada data de homologação e de produção da [Agenda](#o-que-ele-monitora), com o nome da NT, a
versão, a data e o link do PDF. Os dias são contados no calendário de Brasília, porque as datas da
tabela são do Brasil: o lembrete de 7 dias de uma produção em 11/01 sai no dia 04/01, na primeira
coleta depois da meia-noite de Brasília, e não 168 horas antes. Só entra a data que a tabela diz
sem dúvida: a célula com duas datas ou só com o mês não gera lembrete, e da versão mais nova da NT
só conta a linha da versão atual, porque a data que só uma linha anterior traz pode ter sido
trocada. A data que uma versão nova trocou não gera mais lembrete. Se um aviso do portal mexe nas
datas da NT, o lembrete diz isso, com o título e o dia do aviso. Cada lembrete sai uma vez por
nota, ambiente, data e antecedência, mesmo com a coleta a cada 5 minutos: o que algum canal
recebeu fica anotado no `notifier-state.json`, e o canal que falhou entra na fila de nova
tentativa dos outros avisos. Para desligar, deixe `TECHNICAL_NOTE_REMINDER` fora do
`NOTIFY_EVENTS`.

Os avisos de parada do SVRS saem do passo que lê as paradas anunciadas no Portal DF-e, no máximo
uma vez por hora. Cada parada nova vira um aviso (`MAINTENANCE_ANNOUNCED`) com os documentos, o
dia, o horário em Brasília e o link do aviso; um aviso do portal com duas datas são duas paradas.
Quando a parada muda de dia ou de horário, ou sai da agenda do portal antes de acontecer
(cancelada, ou remarcada num aviso sem data clara), sai um `MAINTENANCE_CHANGED`, com o horário
antigo. A primeira leitura só guarda a agenda, sem avisar, e o mesmo vale para a página de um
documento lida pela primeira vez. Mais de 8 mudanças de uma vez viram um aviso só, com a contagem
e os primeiros títulos. Uma parada que já passou não gera aviso nenhum.

O aviso de fonte degradada (`SOURCE_DEGRADED`) sai uma vez, quando a fonte oficial passa 6
coletas seguidas (meia hora) abaixo do piso de cobertura, e se repete a cada 6 horas enquanto ela seguir assim; quando
ela volta, sai um `SOURCE_RECOVERED`.

O aviso de coleta parada sai do Worker, que roda a cada 5 minutos com
regularidade (o cron do Actions não garante isso). Quando a última rodada no KV
passa de 30 minutos, ele manda `COLLECTION_STALE` uma vez e repete a cada 6 horas
enquanto a coleta seguir parada. Se nenhum canal e nem a issue abaixo receberem o aviso, ele
tenta de novo a cada 5 minutos, até entregar; o painel também passa a mostrar que os status
podem estar desatualizados. Quando a coleta volta, ela mesma manda `COLLECTION_RECOVERED`, com o
tempo que ficou parada. No momento de cada aviso de parada, o Worker pede ao Actions o
`collection-stalled.yml`, que abre uma issue com o rótulo `coleta-parada`, atribuída
ao dono do repositório, e comenta nela a cada novo aviso. Assim o aviso chega
por e-mail do GitHub mesmo sem nenhum canal configurado. A issue diz onde olhar
(token do despachante ou do KV vencido) e o `collect.yml` a fecha sozinho na
primeira rodada boa. Se o próprio token do despachante venceu, o Worker não
consegue pedir nada; para esse caso o `collection-stalled.yml` também roda pelo cron
do Actions a cada 3 horas, lê a idade da rodada no Worker (ou a hora da última
coleta boa, se o Worker não responder) e abre a issue.

Uma fonte de notícias que passa mais de um dia sem ser lida também abre uma issue, com o rótulo
`fonte-parada`, que diz qual é, desde quando e o motivo. O `collect.yml` a atualiza quando outra fonte
para ou volta, e a fecha quando todas voltam. Falha de poucas rodadas não gera nada.

O aviso de medida de São Paulo parada (`BRAZIL_PROBE_STALE`) sai da coleta, pelos mesmos canais, com a mesma cadência;
quando ela volta, sai um `BRAZIL_PROBE_RECOVERED`. A página da UF também diz desde quando a medida não chega. Para o Worker usar
os mesmos canais, grave as variáveis dele como secrets:

    pnpm --filter @monitor-sefaz/worker exec wrangler secret put NOTIFY_DISCORD_WEBHOOK_URL

Sem nenhum `NOTIFY_*` no Worker, o aviso fica no log dele e na issue.

Os avisos da NFS-e Nacional (`NFSE_DOWN` e `NFSE_RECOVERED`) valem para as duas APIs de
produção, a Sefin Nacional e o ADN; a produção restrita é de testes e fica de fora. A queda
só conta depois de duas rodadas seguidas fora do ar (uns 10 minutos), porque uma rodada
sozinha costuma ser a rede de quem mede; uma rodada sem leitura não abre nem encerra uma
queda. O aviso diz desde quando está fora, e a volta diz
quanto tempo durou. As mesmas quedas entram no RSS de ocorrências (`feed.xml`) e num RSS só
delas (`nfse-nacional/feed.xml`), e a página da NFS-e Nacional tem o botão de aviso no
navegador.

### Canal público no Telegram

Para quem quer só receber os avisos, sem rodar nada, o jeito mais simples é um canal
público no Telegram alimentado pela coleta:

1. No Telegram, crie um **canal público** (por exemplo `@monitorsefaz`).
2. Fale com o [@BotFather](https://t.me/BotFather), crie um bot com `/newbot` e guarde o token.
3. Adicione o bot ao canal como **administrador**, com permissão de publicar mensagens.
4. Grave os secrets no repositório (Settings → Secrets and variables → Actions):
   `NOTIFY_TELEGRAM_BOT_TOKEN` com o token e `NOTIFY_TELEGRAM_CHAT_ID` com o nome do canal,
   com `@` (num canal público o Bot API aceita o nome no lugar do id numérico).
5. Para o aviso de coleta parada chegar ao mesmo canal, grave os dois também no Worker:

       pnpm --filter @monitor-sefaz/worker exec wrangler secret put NOTIFY_TELEGRAM_BOT_TOKEN
       pnpm --filter @monitor-sefaz/worker exec wrangler secret put NOTIFY_TELEGRAM_CHAT_ID

6. Opcional: limite o que vai para o canal com a variável do repositório `NOTIFY_EVENTS` (por exemplo
   `SERVICE_DOWN,SERVICE_RECOVERED,CONTINGENCY_ENTERED,CONTINGENCY_EXITED,COLLECTION_STALE,COLLECTION_RECOVERED`),
   `NOTIFY_UFS` e `NOTIFY_DOCUMENTS`,
   e ligue o resumo diário com `NOTIFY_DIGEST_HOUR`.

O mesmo vale para um canal no Discord: crie um webhook no canal (Configurações do canal →
Integrações → Webhooks) e grave a URL em `NOTIFY_DISCORD_WEBHOOK_URL`, no repositório e no
Worker.

### Avisos no navegador

Cada página de UF tem o botão **Ativar avisos**: o navegador passa a mostrar uma
notificação quando a SEFAZ daquele estado cai, fica instável, volta ou entra e sai
de contingência, mesmo com o site fechado. Dá para ligar quantas UFs quiser, e o
mesmo botão desliga. No iPhone, só funciona com o site adicionado à Tela de Início.

O mesmo aviso existe para a NFS-e Nacional (na página dela, quando a Sefin Nacional ou o
ADN cai ou volta) e para Nota Técnica nova (na aba Notícias, quando a coleta acha uma NT
que ainda não tinha visto). O BP-e tem dois: as falhas em
qualquer UF e as Notas Técnicas só dele. O botão **Receber alertas** do cabeçalho deixa
escolher o tema, os assuntos e onde receber: no navegador (a assinatura guarda as UFs e as
chaves `NFSE`, `NT`, `BPE` e `BPE_NT`) ou no Slack, com o comando `/feed subscribe` do app RSS
pronto para copiar (veja [Feed RSS e selos](#feed-rss-e-selos)).

Por dentro é Web Push. O navegador manda a assinatura ao Worker
(`POST /push/subscribe`, com as UFs), que a guarda no KV, uma chave por
assinatura, com limite por IP e um limite de cadastros por dia. Quem entrega é a
coleta do Actions, no passo "Avisos no navegador", e só lê as assinaturas quando
houve mudança: cifrar e assinar cada aviso não cabe nos 10 ms de CPU do Worker
Free. Assinatura que o serviço de push dá como vencida é apagada, e a que passa
180 dias sem o navegador reenviar sai sozinha. Leitura com falha (`ERROR`) não
vira aviso.

As chaves VAPID não precisam de configuração: na primeira coleta o passo
"Avisos no navegador" gera o par e guarda no KV (`push:vapid`), e o site busca a
chave pública no Worker (`GET /push/key`). Basta o site ter `WORKER_URL`. A
entrega usa o mesmo `CLOUDFLARE_KV_TOKEN` da gravação da rodada.

Quem preferir as próprias chaves pode gravá-las no repositório
(`VAPID_PUBLIC_KEY` como variável e `VAPID_PRIVATE_KEY` como secret); elas valem
antes das do KV. Trocar de par invalida as assinaturas que já existem.

## Feed RSS e selos

Cada coleta publica, junto com o site:

- **`feed.xml`**: RSS das ocorrências dos últimos 7 dias (quedas, instabilidades e
  normalizações), uma entrada por autorizador e documento, tiradas do `incidents.json`: o
  identificador de cada uma é o começo dela e não muda até ela sair do feed. Serve para acompanhar num leitor
  de RSS ou ligar a um canal do Slack ou do Teams. Endereço:
  [felipesauer.github.io/monitor-sefaz/feed.xml](https://felipesauer.github.io/monitor-sefaz/feed.xml).
  Cada UF tem também o seu, só com as ocorrências que a atingiram, no caminho da página
  dela: [sefaz-mt/feed.xml](https://felipesauer.github.io/monitor-sefaz/sefaz-mt/feed.xml),
  `sefaz-sp/feed.xml` e assim por diante.
- **`relatorios/feed.xml`**: um item por relatório mensal, no dia 1º de cada mês. O feed
  geral também anuncia o relatório nos 7 dias depois que ele sai.
- **`nfse-nacional/feed.xml`**: as quedas da Sefin Nacional e do ADN da NFS-e Nacional nos
  últimos 7 dias, para quem emite NFS-e. As mesmas quedas também entram no `feed.xml` geral.
- **RSS por assunto**: o BP-e tem `bpe/feed.xml` (tudo) e um por assunto, `bpe/falhas.xml`,
  `bpe/producao.xml` (a data de cada NT, quando ela muda e quando chega), `bpe/reforma.xml` e
  `bpe/publicacoes.xml`. As Notas Técnicas de todos os documentos saem em
  `noticias/notas-tecnicas.xml`. Num canal do Slack com o app RSS:

      /feed subscribe https://felipesauer.github.io/monitor-sefaz/bpe/producao.xml

- **Agenda das Notas Técnicas**: `agenda/feed.xml` avisa quando uma data de homologação ou
  produção é marcada ou muda, e no dia em que ela chega. O calendário para assinar é
  [felipesauer.github.io/monitor-sefaz/agenda/agenda.ics](https://felipesauer.github.io/monitor-sefaz/agenda/agenda.ics),
  com um evento de dia inteiro por data.
- **Selos de status** no formato _endpoint_ do [shields.io](https://shields.io/badges/endpoint-badge):
  `badges/<uf>.json` com o pior estado da UF, `badges/<documento>-<uf>.json` por serviço e
  `badges/nfse.json` para a NFS-e Nacional.
  Para pôr no README do seu projeto:

      ![SEFAZ-SP](https://img.shields.io/endpoint?url=https://felipesauer.github.io/monitor-sefaz/badges/sp.json)
      ![NF-e SP](https://img.shields.io/endpoint?url=https://felipesauer.github.io/monitor-sefaz/badges/nfe-sp.json)

  São arquivos que cada coleta regrava: se a coleta parar, eles seguem com o último estado.

  O Worker também desenha o selo por conta própria, em SVG, sem passar pelo shields.io:
  `/api/v1/badge/<UF>.svg` com o pior estado da UF e `/api/v1/badge/<documento>/<UF>.svg`
  por documento (`NFe`, `NFCe`, `CTe`, `MDFe`…, maiúsculas ou minúsculas). Ele lê a
  última rodada do KV e fica em cache por 5 minutos. Com a coleta parada há mais de 20
  minutos, o selo fica cinza e diz "desatualizado". Com a URL do Worker em `$API`:

      ![SEFAZ-MT]($API/api/v1/badge/MT.svg)
      ![NF-e MT]($API/api/v1/badge/NFe/MT.svg)
      ![NFS-e Nacional]($API/api/v1/badge/nfse.svg)

  O self-host serve os dois primeiros no próprio endereço (`http://localhost:3333/api/v1/badge/MT.svg`),
  com a leitura dele. O da NFS-e ainda só existe na API pública: o self-host mede a NFS-e, mas
  não desenha o selo dela.

- **Quadro para sistemas** (`embed.html`): um quadro pequeno com o estado de cada documento
  de uma UF, para pôr num ERP ou emissor de notas. Se atualiza sozinho a cada 5 minutos;
  `doc=nfe,cte` deixa só os documentos pedidos, e `tema=escuro` troca as cores. Para a NFS-e
  Nacional, o endereço é `embed.html?doc=nfse`, sem a UF:

      <iframe src="https://felipesauer.github.io/monitor-sefaz/embed.html?uf=MT"
              width="320" height="390" style="border:0" title="Status da SEFAZ-MT"></iframe>

- **Calendário da manutenção do SVRS** (`data/manutencao-svrs.ics`): um evento semanal,
  domingo das 7h às 9h (Brasília), a janela em que o SVRS faz as paradas programadas, e um
  evento para cada parada anunciada com data. O domingo sem manutenção, segundo o portal, sai
  da série na sexta à noite. Não marca o horário como ocupado. Para assinar, use o endereço
  [felipesauer.github.io/monitor-sefaz/data/manutencao-svrs.ics](https://felipesauer.github.io/monitor-sefaz/data/manutencao-svrs.ics): no Google Agenda,
  em Outras agendas, "Do URL"; no Outlook, em Adicionar calendário, "Assinar da Web"; no
  Apple Calendário, em Arquivo, "Nova Assinatura de Calendário".
- **No terminal** ([`@monitor-sefaz/cli`](packages/cli)): o estado de uma UF, ou a lista
  das UFs com algum serviço fora do normal. O código de saída (0 ok, 2 com problema, sem
  leitura ou com leitura de mais de 20 minutos) serve para scripts e rotinas de emissão. O
  `watch` repete a leitura sozinho e sai com 2 quando o documento cai, ou, com `--until-ok`,
  espera ele voltar:

      npx @monitor-sefaz/cli status MT
      npx @monitor-sefaz/cli watch MT --doc nfe

  Com `--json`, o `watch` escreve um JSON por linha a cada mudança. O `agenda` lista as paradas anunciadas do
  SVRS e as próximas datas das Notas Técnicas. O `uptime` diz quanto cada serviço ficou no ar num mês
  ou nos últimos dias, com a mesma conta do relatório do site: `uptime SP --doc nfe --month 2026-12`.

## O site

Cada aba abre com uma faixa escura no topo: o caminho de volta ao painel ("Painel / Ocorrências"), o
título e, quando a aba tem, uma faixa de números sem caixas, cada um com o seu contexto embaixo:
em contingência agora (e quantos entraram nos últimos 7 dias), quantas ocorrências comparado com
o mesmo período anterior, em quanto tempo a metade voltou, o estado mais e o menos disponível do
mês com as quedas, e a média dos estados com a linha dia a dia e a comparação com o mês anterior.
Na home, a faixa mostra as últimas 24 horas hora a hora, quantos serviços tiveram queda ou instabilidade nessas 24 horas, a
disponibilidade de hoje contra a de ontem, o tempo de acesso hora a hora com a média de 7 dias e,
em "Com problema agora", "Nenhum" em verde ou os estados com link. No
cabeçalho, a busca leva direto à página de um estado pelo nome ou pela sigla (a tecla `/` põe o
cursor nela).

No rodapé de todas as páginas ficam as fontes oficiais, uma por documento: as páginas de
disponibilidade do SVRS (NF-e, NFC-e, CT-e, MDF-e e DC-e, BP-e, NFCom e NF3e) e os portais
nacionais da Receita (NF-e e CT-e), com o IntegraNotas marcado como não oficial. Ao lado, os
acessos para quem integra: a API pública (OpenAPI), o servidor MCP, o RSS das ocorrências e o
código.

- **Aba Contingência** (`/contingencia/`): um cartão por estado em contingência agora, com os
  documentos, o ambiente que está autorizando e desde quando; um cartão por SVC da NF-e (SVC-AN
  e SVC-RS) e do CT-e (SVC-RS e SVC-SP), com o estado de cada um e as bandeiras dos estados que
  vão para ele; o passo a
  passo antes de entrar em contingência; a tabela do estado de cada documento em cada UF; e um
  cartão por documento com as modalidades de contingência. Filtra por documento e por estado.
- **Aba Ocorrências** (`/ocorrencias/`): cada queda ou instabilidade dos últimos 90 dias, com
  início, fim e duração (com a data quando começou em outro dia), filtrável por estado, documento, tipo (fora do ar ou instável) e
  período (7, 30 ou 90 dias), com a média de tempo até voltar, o estado com mais ocorrências,
  um gráfico por dia e o botão **Baixar CSV** com o que o filtro mostra. Sai do
  `incidents.json`, que a coleta mantém a cada rodada; a página de cada estado mostra as 10
  últimas. **Ver registro** abre a ocorrência num endereço só dela (`/ocorrencia/#…`), com serviço,
  estado, início, fim, duração, fonte e a hora da leitura, e uma versão para imprimir ou salvar em
  PDF. O link vale enquanto a ocorrência estiver nos 90 dias, e o registro não é documento oficial.
- **Aba Disponibilidade** (`/disponibilidade/`): o ranking das 27 UFs no mês, da mais
  disponível para a menos, no geral e na NF-e, NFC-e, CT-e e MDF-e, com quantas quedas cada
  UF teve e o tempo médio até voltar, e os últimos 6 meses para escolher. Cada linha traz a
  bandeira, a posição (ouro, prata e bronze para as três primeiras) e um quadradinho por dia do
  mês na cor do dia. Ao lado, a disponibilidade de cada documento somando todos os estados e
  como a medida é feita; a barra de cada documento começa um ponto abaixo do pior valor, e a
  escala fica escrita embaixo. Embaixo, o **Horário que mais cai**: em que hora do dia (horário
  de Brasília) começaram as quedas, num gráfico de 24 colunas para o Brasil todo e numa faixa de
  24 casas por estado, mais vermelha nas horas com mais quedas. Sai do mesmo `uptime-daily.json`
  do relatório de cada estado e do `incidents.json`.
- **Aba Notícias** (`/noticias/`): Notas Técnicas, Informes Técnicos, Ajustes SINIEF e
  notícias da Receita, da Fazenda e do Comitê Gestor do IBS, com filtro por tipo e por documento (cada filtro mostra quantas
  publicações tem). A mais recente do filtro aparece em destaque; as outras vêm com o dia e o
  mês num quadro, o tipo e os documentos em selos. Ao lado, o botão de aviso no navegador de
  Nota Técnica nova, o quadro **Receba as ocorrências**
  (o RSS geral das quedas e o caminho para o RSS e os avisos de cada estado), a próxima
  manutenção do SVRS e as fontes do feed.
- **Aba Integrações** (`/integracoes/`): tudo o que leva o status para fora do site, com o
  trecho pronto para copiar. Escolhem-se o estado e o documento (ou a NFS-e Nacional) no topo, e os
  exemplos mudam juntos: o selo SVG ao vivo em Markdown e HTML, o quadro para iframe com a
  prévia e o tema escuro, o RSS do estado e o geral, os comandos do CLI, o servidor MCP remoto
  e local, os caminhos da API e os pacotes no npm.
- **Relatórios mensais** (`/relatorios/`): um relatório por mês fechado, gravado pela coleta
  no dia 1º do mês seguinte em `monthly-reports.json` e nunca recalculado (o
  `uptime-daily.json` guarda 200 dias e o `incidents.json`, 90; o relatório fica). Cada mês
  tem página própria (`/relatorios/2026-12/`, já com o conteúdo no HTML; o primeiro é o de
  dezembro de 2026, medido desde o dia 8): a disponibilidade geral e por documento, o ranking
  das UFs com a coluna de cada documento, as 10 ocorrências mais longas, a NFS-e Nacional no
  mês (quanto a Sefin e o ADN ficaram no ar e quantas quedas tiveram, a partir de dezembro de 2026) e o link para o mês anterior e o seguinte. O índice lista os meses do mais recente ao mais antigo, com o feed
  `relatorios/feed.xml`. O link fica no rodapé de todas as páginas.
- **Ambientes virtuais** ([SVRS](https://felipesauer.github.io/monitor-sefaz/svrs/),
  [SVAN](https://felipesauer.github.io/monitor-sefaz/svan/) e
  [SVSP](https://felipesauer.github.io/monitor-sefaz/svsp/)): uma página para cada autorizador que
  atende vários estados de uma vez. Mostra quais documentos e estados ele autoriza (do catalog),
  o estado de cada documento agora (o pior entre os estados dele, com quem está com problema),
  os estados em selos que levam à página de cada um, as quedas dele nos últimos 90 dias (do
  `incidents.json`) e para qual SVC vão a NF-e e o CT-e dos estados dele na contingência. Na
  página de cada estado, o autorizador da tabela leva à página dele.
- **NFS-e Nacional** (`/nfse-nacional/`): a emissão (Sefin Nacional) e a consulta (ADN) do
  Sistema Nacional da NFS-e, cada uma num cartão com o estado, o tempo de resposta, a conexão
  com TLS, o uptime de 24 horas e de 7 dias e as últimas 24 horas em faixas de 15 minutos; o
  ambiente de testes (produção restrita) vem embaixo. Abaixo da produção ficam o botão de
  aviso no navegador, que avisa quando a Sefin ou o ADN cair ou voltar, e as quedas dos
  últimos 7 dias, com o RSS delas. Depois vem o último mês fechado da Sefin e do ADN, com o
  link para o relatório do mês. A busca de municípios fica logo depois da produção e só baixa a
  lista quando é usada. O link fica no rodapé de todas as páginas.
- **Uma página por estado** (`/sefaz-sp/`, `/sefaz-mg/`…) com o status ao vivo da UF,
  quem autoriza cada documento, a contingência da NF-e e do CT-e e os estados que dividem o
  autorizador. No topo, o caminho "Painel / Estados / São Paulo", a bandeira do estado com um
  ponto da cor do momento, a mesma faixa de números (serviços no ar com as últimas 24 horas,
  tempo médio de acesso com a média de 7 dias, última queda com o documento e quanto durou, e a
  contingência da NF-e) e os botões **Copiar link do estado** e **Alertar quando o SP cair**,
  que leva aos avisos no navegador. Logo abaixo, um cartão por documento com o estado, o tempo de
  acesso, a linha das últimas leituras e a barra dos últimos 30 dias (verde com tudo no ar,
  amarelo acima de 99%, vermelho abaixo); as últimas ocorrências e o que fazer quando a SEFAZ cai
  ficam lado a lado. No fim, os outros 26 estados em botões com a bandeira, a sigla e a cor do
  momento.
- **Disponibilidade por mês** em cada página de estado: a parcela das leituras em que cada
  documento estava no ar, nos últimos 6 meses. A coleta soma um par de contadores por
  serviço e por dia em `uptime-daily.json` (200 dias de retenção, uns 4 KB por dia); na
  primeira vez, os dias anteriores vêm dos 7 dias do `history.json`.
- **Mapa do Brasil**, cada UF colorida pelo pior estado agregado e com link para a página dela.
  No cabeçalho do mapa fica o filtro por documento (Todos, NF-e, NFC-e, CT-e, MDF-e e, em
  "Mais", os outros); ao lado, a legenda e o **Atenção agora**, com os estados fora do normal
  (ou, com um estado sob o mouse, cada documento dele).
- **Por documento**, ao lado do mapa: as últimas 24 horas de cada documento em blocos de 1 hora,
  na cor do pior estado entre as UFs, e a disponibilidade do dia.
- **Ocorrências recentes**: as três mais recentes das últimas 72 horas, tiradas do
  `incidents.json`, o mesmo arquivo da aba Ocorrências (no self-host, que não o tem, do
  histórico, com a precisão de uma hora), com o link para a aba. Ao lado, **Serviços com problema**: quantos ao mesmo tempo nas 72 horas.
- **Todos os estados** em uma grade de cartões, um por UF, com a bandeira, o pior estado, um chip
  por documento, o autorizador da NF-e e o tempo médio de acesso; cada cartão abre a página do
  estado, e "Só com problema" deixa só os que precisam de atenção. Dá para trocar para os
  **cards por serviço** (a disponibilidade de 24h e um card por documento, com estado, tempo de
  acesso e _sparkline_) ou para a **lista compacta**, uma linha por estado.
- **Painel do serviço**: o estado e o que ele quer dizer, os números da janela, o histórico
  em faixas de tempo, as operações do autorizador, a contingência e quem cai junto.
- **Manutenção programada do SVRS** (a janela de domingo e as paradas anunciadas) avisada na
  tela; horários no fuso de Brasília.
- **Faixa do topo** da home com o estado do país numa frase, a hora da última leitura e quatro
  números: serviços no ar, disponibilidade, tempo médio de acesso e quantos estão com problema.
- **Navegação sem recarregar**: os links entre as abas trocam só o conteúdo, sem piscar a página,
  e enquanto os dados chegam cada bloco mostra um esqueleto no formato do que vai aparecer, em vez
  de "Carregando…". Cada página continua tendo o seu HTML pronto para quem abre o link direto.
- **Modo TV** (`/#tv`): a visão para tela de NOC, só o essencial e atualizando sozinha; e
  **tema claro/escuro**.

## Assistentes de IA (MCP)

O Claude, o ChatGPT, o Cursor e outros assistentes respondem "a SEFAZ-MT está no ar?" com os
dados do monitor pelo servidor [MCP](https://modelcontextprotocol.io/)
[`@monitor-sefaz/mcp`](packages/mcp). São nove ferramentas, todas só de leitura: o status
de uma UF (ou o que está fora do normal no Brasil), as quedas dos últimos dias, a
disponibilidade num mês ou nos últimos dias, as mudanças
previstas de cada documento com o prazo, a linha do tempo de um assunto, as notícias com busca,
a manutenção do SVRS, o estado das APIs da NFS-e Nacional e a adesão dos municípios. Quando a coleta atrasa, a resposta diz a idade dos dados, em vez de
afirmar que não houve queda.

- **Remoto**, sem instalar nada: o Worker serve o servidor em
  `https://monitor-sefaz.felipe-sauer77.workers.dev/mcp` (HTTP, sem autenticação). É o
  endereço para um conector personalizado do Claude (claude.ai e app) ou do ChatGPT (modo
  desenvolvedor). No Claude Code:

      claude mcp add --transport http monitor-sefaz https://monitor-sefaz.felipe-sauer77.workers.dev/mcp

- **Local** (stdio), para o Claude Desktop, o Cursor e afins, no arquivo de servidores MCP:

      { "mcpServers": { "monitor-sefaz": { "command": "npx", "args": ["-y", "@monitor-sefaz/mcp"] } } }

Mais exemplos no [README do pacote](packages/mcp#readme).

## API HTTP

No modo self-host, a API expõe (base `/api/v1`):

| Método | Rota                    | Retorna                                                                                         |
| ------ | ----------------------- | ----------------------------------------------------------------------------------------------- |
| GET    | `/health`               | `{ status: 'ok' }`: o processo responde, com ou sem o Redis                                     |
| GET    | `/ready`                | `{ status: 'ok' }` quando o Redis responde, 503 quando não; é a do `HEALTHCHECK` da imagem      |
| GET    | `/status`               | Snapshot atual; filtros `?document=&uf=&env=`                                                   |
| GET    | `/status/:document/:uf` | Status de um serviço específico                                                                 |
| GET    | `/summary`              | Agregado: disponibilidade, no ar, com problema, latência média, por documento e por autorizador |
| GET    | `/history`              | As 72 h de todos os serviços, no formato compacto do Worker                                     |
| GET    | `/services/:id/history` | Série histórica (`?period=6h\|24h\|72h`)                                                        |
| GET    | `/services/:id/uptime`  | Uptime %, total de checagens com leitura, latência média                                        |
| GET    | `/incidents`            | Quedas que tocam o período (`?period=6h\|24h\|72h`); filtros `?document=&uf=`                   |
| GET    | `/nfse`                 | A NFS-e Nacional medida pela instalação, no formato do `nfse.json` do site                      |
| GET    | `/badge/:uf.svg`        | Selo SVG do estado; `/badge/:documento/:uf.svg`, de um documento                                |
| GET    | `/stream`               | **SSE**, deltas de mudança de estado em tempo real                                              |

No `/status` e no `/incidents`, os filtros `uf` e `document` aceitam um ou vários valores separados por
vírgula (`?uf=SP,MG&document=nfe,cte`) ou parâmetros repetidos (`?uf=SP&uf=MG`).
A resposta traz o que é de qualquer UF e de qualquer documento pedidos. Um item
inválido, mesmo no meio de uma lista, recusa a consulta inteira com HTTP 400 e indica
qual valor corrigir.

Um filtro escrito com outro nome (`?doc=nfe`, `?UF=MT`) ou que a rota não tem (`/summary?uf=MT`)
também responde 400 e diz o que usar, aqui e na API pública: ignorado, a resposta sem filtro
passaria pela do que foi pedido. O que não é filtro, como um `?t=123` contra o cache, é aceito.

O `generatedAt` do `/status` e do `/summary` é a hora da última rodada gravada, também depois de
reiniciar a API: com a coleta parada há meia hora, o painel avisa. Rodada vazia, abaixo do piso de
cobertura ou em que nenhum serviço foi lido (o servidor sem internet ou o certificado recusado, no
modo `soap`) não é gravada e sai no log como erro, e um serviço sem leitura há mais de 1 hora sai do
snapshot. As rotas de dados respondem 503 com o Redis fora, e as do conjunto (`/status`, `/summary`,
`/history` e `/incidents`) também enquanto não houver a primeira rodada. O selo é a exceção: nos
dois casos sai a imagem "sem dados". "Sem leitura" (`ERROR`)
fica fora do uptime e dos incidentes: é falha da fonte, e não da SEFAZ. O `startedAt` do
`/incidents` é o início da queda, mesmo quando ela começou antes do período pedido, até onde vai a
`HISTORY_RETENTION_MS`. O tempo em que ninguém mediu (o servidor desligado, por exemplo) fica sem
dados: vale para o intervalo maior que 3 vezes o normal entre as rodadas, com piso de 15 minutos, e
a queda que já tinha acabado na volta termina na última leitura que a viu. Um serviço que saiu do
snapshot continua no `/history`, que termina "sem dados" depois da última leitura dele, e no
`/incidents`, nos períodos que a alcançam. Um serviço que não existe responde 404, e o `:id`
(`NFe:SP`) aceita maiúsculas ou minúsculas. O `/stream` aceita outra origem, como as outras rotas, e
até 20 conexões abertas por IP (`TRUST_PROXY` vale aqui também).

#### Métricas para o Prometheus

Fora do `/api/v1`, o self-host serve `/metrics`, no formato de texto do Prometheus:

| Métrica                                      | Valor                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `monitor_sefaz_service_up`                   | 1 no ar, inclusive em contingência; 0 fora do ar ou instável; ausente sem leitura             |
| `monitor_sefaz_service_state`                | 1 no estado atual (rótulo `state`: `OPERATIONAL`, `CONTINGENCY`, `SLOWDOWN`, `DOWN`, `ERROR`) |
| `monitor_sefaz_service_latency_seconds`      | Tempo de resposta na última leitura; ausente quando a fonte não mede                          |
| `monitor_sefaz_last_round_timestamp_seconds` | Hora da última rodada gravada                                                                 |

As três primeiras têm os rótulos `document` (`NFe`), `uf` e `authorizer`. No `prometheus.yml`, uma
leitura por minuto basta, porque a coleta é a cada 5:

    scrape_configs:
      - job_name: monitor-sefaz
        scrape_interval: 1m
        static_configs:
          - targets: ['localhost:3333']

E dois alertas, um para a SEFAZ e outro para a própria coleta:

    groups:
      - name: sefaz
        rules:
          - alert: SefazComProblema
            expr: monitor_sefaz_service_up{document="NFe", uf="MT"} == 0
            for: 10m
          - alert: ColetaParada
            expr: time() - monitor_sefaz_last_round_timestamp_seconds > 1800

Sem o Redis ou antes da primeira rodada, a rota responde 503, e o Prometheus marca o alvo como fora.

Os JSONs que o site oficial publica não vão na imagem. A API serve no mesmo endereço os que
saem do Redis (`/data/status.json`, `/data/summary.json`, `/data/history.json`,
`/data/history-compact.json` e `/data/nfse.json`), que o painel e o quadro `/embed.html` leem; os
outros respondem 404. Antes da primeira medição da NFS-e, o `/nfse` responde 503 e o
`/data/nfse.json`, 404.

O Cloudflare Worker expõe um subconjunto (`/status`, com os filtros `?uf=` e `?document=`, que
aceitam vários valores separados por vírgula, `/summary`, `/health` e o histórico acumulado em
`/history` e `/services/:id/history`), as ocorrências de até 90 dias em `/incidents` (mesmos filtros, mais `?days=7`, só as que tocam os últimos dias), a disponibilidade de cada serviço em
`/uptime` (`?month=2026-12` ou `?days=30`, com os mesmos filtros; `complete` diz se o período foi medido por
inteiro), as publicações oficiais em `/news`
(filtro `?document=`) e o estado da NFS-e Nacional em `/nfse`, lidos do site publicado, o selo em SVG
(`/badge/:uf.svg`, `/badge/:documento/:uf.svg` e `/badge/nfse.svg`, veja [Feed RSS e selos](#feed-rss-e-selos)),
a leitura dos PDFs das Notas Técnicas (`/pdf`), mais as rotas dos avisos no
navegador (`GET /push/key`, `POST /push/subscribe` e `POST /push/unsubscribe`, veja
[Avisos no navegador](#avisos-no-navegador)) e o servidor MCP em `POST /mcp` (veja
[Assistentes de IA](#assistentes-de-ia-mcp)). Ele não coleta:
serve a última rodada e o histórico que a coleta do Actions grava no Workers KV,
guardando a rodada lida por 60 s (na memória e no cache do KV), então uma resposta
pode estar até 1 minuto atrás da última coleta. Sem rodada gravada, essas rotas respondem 503;
na série de um serviço, um `:id` desconhecido responde 404 e um `period` fora de `6h`, `24h` e
`72h` responde 400. Outros caminhos respondem 404, a
antiga rota `/collect` responde 410, e um `POST` numa rota de leitura, 405. Uma barra no final do
endereço não muda a resposta.

A API do Worker é pública: sem chave, com CORS aberto, pronta para um ERP, um
script ou um painel interno consultar antes de emitir. A descrição completa, com
os schemas de cada resposta, sai a cada deploy em
[`openapi.json`](https://felipesauer.github.io/monitor-sefaz/openapi.json) (OpenAPI 3.1, gerado dos
mesmos contratos de `packages/contracts`), e abre em qualquer visualizador de
OpenAPI, como o Swagger Editor. Exemplo, com a URL do Worker em `$API`:

    curl "$API/api/v1/summary"                          # disponibilidade agregada
    curl "$API/api/v1/status?uf=MT&document=NFe"         # um documento num estado
    curl "$API/api/v1/status?uf=SP,MG&document=NFe,CTe"  # vários de cada
    curl "$API/api/v1/incidents?uf=MT&days=7"            # as quedas do estado na semana
    curl "$API/api/v1/uptime?uf=SP&document=NFe&month=2026-12"  # a disponibilidade no mês
    curl "$API/api/v1/nfse"                             # a NFS-e Nacional
    curl "$API/api/v1/services/NFe:SP/history?period=6h" # série de um serviço

## Cadência da coleta

O status exibido é o da **última rodada**, coletada no GitHub Actions a cada 5
minutos. A mesma rodada alimenta o **histórico**, guardado em dois lugares:

| Onde                            | Retenção                  | Papel                              |
| ------------------------------- | ------------------------- | ---------------------------------- |
| **Workers KV** (via `/history`) | 72h                       | Fonte primária do histórico na SPA |
| **JSONs no Pages**              | 7 dias, um ponto por hora | Reserva, e o modo sem infra        |

Quem marca o ritmo é o Cron Trigger do Worker: a cada 5 minutos ele só dispara o
`collect.yml` pela API do GitHub. A coleta em si não roda no Worker, porque no
plano Workers Free cada execução, agendada ou não, tem 10 ms de CPU e uma rodada
gasta ~160 ms; medido em 72h, 55% das execuções agendadas eram cortadas e o
histórico ficava com buracos de horas. Pelo mesmo motivo o Worker também não
coleta ao responder `/status` e `/summary`: a coleta grava a rodada no KV
(`round:v2`: resumo, snapshot e histórico num valor só) assim que o status fica
pronto, junto com o detalhe e as Notas Técnicas e não depois deles (com o portal
nacional lento, esses dois chegavam a atrasar a rodada em 3 minutos), e o Worker
devolve a parte pedida como texto, sem parse. O passo `kv-history` do
`collect.yml` só grava de novo se essa gravação falhar. O cron do próprio Actions (`collect-schedule.yml`, de hora em
hora, que na prática entrega uma execução a cada ~5h) fica como rede de
segurança.

Os JSONs não são commitados: cada coleta os publica direto no Pages e passa o
estado para a seguinte pelo cache do Actions.

O histórico do KV é guardado num **formato compacto** (`packages/contracts`):
o estado vira _run-length_ (segmento novo só quando muda) e a latência é agregada
por hora. Isso mantém 72h × 216 serviços em ~260 KB numa única chave de KV, em
vez dos megabytes que um ponto por checagem exigiria. Como o histórico vai na
mesma chave da rodada, é uma escrita por coleta: ~290 por dia na cadência de 5
minutos, dentro do limite de 1.000/dia do free tier. A SPA baixa o blob uma vez e
o expande de volta para pontos no navegador, na resolução que cada componente
precisa: os _sparklines_ dos cards e a série do painel de cada serviço saem dele.

## Uso

A forma mais simples é acessar o site publicado.

Para rodar localmente é necessário Node 22.12+ e pnpm.

    pnpm install

    # Gera os arquivos de status consultando as fontes públicas
    pnpm --filter @monitor-sefaz/collector collect "$PWD/apps/web/public/data"

    # Sobe o dashboard em http://localhost:5173
    pnpm --filter @monitor-sefaz/web dev

A coleta reescreve arquivos em `apps/web/public/data`, que não entram no repositório: antes de um
commit, `git restore apps/web/public/data` e `git clean -fd apps/web/public/data` os desfazem.

## Deploy

O mesmo motor de coleta alimenta três formas de rodar:

**SPA estática (GitHub Pages).** Um GitHub Actions coleta e publica os JSONs no Pages, sem commit; a SPA
apenas os lê. Não requer infraestrutura. O build pré-renderiza a home, as abas
e as páginas por UF, por ambiente virtual e por relatório mensal: o conteúdo chega no HTML, pronto
para buscadores, e o status ao vivo vem depois, por fetch.

**Cloudflare Worker.** O Worker serve com CORS a última rodada e o histórico que
a coleta grava no Workers KV, e seu Cron Trigger dispara a coleta do Actions a
cada 5 minutos. O
despacho usa um token fine-grained do GitHub (só este repositório, Actions: read
and write), guardado como secret:

    pnpm --filter @monitor-sefaz/worker exec wrangler secret put GITHUB_DISPATCH_TOKEN

A coleta grava o KV pela API REST do Cloudflare com o secret de repositório
`CLOUDFLARE_KV_TOKEN` (Workers KV Storage: Edit) e a variável
`CLOUDFLARE_ACCOUNT_ID`.

    # Deploy (requer wrangler login)
    pnpm --filter @monitor-sefaz/worker run deploy

O id do namespace de KV em [`apps/worker/wrangler.toml`](apps/worker/wrangler.toml)
aponta para a conta do deploy oficial. Num fork, crie o seu e substitua:

    pnpm --filter @monitor-sefaz/worker exec wrangler kv namespace create HISTORY

Sem o binding `HISTORY` o Worker não tem o que servir: `/status`, `/summary` e
`/history` respondem 501 e a SPA cai no JSON estático.

**Self-host.** API Fastify com Redis, scheduler e SSE, servindo o dashboard. É o
único modo com tempo real (SSE) e suporte à consulta SOAP com certificado A1.

Com a imagem pronta (amd64 e arm64), basta o `docker-compose.yml`, sem clonar nem compilar:

    curl -fLO https://raw.githubusercontent.com/felipesauer/monitor-sefaz/main/docker-compose.yml
    docker compose up -d        # http://localhost:3333

Para atualizar, `docker compose pull && docker compose up -d`. A tag `latest` segue a `main`;
para fixar uma versão, defina `MONITOR_TAG=sha-<commit>`. Toda semana a imagem é refeita, mesmo
sem mudança no código, para trazer as correções de segurança da base (Node e Alpine).

Os contêineres voltam sozinhos depois de reiniciar o servidor, desde que o Docker suba com ele.
Para compilar do código, por exemplo com uma mudança sua, clone o repositório e rode:

    docker compose up --build

Usa um painel de Docker, como o EasyPanel ou o Coolify? Siga o guia
[Subir o monitor num painel de Docker](docs/deploy-paineis.md).

Os canais de aviso (`NOTIFY_*`) saem do `.env` ao lado do `docker-compose.yml`: o compose os
repassa ao contêiner, porque o `.env` não entra na imagem. É o caminho para receber os avisos no Teams ou no
Google Chat sem que a URL do canal saia do seu servidor. O Redis não tem senha, então o
compose o publica só em `127.0.0.1`. Uma queda durante um reinício também gera aviso: a
primeira rodada compara com o último status guardado no Redis, se ele tiver até 6 horas. Ao
encerrar, a API espera por até 5 segundos a rodada que já está gravando e avisando.

O self-host também mede a **NFS-e Nacional**, com a mesma medição da coleta do site: a cada
rodada, abre a página pública da Sefin Nacional e do ADN, em produção e em produção restrita, e
guarda 7 dias no Redis. A página da NFS-e e o quadro `embed.html?doc=nfse` passam a mostrar a
medição da instalação, e os avisos `NFSE_DOWN` e `NFSE_RECOVERED` saem nos canais `NOTIFY_*`
configurados, com o mesmo critério do site: a queda só vale na segunda rodada seguida fora do ar.
Se o servidor não consegue conectar a nenhuma das quatro APIs (sem internet, DNS fora, firewall),
a rodada fica "sem leitura", e não "fora do ar", e nenhum aviso sai: o site oficial confere isso
por uma sonda no Brasil, e o self-host não chama nenhum serviço de fora. Uma API que falha
sozinha conta como fora do ar. `NFSE_CHECK=false` desliga a medição.

## Configuração

O front escolhe a fonte de dados por variável de ambiente: com `VITE_API_BASE_URL`
definida consome a API/Worker ao vivo; vazia, lê os JSONs estáticos.

O build do site pré-renderiza a home, as abas e as páginas por UF, e lê mais três
variáveis:

- `SITE_URL`: URL pública absoluta, usada no canonical, no Open Graph e no
  sitemap. O padrão é o deploy oficial.
- `GOOGLE_SITE_VERIFICATION` / `BING_SITE_VERIFICATION`: códigos de
  verificação do Google Search Console e do Bing Webmaster Tools. Viram as
  meta tags `google-site-verification` e `msvalidate.01` em todas as páginas.
  Aceitam o código puro ou a `<meta>` inteira, como o painel a mostra. No
  Google, o nome do arquivo do método "Arquivo HTML" (`google….html`) também
  serve: o build grava o arquivo na raiz do site. No deploy oficial, vêm de um
  secret, de uma variável do repositório ou da environment `github-pages`.

A API self-host lê as variáveis de um `.env` na raiz (veja [`.env.example`](.env.example)). Com um
valor inválido, ela não sobe, e o erro diz qual variável corrigir:

- `STATUS_SOURCE`: `hybrid` (consenso multi-fonte, padrão), `availability` (só a
  página oficial) ou `soap` (consulta SOAP direta)
- `REDIS_URL`: conexão com o Redis
- `SEFAZ_CERT_PATH` / `SEFAZ_CERT_PASSPHRASE`: certificado A1 (.pfx) para o modo `soap`
- `SEFAZ_TLS_VERIFY`: no modo `soap`, confere se o certificado do servidor é mesmo da SEFAZ
  (`true`, padrão). Para uma emissora que falte na lista, aponte `NODE_EXTRA_CA_CERTS` para a
  cadeia dela em PEM; `false` aceita qualquer certificado
- `CRON_EXPRESSION`, `SEFAZ_TIMEOUT_MS`, `SEFAZ_CONCURRENCY`, `HISTORY_RETENTION_MS`, `RATE_LIMIT_MAX`.
  Os que terminam em `_MS` são em milissegundos, só o número
- `TRUST_PROXY`: IPs ou CIDRs do proxy reverso na frente da API (`uniquelocal` para as redes
  privadas, como as do Docker), para o limite valer por visitante e não por proxy. Só ligue se
  a API não for alcançada sem passar por ele
- `NFSE_CHECK`: mede a NFS-e Nacional a cada rodada (`true`, padrão); `false` desliga, e a
  página da NFS-e diz que a medição não está disponível
- `NOTIFY_*`: canais de notificação (ver seção acima)

O status de cada serviço é sempre o de produção. A homologação aparece só no detalhe
de operações da NF-e e do CT-e, lido das páginas `hom.*` da Receita (veja
[Documentos × fontes](#documentos--fontes)). A API self-host também só coleta produção, em
qualquer `STATUS_SOURCE`.

## Arquitetura

Monorepo TypeScript (strict) gerenciado com pnpm e Turborepo.

    packages/catalog     UFs, cStat, endpoints e o mapa UF -> autorizador
    packages/core        motor de coleta: consenso multi-fonte, SOAP e notas técnicas
    packages/contracts   schemas Zod e DTOs compartilhados
    packages/notifier    detecção de transições e canais de notificação
    packages/cli         o status e a vigia no terminal
    packages/mcp         servidor MCP para assistentes de IA
    apps/collector       CLI que gera os JSONs publicados no Pages (GitHub Actions)
    apps/worker          Cloudflare Worker: última rodada e histórico do KV, e despacho da coleta
    apps/api             API Fastify self-host: scheduler, REST, SSE e Redis
    apps/web             dashboard React + Vite

Os dois caminhos que coletam (collector e API) usam o **mesmo** motor de consenso e
o **mesmo** piso de cobertura, para os números baterem entre as pontas; o Worker
serve o que o collector gravou.

### Pacotes no npm

Os seis pacotes de `packages/` são publicados sob o escopo
[`@monitor-sefaz`](https://www.npmjs.com/org/monitor-sefaz) e podem ser usados
fora do projeto:

| Pacote                                           | Serve para                                                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [`@monitor-sefaz/catalog`](packages/catalog)     | Mapa UF → autorizador, endpoints dos webservices e tabela de cStat. Sem dependências. |
| [`@monitor-sefaz/core`](packages/core)           | Motor de coleta: consenso multi-fonte, parsers dos portais e consulta SOAP.           |
| [`@monitor-sefaz/contracts`](packages/contracts) | Schemas Zod e DTOs, úteis para validar as respostas da API pública.                   |
| [`@monitor-sefaz/notifier`](packages/notifier)   | Detecção de transições e canais de notificação.                                       |
| [`@monitor-sefaz/cli`](packages/cli)             | Consulta o status no terminal: `npx @monitor-sefaz/cli status MT`.                    |
| [`@monitor-sefaz/mcp`](packages/mcp)             | Servidor MCP: o Claude, o ChatGPT e outros assistentes consultam o monitor.           |

    npm i @monitor-sefaz/catalog

O versionamento usa [changesets](.changeset/README.md); a publicação é feita
pelo workflow `release.yml`, com _provenance_ via OIDC. Os apps não são
publicados. A publicação usa a publicação confiável do npm (OIDC, sem token
guardado) quando ela está cadastrada no npmjs.com; os passos estão em
[Publicação confiável no npm](.changeset/README.md#publicação-confiável-no-npm).

Comandos, a partir da raiz:

    pnpm build        builda todos os pacotes e apps
    pnpm dev          sobe os apps em modo desenvolvimento
    pnpm test         roda os testes (Vitest)
    pnpm typecheck    checagem de tipos
    pnpm lint         ESLint

Os testes no navegador (Playwright) rodam sobre o site buildado, no Chromium (de
computador e de celular), no Firefox e no WebKit, o motor do Safari; o CI os roda no workflow
`e2e.yml`. Para rodar num só, acrescente `--project=firefox` ao último comando:

    pnpm --filter @monitor-sefaz/web build
    pnpm --filter @monitor-sefaz/web exec playwright install chromium firefox webkit
    pnpm --filter @monitor-sefaz/web e2e

Os testes (Vitest) nunca dependem da rede: as respostas da SEFAZ vêm de fixtures em
`packages/core/test`. O CI (`ci.yml`) roda formatação,
lint, typecheck e testes em cada pull request. Os PRs que mexem no site passam também pelos
testes no navegador (`e2e.yml`) e pelo Lighthouse (`lighthouse.yml`), que falha se a nota de
acessibilidade, boas práticas ou SEO cair abaixo do mínimo. Um workflow separado e
não-bloqueante faz uma coleta ao vivo periódica e alerta se uma fonte oficial degradar,
capturando o drift do portal que as fixtures estáticas não pegam.

## Referências

Portais oficiais de disponibilidade e fontes que o monitor consome:

- [Portal Nacional da NF-e: Disponibilidade](https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx)
- [Portal Nacional do CT-e: Disponibilidade](https://www.cte.fazenda.gov.br/portal/disponibilidade.aspx)
- [Portal de Documentos Fiscais Eletrônicos do SVRS](https://dfe-portal.svrs.rs.gov.br)
- [Monitor Nacional DF-e, da SEFA-PR](https://monitornacionaldfe.com.br/)
- [SEFAZ-MS: Disponibilidade](https://disponibilidade.sefaz.ms.gov.br/)
- [IntegraNotas | Monitor SEFAZ](https://integranotas.com.br/doc/sefaz/monitor)

## Contribuindo

Contribuições são bem-vindas. O fluxo de desenvolvimento, os padrões de código e o
passo a passo para adicionar um documento ou autorizador estão em
[CONTRIBUTING.md](CONTRIBUTING.md). Usa IA para programar? Veja antes as condições em
[Contribuição com IA](CONTRIBUTING.md#contribuição-com-ia). Para relatar uma falha de segurança,
veja [SECURITY.md](SECURITY.md).

Quer começar por algo pequeno? As issues marcadas com
[good first issue](https://github.com/felipesauer/monitor-sefaz/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22)
foram escritas para quem ainda não conhece o código. Dúvidas e ideias vão nas
[Discussions](https://github.com/felipesauer/monitor-sefaz/discussions).

### Quem já contribuiu

[![Pessoas que contribuíram com o Monitor SEFAZ](https://contrib.rocks/image?repo=felipesauer/monitor-sefaz)](https://github.com/felipesauer/monitor-sefaz/graphs/contributors)

## Licença

[MIT](LICENSE) © Felipe Sauer

O site usa a fonte [Space Grotesk](https://github.com/floriankarsten/space-grotesk), sob a
SIL Open Font License ([`apps/web/public/fonts/SpaceGrotesk-OFL.txt`](apps/web/public/fonts/SpaceGrotesk-OFL.txt)),
e as bandeiras das UFs do Wikimedia Commons, em domínio público
([`apps/web/public/flags/README.md`](apps/web/public/flags/README.md)).
