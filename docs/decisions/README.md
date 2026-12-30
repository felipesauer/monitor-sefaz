<!-- Gerado por `pnpm --filter @monitor-sefaz/web decisions` a partir do registro em .mnema/. Não edite à mão. -->

# Decisões do projeto

Por que o Monitor SEFAZ é como é. Cada escolha que alguém poderia questionar (uma biblioteca, uma fonte de dados, um caminho recusado) fica registrada com o motivo e as alternativas que ficaram de fora.

Antes de propor uma mudança, veja aqui se o assunto já foi decidido. Discordar é bem-vindo: abra uma issue citando a decisão (por exemplo, "ADR-49") e o que mudou desde então.

163 em vigor, 6 substituídas.

## Em vigor

| Decisão | Assunto | Data |
| --- | --- | --- |
| [ADR-169](adr-169.md) | Quando a página da SEFAZ-MS não responde, vale a última leitura boa, com o horário dela e o limite de 15 minutos que a fonte já tinha | 2026-12-30 |
| [ADR-168](adr-168.md) | As notícias do Comitê Gestor do IBS passam a vir da página inicial do site dele, com a data lida na página de cada notícia | 2026-12-30 |
| [ADR-167](adr-167.md) | A fonte de notícias sem leitura por mais de 24 horas abre uma issue com o rótulo fonte-parada, que a própria coleta atualiza e fecha | 2026-12-30 |
| [ADR-166](adr-166.md) | O CLI ganha o comando agenda: as paradas do SVRS e as datas das Notas Técnicas numa lista só, com as regras de data da página Agenda e sem dependências | 2026-12-30 |
| [ADR-165](adr-165.md) | A API pública ganha /uptime, com a disponibilidade por serviço num mês ou nos últimos dias, tirada do uptime-daily.json; sem medida no período, responde 404 | 2026-12-30 |
| [ADR-164](adr-164.md) | A sigla de cada documento (NF-e, CT-e...) fica em DOC_LABEL, no @monitor-sefaz/catalog; o CLI e o MCP guardam uma cópia comparada por teste | 2026-12-30 |
| [ADR-163](adr-163.md) | No CLI, o watch --json escreve NDJSON: uma linha "reading" na primeira leitura e uma "change" por serviço que mudou; todo o resto vai para o stderr | 2026-12-30 |
| [ADR-162](adr-162.md) | O desenho e as regras do selo SVG ficam no @monitor-sefaz/contracts, e o self-host serve /api/v1/badge/MT.svg com os dados do Redis | 2026-12-30 |
| [ADR-161](adr-161.md) | O endpoint-check vê cada suspeito mais duas vezes, com um minuto entre elas, antes de abrir a issue, e quem sumiu do DNS sai da lista quando o host volta a existir, mesmo recusando a conexão | 2026-12-30 |
| [ADR-160](adr-160.md) | Contribuição feita com IA tem condições obrigatórias (declarar o uso, ter uma pessoa responsável, comentar na issue antes e no máximo 2 PRs abertos), e a estrela no repositório é um convite à pessoa, nunca uma exigência | 2026-12-28 |
| [ADR-159](adr-159.md) | O self-host expõe métricas em /metrics, no formato de texto do Prometheus, escrito à mão, com um valor por estado e sem inventar queda para serviço sem leitura | 2026-12-26 |
| [ADR-158](adr-158.md) | As duas APIs recusam com 400 o filtro escrito com outro nome ou que a rota não tem; um parâmetro que não se parece com filtro continua aceito | 2026-12-26 |
| [ADR-157](adr-157.md) | O quadro embutível da NFS-e Nacional é o mesmo embed.html com ?doc=nfse, sozinho, sem UF e só com as APIs de produção | 2026-12-26 |
| [ADR-156](adr-156.md) | O domutils fica na versão 3 até o cheerio aceitar a 4, em vez de ser forçado por override | 2026-12-25 |
| [ADR-155](adr-155.md) | Ao recarregar ou voltar de outro site, o ponto da página vem do sessionStorage quando o navegador não rola sozinho | 2026-12-25 |
| [ADR-154](adr-154.md) | Os testes no navegador rodam no Chromium, no Firefox e no WebKit, um job do CI para cada motor | 2026-12-25 |
| [ADR-153](adr-153.md) | A acessibilidade do site é conferida pelo axe nos testes no navegador, página a página, sem regra desligada | 2026-12-25 |
| [ADR-152](adr-152.md) | Na API pública, `uf` e `document` aceitam listas, e um valor inválido no meio recusa o pedido inteiro; as ferramentas do MCP seguem com um valor por chamada | 2026-12-25 |
| [ADR-151](adr-151.md) | No CLI, vários estados e documentos vão num comando só, com um quadro por estado e um código de saída único; a NFS-e não entra na lista | 2026-12-25 |
| [ADR-150](adr-150.md) | O modo SOAP confere o certificado do servidor da SEFAZ, com a raiz SSL da ICP-Brasil e as intermediárias em uso embutidas no core, e SEFAZ_TLS_VERIFY=false desliga | 2026-12-25 |
| [ADR-149](adr-149.md) | A política de conteúdo (CSP) sai no HTML, numa tag meta escrita no pré-render com o hash de cada script embutido, e a API do self-host não proíbe abrir o site dentro de outra página | 2026-12-24 |
| [ADR-148](adr-148.md) | "Meus estados" na home filtra só a grade, a lista e o modo TV, pelo endereço (`?ufs=SP,MG`); o topo, o mapa e as ocorrências continuam do país todo, e a tela diz isso | 2026-12-24 |
| [ADR-147](adr-147.md) | No site, o serviço que passa três rodadas sem leitura fica sem dados no histórico de 72 horas, em vez de repetir o último estado | 2026-12-24 |
| [ADR-146](adr-146.md) | Um webservice que o SVRS não confere há mais de 15 minutos não decide o estado do autorizador | 2026-12-24 |
| [ADR-145](adr-145.md) | O /pdf do Worker só busca endereço de arquivo dos portais, com limite por IP e prazo até o começo da resposta | 2026-12-24 |
| [ADR-144](adr-144.md) | Apagar a assinatura de push recusada quando outra do mesmo serviço funciona na mesma coleta | 2026-12-24 |
| [ADR-143](adr-143.md) | A volta da coleta gera COLLECTION_RECOVERED: no self-host, só se a parada foi avisada; no site público, quando a rodada anterior no KV tem 30 minutos ou mais | 2026-12-23 |
| [ADR-142](adr-142.md) | A volta que acontece pela contingência diz "voltou a autorizar pela contingência", em laranja, e não "voltou ao normal" | 2026-12-23 |
| [ADR-141](adr-141.md) | A API do self-host não sobe com variável de ambiente numérica, de fonte ou de cron inválida, e o erro diz o nome, o valor e um exemplo | 2026-12-23 |
| [ADR-140](adr-140.md) | Numa instalação própria, os links de RSS e do calendário levam ao site público, e o endereço que não existe responde 404 | 2026-12-23 |
| [ADR-139](adr-139.md) | No arquivo de ocorrências, o serviço que passa 24 horas sem leitura tem a queda aberta encerrada na última leitura que a viu | 2026-12-23 |
| [ADR-138](adr-138.md) | As ocorrências da home e do RSS saem do incidents.json; a home soma a ele a leitura ao vivo mais nova, e sem o arquivo valem as séries do histórico | 2026-12-23 |
| [ADR-137](adr-137.md) | Nos gráficos de um ponto por hora, o pior estado da hora vai num campo à parte (worstState), e "sem dados" só aparece na hora sem nenhuma leitura boa | 2026-12-23 |
| [ADR-136](adr-136.md) | No self-host, um intervalo entre leituras maior que 3 vezes o normal (e que 15 minutos) é tempo sem dados, e a queda que o serviço já não tinha na volta termina na última leitura que a viu | 2026-12-23 |
| [ADR-135](adr-135.md) | A página da Receita volta a contar no aviso de fonte degradada e no drift-check: o aviso sai depois de 6 coletas seguidas, e o drift-check só acusa depois de confirmar em outra máquina | 2026-12-23 |
| [ADR-134](adr-134.md) | O /incidents do self-host deriva as ocorrências de todo o histórico guardado, inclusive dos serviços que saíram do painel, e só depois filtra o período | 2026-12-23 |
| [ADR-133](adr-133.md) | A rodada do self-host em que nenhum serviço foi lido não é gravada nem conta para o vigia, e uma leitura só basta para ela valer | 2026-12-23 |
| [ADR-132](adr-132.md) | No self-host, os avisos pendentes têm uma cópia no Redis, gravada antes da rodada e atualizada a cada entrega, e o encerramento espera a rodada que já grava e avisa | 2026-12-23 |
| [ADR-131](adr-131.md) | No cron do Worker, o vigia da coleta corre junto com o pedido ao GitHub, que desiste em 10 s | 2026-12-23 |
| [ADR-130](adr-130.md) | Cada leitura do core tem um prazo para a resposta inteira, o dobro do timeout da fonte, dado pelo cliente HTTP comum e com o mesmo erro do timeout | 2026-12-23 |
| [ADR-129](adr-129.md) | As rodadas da NFS-e de antes de 23/12/2026 11:30 UTC em que as quatro APIs não responderam juntas passam a "sem leitura", na janela de 7 dias e na conta por dia | 2026-12-23 |
| [ADR-128](adr-128.md) | Os pacotes publicados usam a condição "default" no lugar de "import" no publishConfig.exports, para o require() funcionar no Node que carrega ESM | 2026-12-23 |
| [ADR-127](adr-127.md) | O IntegraNotas fica sem limite de idade: o "consultado_em" dele é a hora da resposta, e não a da leitura na SEFAZ | 2026-12-23 |
| [ADR-126](adr-126.md) | No CLI, a falta de qualquer serviço que tem fonte pública na leitura sai com código 2; só a NF3e do MT, que não tem fonte, não muda o código | 2026-12-23 |
| [ADR-125](adr-125.md) | A página de disponibilidade da Receita com mais de 30 minutos, pela "Última Verificação" dela, fica de fora do consenso e do detalhe de produção; sem a data na página, a leitura vale | 2026-12-23 |
| [ADR-124](adr-124.md) | Os filtros de ocorrências, contingência e da busca de município ficam no endereço, sem entrada no histórico, e o município vai pelo nome, não pelo código do IBGE | 2026-12-23 |
| [ADR-123](adr-123.md) | O Web Push lê as inscrições em lotes de 100 pelo bulk get do KV, com até 3 tentativas, e conta no log as que não conseguiu ler | 2026-12-23 |
| [ADR-122](adr-122.md) | O selo diz "desatualizado" com leitura velha: 20 minutos no SVG do Worker, 30 nos JSON do site; e o histórico da API responde 400, 404 ou 503 em vez de uma lista vazia | 2026-12-23 |
| [ADR-121](adr-121.md) | O vigia do Worker usa a hora marcada do cron e só grava no KV quando o aviso não chegou a ninguém, para tentar de novo na execução seguinte; basta um caminho entregar | 2026-12-23 |
| [ADR-120](adr-120.md) | No self-host, "sem dados" não conta no uptime nem nos incidentes, e um vigia em memória avisa quando a coleta para por 30 minutos | 2026-12-23 |
| [ADR-119](adr-119.md) | Com um estado escolhido, a ocorrência tem o início, o fim e a gravidade daquele estado; os do conjunto só valem na lista de todos | 2026-12-23 |
| [ADR-118](adr-118.md) | Quem sai da contingência já fora do ar ou lento continua recebendo o aviso de saída, com título e cor de alerta | 2026-12-23 |
| [ADR-117](adr-117.md) | NOTIFY_UFS e NOTIFY_DOCUMENTS filtram só os avisos de um serviço; resumo diário, publicações, Notas Técnicas, coleta parada, fonte degradada e NFS-e Nacional passam sempre | 2026-12-23 |
| [ADR-116](adr-116.md) | O canal de aviso que redireciona conta como falha e não entra na fila; o aviso que um canal não recebeu é tentado de novo na rodada seguinte, só nele, por até 1 hora | 2026-12-23 |
| [ADR-115](adr-115.md) | A leitura do portal do SVRS com mais de 15 minutos fica de fora do consenso, pela conferência mais nova da página; sem horário na página, a leitura é aceita | 2026-12-23 |
| [ADR-114](adr-114.md) | No MCP, list_sefaz_changes sem filtro responde por todos os documentos, com o parâmetro document opcional | 2026-12-23 |
| [ADR-113](adr-113.md) | A Agenda tem aba própria no menu, junta a NFC-e com a NF-e, mostra as linhas antigas da tabela que ainda têm data adiante e não entra no seletor Receber alertas | 2026-12-23 |
| [ADR-112](adr-112.md) | Fora do BP-e, a coleta lê só a tabela de datas da versão mais nova de cada NT dos últimos dois anos, com até 8 PDFs e 120 s por rodada e o freio de três falhas por portal | 2026-12-23 |
| [ADR-111](adr-111.md) | A agenda só mostra data que a própria Nota Técnica escreve; o aviso que adia uma NT é ligado a ela com o link, sem ler nem calcular a data nova | 2026-12-23 |
| [ADR-110](adr-110.md) | Os nomes dos municípios ganham acento por uma tabela oficial fixa; sem correspondência exata na mesma UF, o nome fica como a lista traz | 2026-12-23 |
| [ADR-109](adr-109.md) | A planilha de adesão à NFS-e é lida uma vez por semana por um leitor próprio de xlsx, só com o zlib do Node, e uma lista que encolhe mais de 5% ou muda de formato é recusada | 2026-12-23 |
| [ADR-108](adr-108.md) | Na busca de municípios da NFS-e, aderiu é estar na lista oficial, e em operação é "Conveniado Ativo" com início de vigência já passado; convênio ativo sem data conta como em operação, com a ressalva | 2026-12-23 |
| [ADR-107](adr-107.md) | No calendário do SVRS, o domingo desmentido sai da série por EXDATE só a menos de 36 horas da janela, e o arquivo pede releitura a cada 6 horas; o UID e a regra da série não mudam | 2026-12-23 |
| [ADR-106](adr-106.md) | A data de uma parada anunciada só vale completa e na frase que fala da parada; na dúvida, o aviso aparece por 7 dias só com título e link, fora do news.json | 2026-12-23 |
| [ADR-105](adr-105.md) | Só a frase conhecida do quadro do SVRS, lida há menos de 3 horas, desmente a janela de domingo; qualquer outro texto aparece como veio, e um aviso com data vale mais que o quadro | 2026-12-23 |
| [ADR-104](adr-104.md) | O cliente dos portais tem um prazo de 5 s só para abrir a conexão TCP, à parte dos 20 s da resposta | 2026-12-23 |
| [ADR-103](adr-103.md) | A tabela cClassTrib é lida a cada 24 h, com 3 novas tentativas seguidas e depois uma a cada 6 h; as listas de NCM e NBS dos anexos ficam só como contagem e hash | 2026-12-23 |
| [ADR-102](adr-102.md) | Uma leitura da tabela cClassTrib com uma linha fora do formato, ou com menos de 80% das linhas da anterior, é recusada inteira, e nunca é aceita sozinha | 2026-12-23 |
| [ADR-101](adr-101.md) | As mudanças da tabela cClassTrib entram no news.json na categoria technical-report, com id próprio, sem data de publicação e com RSS próprio (noticias/cclasstrib.xml) | 2026-12-23 |
| [ADR-100](adr-100.md) | O registro de cada ocorrência é uma página só, /ocorrencia/, com a ocorrência no # do endereço (documento, autorizador e início em UTC), noindex e com a ressalva de que não é documento oficial | 2026-12-23 |
| [ADR-99](adr-099.md) | A API da NFS-e que falha sem abrir a conexão TCP é conferida por um ping TCP da Globalping no Brasil; se a sonda alcança o servidor, a API fica sem leitura na rodada, e não fora do ar | 2026-12-23 |
| [ADR-98](adr-098.md) | O CI testa o mínimo declarado (Node 22.12) num job separado, test-minimum-node, sem os testes da web | 2026-12-23 |
| [ADR-97](adr-097.md) | A imagem do self-host e o job verify do CI passam para o Node 26, com o pnpm instalado pelo npm na versão do packageManager; a coleta e o release mudam depois | 2026-12-23 |
| [ADR-96](adr-096.md) | O resumo tem uma conta só, no contracts: "sem leitura" vai em unread e fica fora de failing e da disponibilidade | 2026-12-23 |
| [ADR-95](adr-095.md) | A página 404.html é HTML sozinho, sem React, com links a partir da raiz do site; e a partir de 1280 px a busca volta ao cabeçalho como botão | 2026-12-23 |
| [ADR-94](adr-094.md) | O navegador renova a assinatura dos avisos no máximo uma vez por dia, e desligar o último assunto cancela no navegador sem esperar o Worker | 2026-12-23 |
| [ADR-93](adr-093.md) | O site se considera instalação própria quando a API responde no mesmo endereço do site, e nela as abas sem arquivo dizem que o dado não está disponível ali | 2026-12-23 |
| [ADR-92](adr-092.md) | O site calcula o resumo a partir dos serviços do status.json e separa "com problema" de "sem leitura", que fica fora da disponibilidade | 2026-12-23 |
| [ADR-91](adr-091.md) | O catalog diz em quais UFs o EPEC é rejeitado e em quais o SVC fica sempre ativo; na NF-e, o site orienta SVC-RS ou FS-DA no PR e SVC-AN ou FS-DA na PB | 2026-12-23 |
| [ADR-90](adr-090.md) | Mais de 5 publicações novas de uma vez viram um aviso só, resumido; PDF que falha vai para o fim da fila e, depois de 5 tentativas, é tentado uma vez por hora | 2026-12-23 |
| [ADR-89](adr-089.md) | Um registro inválido ou uma falha do site não apagam o histórico da coleta: sai só o registro ruim, e só o 404 conta como arquivo ausente na restauração | 2026-12-23 |
| [ADR-88](adr-088.md) | Portal que muda de formato aparece como fonte degradada: leitura ERROR não conta como coletada nem vence outra fonte, e o aviso sai na entrada, a cada 6 horas e na volta | 2026-12-23 |
| [ADR-87](adr-087.md) | A coleta compara quedas e voltas com o último estado lido, guardado em last-state.json; onde o histórico tem leitura mais nova, vale a dele | 2026-12-23 |
| [ADR-86](adr-086.md) | A imagem do self-host não leva os JSONs congelados do repositório: a API serve do Redis os quatro que o painel lê, e o stream aceita 20 conexões por IP | 2026-12-23 |
| [ADR-85](adr-085.md) | Com o Redis fora, a API do self-host sobe, responde 503 na hora e continua avisando quedas; o HEALTHCHECK usa a rota de prontidão, que confere o Redis | 2026-12-23 |
| [ADR-84](adr-084.md) | No self-host, dado velho aparece como velho: rodada ruim não é gravada, generatedAt é a hora da última rodada, e sem rodada a API responde 503 | 2026-12-23 |
| [ADR-83](adr-083.md) | O MCP avisa leitura velha em todas as ferramentas, conta serviço sem dados à parte e limita o lote a 20 mensagens | 2026-12-23 |
| [ADR-82](adr-082.md) | No CLI, leitura velha ou incompleta não é "tudo normal": o comando sai com 2 | 2026-12-23 |
| [ADR-81](adr-081.md) | Rodada ausente ou ilegível no KV conta como coleta parada, e o vigia avisa a cada 6 horas pelo relógio | 2026-12-23 |
| [ADR-80](adr-080.md) | Os cadastros de aviso no navegador têm um orçamento diário de gravações, contado num Durable Object, e cada assinatura vale 180 dias | 2026-12-23 |
| [ADR-79](adr-079.md) | O notifier diz qual canal falhou e o que está mal configurado, mas nunca repassa o erro original do fetch | 2026-12-23 |
| [ADR-78](adr-078.md) | Os canais lidos por pessoas recebem uma mensagem por tipo de mudança, em fila, respeitando o Retry-After até 30 s por canal; o webhook genérico segue com um evento por envio | 2026-12-23 |
| [ADR-77](adr-077.md) | Nos canais de aviso, lentidão é "serviço instável" e falha de leitura não gera queda nem volta; o tipo do evento continua SERVICE_DOWN, com currentState SLOWDOWN | 2026-12-23 |
| [ADR-76](adr-076.md) | Actions de terceiros são fixadas por SHA, com a versão no comentário; as actions/* oficiais seguem por tag | 2026-12-23 |
| [ADR-75](adr-075.md) | A imagem do self-host é refeita toda semana, e a tag latest só muda depois que cada arquitetura passa no docker-smoke.yml | 2026-12-23 |
| [ADR-74](adr-074.md) | O guia de painéis Docker traz um compose próprio, sem publicar porta, e orienta a não colar o docker-compose.yml do repositório | 2026-12-23 |
| [ADR-73](adr-073.md) | O endpoint-check semanal abre, atualiza e fecha uma issue endpoint-suspeito, e o corpo dela guarda quais endpoints eram suspeitos | 2026-12-23 |
| [ADR-72](adr-072.md) | Notícia de fonte generalista entra no feed por termo de documento fiscal, ou por termo do entorno no título (dois diferentes no resumo); o que já entrou só sai pelo título | 2026-12-23 |
| [ADR-71](adr-071.md) | TRUST_PROXY aceita só endereços de proxy (IP, CIDR ou nome de faixa como uniquelocal), desligado por padrão; true e a quantidade de proxies são recusados | 2026-12-23 |
| [ADR-70](adr-070.md) | O agente faz sozinho o merge dos PRs e a publicação no npm: PRs do mnema, de contribuidores e o de versão dos pacotes, depois de revisar e com os testes verdes | 2026-12-23 |
| [ADR-68](adr-068.md) | A imagem do self-host é publicada no GHCR a cada push na main, como latest e sha-<commit>, em amd64 e arm64 compilados cada um na sua arquitetura | 2026-12-23 |
| [ADR-67](adr-067.md) | A fonte de notícias que falha é tentada de novo só nela, nas rodadas seguintes e no máximo três vezes, em vez de esperar a próxima hora | 2026-12-23 |
| [ADR-66](adr-066.md) | No feed, a mesma notícia da Receita, da Fazenda e do CGIBS é juntada por semelhança do título, e fica a da fonte mais específica: CGIBS, depois Receita, depois Fazenda | 2026-12-23 |
| [ADR-65](adr-065.md) | O resumo diário do self-host usa a regra do collector, movida para o @monitor-sefaz/notifier, e guarda o dia do último envio no Redis | 2026-12-23 |
| [ADR-64](adr-064.md) | Depois de um reinício, a API do self-host compara a primeira rodada com o snapshot do Redis, usando só leituras de até 6 horas | 2026-12-23 |
| [ADR-63](adr-063.md) | O agente aceita por conta própria as decisões que registra neste projeto, com a permissão permanente do mantenedor | 2026-12-23 |
| [ADR-62](adr-062.md) | O limite de requisições da API do self-host vale pela rota casada (request.routeOptions.url), não pela URL crua | 2026-12-23 |
| [ADR-61](adr-061.md) | O smoke test da imagem do self-host sobe o compose numa rede interna, sem saída para a internet, e confere a API de dentro do contêiner | 2026-12-23 |
| [ADR-60](adr-060.md) | O CI de toda PR de colaborador externo espera a aprovação do mantenedor (all_external_contributors), não só o da primeira contribuição | 2026-12-22 |
| [ADR-59](adr-059.md) | As decisões ficam em docs/decisions/ com arquivos de nome neutro (adr-049.md; rótulo repetido leva o começo do id), gerados por mnema export --madr, com um índice em português, o script pnpm decisions e o workflow decisions.yml em Node 24; nomes de pastas e arquivos sempre em inglês | 2026-12-22 |
| [ADR-57](adr-057.md) | O monitor-sefaz mostra o mnema de forma indireta, pelo que serve a quem contribui: decisões legíveis em docs/, seção no CONTRIBUTING, revisões citando a decisão com link e um job de mnema verify no CI; nada no site público do status | 2026-12-22 |
| [ADR-56](adr-056.md) | ADR: Certificado A1 da API validado no boot com createSecureContext; a causa da recusa (senha, formato PKCS#12 antigo, arquivo não PFX) vai no aviso, e só STATUS_SOURCE=soap para sem certificado válido (PR #309, ajustada pelo mantenedor) | 2026-12-22 |
| [ADR-55](adr-055.md) | Da issue #292, seguem a data do ato lida do PDF e as notícias da Fazenda e do CGIBS pela listagem do gov.br; STF, busca no DOU, categoria nova e temas ficam para depois, e a get_sefaz_situation não entra por ora | 2026-12-21 |
| [ADR-54](adr-054.md) | Na leitura do PDF das NTs, erro de rede (timeout, conexão recusada ou inalcançável) não gasta tentativa: só conta para o limite de 5 quando o portal responde e o PDF não serve | 2026-12-21 |
| [ADR-53](adr-053.md) | O épico #264 fecha no merge da PR da SEFAZ-MS, e a API do Worker (filtros e rotas) segue numa issue nova do contribuidor | 2026-12-21 |
| [ADR-52](adr-052.md) | Webhook por inscrição (proposta da #266) fica para depois de medir a demanda: por ora o monitor não guarda URL de webhook de terceiros e documenta na aba Integrações as alternativas, inclusive o notifier para Teams e Google Chat | 2026-12-21 |
| [ADR-51](adr-051.md) | A API do Worker ganha filtros de estado e documento no /status e as rotas /incidents e /news, como propôs o contribuidor na #266, com a CPU medida contra os 10 ms do plano Free e o OpenAPI atualizado | 2026-12-21 |
| [ADR-50](adr-050.md) | A página oficial de disponibilidade da SEFAZ-MS entra como fonte de status (BP-e, NF3e e os outros documentos de MS), implementada pelo mantenedor, fechando a última etapa do épico #264 | 2026-12-21 |
| [ADR-49](adr-049.md) | O news.json passa a ter teto de 200 itens, com as 10 mais recentes garantidas por categoria e fonte (não só por categoria), e o resto do ADR-39 continua igual | 2026-12-21 |
| [ADR-47](adr-047.md) | O mantenedor corrige os achados da revisão das PRs #266/#267 do épico #264 em vez de devolvê-las ao contribuidor, para liberar o BP-e logo | 2026-12-21 |
| [ADR-46](adr-046.md) | Vulnerabilidades em dependências indiretas são corrigidas por pnpm.overrides (cross-spawn, minimatch, glob, css-what), e atualizações do dependabot que conflitam no lockfile entram agrupadas numa PR própria | 2026-12-21 |
| [ADR-45](adr-045.md) | O front é medido em todo PR: Lighthouse mobile com piso que reprova (acessibilidade e SEO 95, boas práticas 90; desempenho só avisa) e testes no navegador com Playwright sobre o site buildado | 2026-12-21 |
| [ADR-44](adr-044.md) | A home é montada para o celular: código por página, histórico compacto em arquivo próprio (history-compact.json), validação sem Zod pela entrada @monitor-sefaz/contracts/lite e hidratação em fatias por Suspense | 2026-12-21 |
| [ADR-43](adr-043.md) | O site adota a identidade e o protótipo visual novos (índigo, Space Grotesk só nos títulos, faixa escura com números, cartões, esqueletos) e navega entre páginas sem recarregar, sobre o HTML pré-renderizado, com páginas próprias para SVRS, SVAN e SVSP | 2026-12-21 |
| [ADR-42](adr-042.md) | O catálogo mapeia a contingência do CT-e por UF (SVC-RS para AP, MS, MT, PE, RR e SP; SVC-SP para as outras 21), com um teste que impede um estado de cair num SVC na mesma infraestrutura do seu autorizador | 2026-12-21 |
| [ADR-41](adr-041.md) | Novos canais de aviso: Microsoft Teams pelo formato de fluxo do Workflows (Adaptive Card 1.4), Google Chat e assinatura HMAC-SHA256 opcional no webhook genérico | 2026-12-21 |
| [ADR-40](adr-040.md) | Os PDFs do Portal da NF-e abrem no leitor a partir de uma cópia feita pela coleta em Node (data/pdf/, as 40 mais recentes), e os dos outros portais pela rota /pdf do Worker, restrita a NF-e, CT-e e DF-e/SVRS | 2026-12-21 |
| [ADR-38](adr-038.md) | O MCP é um pacote próprio (@monitor-sefaz/mcp), sem dependências e só de leitura, que implementa o protocolo à mão, com stdio pelo npm e POST /mcp sem sessão no Worker, conferido depois de cada deploy | 2026-12-21 |
| [ADR-37](adr-037.md) | O monitor se distribui por canais gerados no build ou sem custo de runtime: RSS geral e por UF, selo SVG servido pelo Worker, OpenAPI 3.1 estático, quadro embed.html, llms.txt, calendário .ics da manutenção do SVRS, o CLI @monitor-sefaz/cli e a aba Integrações | 2026-12-21 |
| [ADR-36](adr-036.md) | Avisos no navegador por Web Push: a assinatura (por UF e por assunto: NT, NFSE) fica no KV, o envio sai do passo da coleta com web-push, e o par VAPID é gerado e guardado no KV em vez de configurado à mão | 2026-12-21 |
| [ADR-35](adr-035.md) | A disponibilidade de longo prazo sai de contadores diários por serviço (uptime-daily.json, 200 dias), de um arquivo de ocorrências de 90 dias (incidents.json) e de um relatório mensal imutável (monthly-reports.json), cuja restauração é obrigatória na coleta | 2026-12-21 |
| [ADR-34](adr-034.md) | A NFS-e Nacional entra no escopo, medida só por sonda de disponibilidade nas APIs Sefin e ADN (produção e produção restrita), sem emitir nota, com página própria, avisos e relatório mensal | 2026-12-21 |
| [ADR-33](adr-033.md) | Os servidores que recusam IPs da Cloudflare são medidos por sondas Globalping no Brasil, em rodízio e com teto de 12 testes por rodada, caindo para ping TCP quando pedem certificado de cliente e para a estimativa pela conexão quando a API falha | 2026-12-21 |
| [ADR-32](adr-032.md) | A latência exibida vem de São Paulo: um Worker de sonda separado (monitor-sefaz-probe, placement gcp:southamerica-east1) manda um ClientHello TLS montado à mão por TCP; os EUA ficam como reserva e quem só aceita TCP recebe valor estimado | 2026-12-21 |
| [ADR-31](adr-031.md) | A latência passa a ser medida no servidor de cada autorizador: handshake TLS com o TCP já aberto, mediana da última hora, depois da coleta; a latência da página da fonte fica como reserva | 2026-12-21 |
| [ADR-30](adr-030.md) | O Worker vigia a coleta: 30 min sem rodada nova geram COLLECTION_STALE nos canais do notifier (de novo a cada 6 h) e uma issue no GitHub pelo coleta-parada.yml, com um cron de 3 h no Actions como rede de segurança | 2026-12-21 |
| [ADR-29](adr-029-01a298f0.md) | O Worker deixa de coletar e só serve a rodada que o collect.yml grava no KV, numa chave só (round:v2), com uma escrita por coleta gravada assim que o status fica pronto | 2026-12-21 |
| [ADR-29](adr-029-01a2990a.md) | A página do BP-e (/bpe/) fica ligada só pelo rodapé, como a da NFS-e Nacional, sem aba própria no cabeçalho | 2026-12-21 |
| [ADR-28](adr-028.md) | As Notas Técnicas passam a ser coletadas por documento, das listas oficiais de cada um, e a primeira leitura de um documento só semeia, sem notificar | 2026-12-07 |
| [ADR-27](adr-027.md) | O cliente dos portais soma a ISRG Root YR às CAs do Node, embutida no core, em vez de desligar a verificação TLS ou depender da CA do sistema | 2026-12-07 |
| [ADR-25](adr-025-01a250ed.md) | O IntegraNotas passa a ser lido pela rota pública nova /api/sefaz/<doc>, com parse estrito do formato estados[].situacao | 2026-12-07 |
| [ADR-25](adr-025-01a250f1.md) | As cinco PRs abertas do dependabot (#89, #90, #91, #94, #97) entram juntas numa PR própria, com o ioredis-mock 9 e a correção da regra nova do @eslint/js 10 | 2026-12-07 |
| [ADR-24](adr-024.md) | NF3e e NFCom entram: o critério de estabilidade passa a ser relativo às páginas do SVRS já em produção, descontando quedas do portal inteiro | 2026-11-11 |
| [ADR-23](adr-023.md) | O tempo de acesso à fonte passa a ser medido com a conexão já aberta, para refletir a fonte e não a distância do runner | 2026-11-11 |
| [ADR-22](adr-022.md) | O history.json estático guarda 7 dias com um ponto por hora por serviço, em vez do teto de bytes que cortava a ~10 h | 2026-11-11 |
| [ADR-20](adr-020.md) | O cabeçalho perde os três modos de layout; os números do modo métricas vão para o banner e o modo Operação vira o endereço #tv | 2026-11-11 |
| [ADR-19](adr-019.md) | Refinos do painel a partir de status pages de referência: ocorrências derivadas do histórico por autorizador, manutenção do SVRS, horário de Brasília, Panorama abaixo do mapa e card compacto | 2026-11-11 |
| [ADR-18](adr-018.md) | Layout do painel: proposta C (grade de cards) com o mapa, e os cards agrupados por estado, cada grupo com a bandeira da UF | 2026-11-11 |
| [ADR-17](adr-017.md) | O novo layout do painel entra no plano como estudo e medição primeiro, em .study/layout.md, sem código até a proposta ser decidida | 2026-11-11 |
| [ADR-16](adr-016.md) | O histórico ganha a janela de 6h: o historyPeriodSchema do contracts passa a aceitar '6h' (minor), e o painel oferece 6h, 24h e 72h | 2026-11-11 |
| [ADR-15](adr-015.md) | O painel mostra uma fonte por autorizador na seção de operações, com o SVRS antes da Receita, e só lê o detalhe do estático | 2026-11-11 |
| [ADR-14](adr-014.md) | Camada de detalhe lê as páginas já baixadas pelo consenso, só para o documento dono de cada página, com uma linha por fonte | 2026-11-11 |
| [ADR-13](adr-013.md) | O histórico compacto ganha um store único no contracts, e a rota pública /collect do Worker passa a responder 410 | 2026-11-10 |
| [ADR-12](adr-012.md) | Dados da coleta passam de execução em execução pelo cache do Actions, e o agendamento fica num workflow à parte, sem commit de dados | 2026-11-10 |
| [ADR-11](adr-011.md) | Coleta pesada sai do Worker: o Worker só dispara o Actions a cada 5 min, e o Actions grava o histórico no KV e publica no Pages sem commit | 2026-11-10 |
| [ADR-9](adr-009.md) | Despachante no Worker dispara a coleta do Actions a cada 5 minutos, com teto de tamanho para os dados no repositório | 2026-11-10 |
| [ADR-8](adr-008.md) | Corrigir URLs de NF-e/NFC-e e o SVSP do CT-e só com a lista oficial e o endpoint-check raso; validação SOAP fica para quando houver certificado | 2026-11-10 |
| [ADR-7](adr-007.md) | Migrar para zod 4 numa PR própria, com bump do @monitor-sefaz/contracts, depois de medir o esforço | 2026-11-10 |
| [ADR-3](adr-003-01a1c6af.md) | Certificado A1 de terceiro só em uso local: nunca commitado, enviado a serviço externo ou posto em segredo de CI | 2026-11-10 |
| [ADR-2](adr-002-01a17a19.md) | Modelo do painel: camada de detalhe por autorizador×ambiente×serviço, sem trocar a chave documento:UF | 2026-10-26 |
| [ADR-2](adr-002-01a1c6af.md) | Medições do estudo rodam em workflow disparado à mão no Actions, nunca como processo na máquina do mantenedor | 2026-11-10 |
| [ADR-1](adr-001-01a17a19.md) | Fase 1 de cobertura: NF3e e NFCom, mais os pré-requisitos P1 e P2 | 2026-10-26 |
| [ADR-1](adr-001-01a1c6af.md) | Adotar react 19 e lucide-react 1.x em PRs próprias que substituem as do dependabot | 2026-11-10 |

## Substituídas

| Decisão | Assunto | Substituída por |
| --- | --- | --- |
| [ADR-69](adr-069.md) | O agente faz sozinho o merge dos PRs, inclusive os de registro do mnema e os de contribuidores, depois de revisar e com o CI verde | ADR-70 |
| [ADR-58](adr-058.md) | As decisões ficam legíveis em docs/decisoes/ como MADR gerado por mnema export --madr, com um índice em português e um workflow próprio em Node 24 que roda mnema verify e acusa MADR desatualizado; a página do mnema site entra no Pages quando o comando funcionar | ADR-59 |
| [ADR-39](adr-039.md) | As abas Contingência e Notícias não custam CPU do Worker: a contingência é calculada no navegador e o news.json sai de um passo do collect.yml no máximo de hora em hora, com teto de 150 itens e as 10 mais recentes garantidas por categoria | ADR-49 |
| [ADR-21](adr-021.md) | NF3e e NFCom entram com fetch ok em pelo menos 98% somando as três janelas de amostragem e layout estável | ADR-24 |
| [ADR-10](adr-010.md) | NF3e e NFCom entram se a amostragem manual mostrar fetch ok em pelo menos 99% das amostras e layout estável | ADR-21 |
| [ADR-3](adr-003-01a17a19.md) | NFS-e fica fora do escopo do monitor por ora | ADR-34 |

## De onde vem esta pasta

O registro fica em `.mnema/`, mantido com o [mnema](https://mnema.work): cada decisão é assinada e guardada no próprio repositório. Com o mnema ligado ao agente de IA (Claude Code, Codex, Copilot e outros), o agente recebe as decisões em vigor ao abrir a sessão, e as de cada arquivo ao editá-lo. É opcional: para contribuir, não precisa instalar nada.

Os arquivos `adr-*.md` saem do `mnema export --madr`, no formato [MADR](https://adr.github.io/madr/); por isso os títulos das seções de cada um estão em inglês. Notas registradas depois de uma decisão, como uma correção, ainda não aparecem neles: `mnema show <id>` mostra a decisão com tudo o que veio depois, e o id está no cabeçalho de cada arquivo.
