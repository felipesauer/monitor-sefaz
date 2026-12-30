# Contribuindo com o Monitor SEFAZ

Obrigado pelo interesse em contribuir. Este guia cobre o fluxo de
desenvolvimento, os padrões do projeto e como estender o monitor.

## Antes de começar

- Bugs e ideias: abra uma
  [issue](https://github.com/felipesauer/monitor-sefaz/issues) descrevendo o
  problema ou a sugestão. Para bugs, inclua passos para reproduzir.
- Mudanças grandes: abra uma issue para discutir antes de investir tempo num PR.
- Falhas de segurança: não abra issue pública; veja o [SECURITY.md](SECURITY.md).
- Participar do projeto implica seguir o [Código de Conduta](CODE_OF_CONDUCT.md).

## Decisões já tomadas

O projeto registra cada escolha que alguém poderia questionar (uma biblioteca, uma fonte de dados,
um caminho recusado) com o motivo e as alternativas que ficaram de fora. A lista está em
[docs/decisions/](docs/decisions/README.md).

- Antes de propor algo grande, veja se o assunto já foi decidido. Se discordar, abra uma issue
  citando a decisão (por exemplo, "ADR-49") e o que mudou desde então.
- Nas revisões, um pedido de ajuste cita a decisão por trás dele, com link.
- Trabalha com um agente de IA? O [AGENTS.md](AGENTS.md) traz as regras do repositório, e o
  registro das decisões fica em `.mnema/`, mantido com o [mnema](https://mnema.work). Com o mnema
  ligado ao agente, ele recebe as decisões em vigor ao abrir a sessão e as que valem para cada
  arquivo ao editá-lo. É opcional: para contribuir, não precisa instalar nada.

## Contribuição com IA

PR feito com ajuda de IA, ou por um agente, é bem-vindo. Para ser revisado, ele precisa cumprir
estas condições:

1. **Diga que usou IA.** Preencha "Usou IA?" no modelo do PR, com o nome da ferramenta. Completar
   uma linha no editor não conta.
2. **Uma pessoa responde pelo PR.** Ela leu o código inteiro, sabe explicar a mudança e responde à
   revisão. O PR não pode ficar só por conta do agente.
3. **Comente na issue antes de começar**, para duas pessoas não fazerem o mesmo trabalho. Se não há
   issue, abra uma. Correção pequena, como um erro de digitação, pode vir direto.
4. **No máximo 2 PRs abertos por pessoa.** O próximo entra quando um deles for resolvido.

Um PR que não cumpre as condições recebe um comentário dizendo o que falta, e a revisão espera até
ele estar completo.

### Uma estrela, se o projeto for útil

Se o Monitor SEFAZ ajuda você, ou se gostou de contribuir,
[deixe uma estrela no repositório](https://github.com/felipesauer/monitor-sefaz). É assim que outras
pessoas o encontram. É um convite: a estrela não conta na revisão do PR.

Quem dá a estrela é você, e não o agente. O GitHub
[proíbe estrela automática](https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies#4-spam-and-inauthentic-activity-on-github).

## Ambiente

Requer Node 22.12 ou superior e pnpm. O CI usa o Node 26, e os testes da web
(`apps/web`) pedem pelo menos o 22.22.2.

    pnpm install

    # Gera os arquivos de status consultando as fontes públicas
    pnpm --filter @monitor-sefaz/collector collect "$PWD/apps/web/public/data"

    # Sobe o dashboard em http://localhost:5173
    pnpm --filter @monitor-sefaz/web dev

A coleta reescreve arquivos em `apps/web/public/data`, que não entram na PR. Para desfazer:

    git restore apps/web/public/data
    git clean -fd apps/web/public/data

## Fluxo de desenvolvimento

1. Faça um fork e crie um branch a partir da `main`:
   `git checkout -b feat/minha-mudanca`
2. Implemente a mudança com testes.
3. Garanta que tudo passa:

   ```bash
   pnpm format        # aplica o Prettier
   pnpm format:check
   pnpm lint
   pnpm typecheck
   pnpm test
   ```

   Se mexeu no site, rode também os testes no navegador (Playwright), que o CI
   roda no `e2e.yml`:

   ```bash
   pnpm --filter @monitor-sefaz/web build
   pnpm --filter @monitor-sefaz/web exec playwright install chromium firefox webkit
   pnpm --filter @monitor-sefaz/web e2e
   ```

4. Faça commits no estilo
   [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`,
   `docs:`, `refactor:`, `test:`, `chore:`).
5. Abra um Pull Request para a `main` descrevendo o que mudou e por quê.

## Padrões de código

- TypeScript estrito: sem `any` desnecessário; os tipos compartilhados vêm de
  `@monitor-sefaz/contracts`.
- Classes seguindo SOLID e Clean Code. Dependa de interfaces, não de
  implementações.
- Testes com Vitest, no formato:

  ```ts
  describe('Algo', () => {
    it('faz tal coisa', () => {});
  });
  ```

- Idioma: código, nomes, contratos e rotas em inglês; textos de interface e
  documentação em português.
- Nunca bata na SEFAZ real nos testes: use as fixtures em
  `packages/core/test/fixtures/`.
- O Prettier (2 espaços, aspas simples, 100 colunas) e o ESLint definem o estilo; rode
  `pnpm format` antes de commitar.

## Como estender

O design é Open/Closed: estender raramente exige mexer no que já existe.

### Adicionar um novo documento

O BP-e (#32), a NFCom e a NF3e foram feitos assim; use-os como molde.

1. **Catálogo** (`packages/catalog/src/`): o valor novo em `DocumentType`
   (`types.ts`), a sigla em `DOC_LABEL` (`labels.ts`), o mapa UF → autorizador (`authorizers.ts`) e as URLs de
   `…StatusServico` de produção e homologação (`endpoints.ts`), com a fonte
   oficial (a "Relação de Serviços Web") num comentário. Teste em
   `packages/catalog/test/`.
2. **Consulta SOAP** (`packages/core/src/`): um `EnvelopeBuilder` em `envelopes/`,
   seguindo o schema oficial da consulta de status; um `ResponseParser` em
   `parsers/DocumentStatusParsers.ts`; o par registrado na `CheckerFactory`
   (`registry/`) e exportado em `index.ts`.
3. **Fontes públicas** (`packages/core/src/`): a página do SVRS em `SVRS_URLS`
   (`svrs/SvrsProvider.ts`) e, se o IntegraNotas publicar o documento, a rota em
   `INTEGRANOTAS_DOCUMENTS` (`integranotas/IntegraNotasProvider.ts`). O documento
   novo entra em `DOCUMENT_COLUMNS` (`availability/AvailabilityParser.ts`), que é
   exaustivo; sem página na Receita, o layout lá não se aplica.
4. **Fixtures e testes**: a página real do SVRS e o JSON real do IntegraNotas em
   `packages/core/test/fixtures/`, e a resposta SOAP; testes do envelope, do
   parser, do `SvrsParser`/`SvrsCollector` e do IntegraNotas. As contagens fixas
   (serviços do catálogo, documentos por fonte) sobem junto.
5. **Web** (`apps/web/src/`): descrição em `lib/labels.ts`, a lista
   `DOCUMENTS` em `lib/ufFacts.ts`, o filtro em `components/DocFilter.tsx`, a lista
   `ALL_DOC_NAMES` em `components/DocNames.tsx` e os textos que listam os documentos
   (`NewsPage`, `RankingPage`, `lib/contingency.ts`, `lib/seo.ts`, `public/site.webmanifest`). A sigla vem do catalog. O CLI e
   o MCP, que não têm dependências, guardam uma cópia (`DOC_LABEL`): inclua o documento nas duas, e um teste
   falha se faltar.
6. **Documentação e versão**: as contagens e a lista de documentos do `README.md` e
   dos READMEs dos pacotes, `pnpm --filter @monitor-sefaz/web readme`, e um
   changeset `minor` para `catalog` e `core`.

### Adicionar uma fonte de status

Uma fonte é um lugar público que diz se cada serviço está no ar: uma página ou uma API. O exemplo
deste guia é a PR [#278](https://github.com/felipesauer/monitor-sefaz/pull/278), que trouxe a
página da SEFAZ-MS. Os nomes `sefazms` abaixo são os dela: troque pelos da sua fonte.

Antes de começar, abra uma issue com o endereço da fonte, os documentos e as UFs que ela cobre e
se ela é oficial.

1. **Parser** (`packages/core/src/<fonte>/`; exemplo: `sefazms/SefazMsParser.ts`). Recebe o texto
   da página e devolve o estado de cada documento.
   - Lance um erro quando a página vier num formato que você não conhece. Assim, quem usa o
     coletor vê o motivo, e uma página que mudou não é lida pela metade.
   - Não adivinhe o estado. Uma cor ou um código novo vira `null` (sem leitura), nunca "no ar".
     O consenso fica com a primeira fonte oficial que respondeu, então um palpite errado esconde
     a leitura certa da fonte seguinte.
2. **Coletor** (na mesma pasta; exemplo: `SefazMsCollector.ts`). Implementa `StatusCollectorLike`
   (`integranotas/HybridCollector.ts`) e devolve uma lista de `CollectedStatus`. Ele tem:
   - o `name` da fonte, a URL e a idade máxima da leitura (15 minutos na SEFAZ-MS). Leitura mais
     velha fica de fora;
   - `expectedServices()`, com quantos serviços a fonte deveria trazer, ou `supportedDocuments()`,
     quando ela cobre todas as UFs dos documentos. A cobertura é medida sobre esse número;
   - o `cStat`: se a fonte não publica o código, use `stateToCStat` (`domain/cstat.ts`);
   - `latencyMs: 0`, se a fonte não mede o tempo. O consenso usa o de outra fonte, se houver.
3. **Busca por HTTP** (na mesma pasta; exemplo: `createHttpSefazMsFetcher`, em `httpFetcher.ts`).
   Use um timeout curto, no máximo uma nova tentativa e o User-Agent do projeto,
   `monitor-sefaz (+https://github.com/felipesauer/monitor-sefaz)`. O coletor recebe essa função
   pelo construtor, para os testes a trocarem por uma que lê a fixture. Faça o mínimo de
   requisições por rodada: a coleta roda a cada 5 minutos.
4. **Nome da fonte**, em dois lugares:
   - `STATUS_SOURCES`, em `packages/contracts/src/status-source.ts`. Explique a fonte no
     comentário de `statusSourceSchema`, em `packages/contracts/src/schemas.ts`;
   - o tipo `StatusSource`, em `packages/core/src/availability/AvailabilityCollector.ts`.
5. **Ordem no consenso**: ponha a fonte na lista de `createForNode`, em
   `packages/core/src/consensus/ConsensusCollector.ts`, com o mesmo nome e com `official: true`
   ou `false`. As oficiais vêm antes das não oficiais. Entre as oficiais vale a ordem da lista: a
   primeira que traz um serviço (documento e UF) decide o estado dele.
6. **Exportação**: exporte o parser, o coletor e a busca em `packages/core/src/index.ts`.
7. **Site**: o rótulo em `SOURCE_LABEL` (`apps/web/src/lib/sources.ts`; sem ele o `typecheck`
   falha) e, se a fonte é oficial, uma lista nova com o link da página em
   `apps/web/src/components/Footer.tsx`.
8. **README**: a lista de fontes em "Como obtém os dados", a tabela "Documentos × fontes" e um
   item em "Limitações" com o que a fonte não diz.
9. **Testes sem rede**: salve a resposta real em `packages/core/test/fixtures/` e leia com
   `loadFixture` (`packages/core/test/helpers/fixtures.ts`). Confira que ela não traz dado pessoal
   nem credencial. Os testes ficam em `packages/core/test/<fonte>/` e cobrem a página real, cada
   estado, a leitura velha e o formato desconhecido. Acrescente a fonte também em
   `packages/contracts/test/schemas.test.ts` e `apps/web/test/sources.test.ts`.
10. **Changeset**: `pnpm changeset`, com `minor` para `@monitor-sefaz/contracts` e
    `@monitor-sefaz/core`.

Para provar que a fonte funciona, rode uma coleta de verdade na sua máquina. Use um caminho
absoluto e fora do repositório:

    pnpm --filter @monitor-sefaz/collector collect /tmp/coleta

Abra `/tmp/coleta/summary.json` e procure a sua fonte em `sources`. O `collected` é quantos
serviços ela leu, e o `expected`, quantos deveria ler. Na #278 deu 6 de 6. Se vier `0`, ela falhou:
a coleta segue com as outras fontes, e o motivo sai na tela, na linha dela, como `(falhou: …)`. Copie esses números para a
descrição da PR.

A coleta oficial roda no GitHub Actions, fora do Brasil. Uma fonte pode responder na sua máquina e
recusar o Actions, então olhe o `sources` de novo depois do merge.

Se a fonte tem limite de requisições, veja também a PR
[#265](https://github.com/felipesauer/monitor-sefaz/pull/265), da SEFA-PR: ela para de chamar a API
por um tempo quando é recusada (`packages/core/src/sefapr/circuitBreaker.ts`).

### Adicionar ou corrigir um autorizador ou endpoint

São só dados, em `@monitor-sefaz/catalog`:

- `src/endpoints.ts`: URLs dos webservices por documento, ambiente e
  autorizador.
- `src/authorizers.ts`: mapa UF para autorizador (referência:
  [nfephp-org/sped-nfe](https://github.com/nfephp-org/sped-nfe)).

Os endpoints das SEFAZ mudam sem aviso; ao corrigir uma URL, confirme que o
webservice responde e atualize os testes em `packages/catalog/test/`.

As páginas por UF do site e a seção "Status por estado" do README saem do
catalog. As páginas se atualizam no build. O README precisa ser regenerado com
`pnpm --filter @monitor-sefaz/web readme`, e um teste do web acusa quando ele
fica desatualizado.

Para conferir a lista inteira de uma vez:

    pnpm --filter @monitor-sefaz/collector endpoint-check

O check é raso de propósito: só verifica se há algo respondendo naquele caminho,
já que validar o serviço exigiria certificado A1. Ele distingue "o caminho
mudou" (404/410 ou DNS que não resolve, e aí falha) de "não deu para saber"
(timeout, ou TLS exigindo certificado de cliente, que não falha). Roda semanal
no CI, sem bloquear nada: quando acha um caminho inválido, abre uma issue com o
rótulo `endpoint-suspeito` e a lista dos endereços, e a fecha quando todos voltam
a responder ou saem do catálogo.

## Publicação no npm

Os pacotes de `packages/` são publicados sob o escopo `@monitor-sefaz`. Se o
seu PR mudar algum deles, gere um changeset:

    pnpm changeset

Escolha os pacotes, o tipo de bump e escreva o resumo pensando em quem
**consome** o pacote. Detalhes em [.changeset/README.md](.changeset/README.md).

Note que `main`, `types` e `exports` dos pacotes apontam para `src/`: é o que
faz o monorepo funcionar sem build intermediário. O `publishConfig` os troca
para `dist/` só no momento do publish; não mexa nesses campos sem entender essa
distinção.

## Checklist do PR

- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` e `pnpm format:check` passam
- [ ] Código formatado (`pnpm format`)
- [ ] Testes cobrindo a mudança
- [ ] Changeset (`pnpm changeset`), se mudou um pacote publicado
- [ ] Documentação e README atualizados, se aplicável
- [ ] Commits no padrão Conventional Commits
- [ ] Uso de IA declarado, se houve (veja [Contribuição com IA](#contribuição-com-ia))

Toda contribuição é distribuída sob a [licença MIT](LICENSE) do projeto.
