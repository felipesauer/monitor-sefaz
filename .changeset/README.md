# Changesets

Este diretório controla o versionamento e a publicação dos pacotes em
`packages/` no npm, sob o escopo `@monitor-sefaz`.

Os quatro **apps** (`api`, `collector`, `web`, `worker`) estão em `ignore`: são
deployáveis, não bibliotecas, e não vão para o registry.

## Ao abrir um PR que muda um pacote publicado

    pnpm changeset

Escolha os pacotes afetados, o tipo de bump (patch/minor/major) e escreva um
resumo em uma linha. Ele vira a entrada do CHANGELOG, então descreva a
mudança para quem **consome** o pacote, não para quem revisa o diff.

Commite o arquivo `.md` gerado junto com o PR. Um PR que só mexe em app ou em
documentação não precisa de changeset.

## Ao publicar

O merge de um PR com changesets faz o workflow `release.yml` abrir (ou
atualizar) um PR "Version Packages" com os bumps e os CHANGELOGs. Fazer merge
desse PR publica no npm.

## Publicação confiável no npm

O npm encerra a publicação direta com tokens que dispensam o 2FA em 28 de
fevereiro de 2027 (issue #363). O `release.yml` já está pronto para a
publicação confiável (trusted publishing): o job `release` tem
`id-token: write`, confere se o npm é o 11.5.1 ou mais novo, e o npm tenta o
OIDC antes do `NPM_TOKEN`. Falta o cadastro, que só quem mantém a conta do npm
faz.

1. Em cada um dos seis pacotes (`catalog`, `cli`, `contracts`, `core`, `mcp` e
   `notifier`), abra `https://www.npmjs.com/package/@monitor-sefaz/<pacote>/access`,
   seção _Trusted Publisher_, GitHub Actions:
   - Organization or user: `felipesauer`
   - Repository: `monitor-sefaz`
   - Workflow filename: `release.yml`
   - Environment name: vazio
   - Allowed actions: marque também `npm publish`.
2. Publique uma versão pelo fluxo normal (merge do PR "Version Packages").
3. Confira na página do pacote que a versão nova saiu com publicação
   confiável. Só então apague o segredo `NPM_TOKEN` do repositório e a linha
   `NODE_AUTH_TOKEN` do `release.yml`. Antes disso, não: o token é a rede de
   segurança enquanto um dos seis pacotes ainda não tiver o cadastro.

Documentação: https://github.com/changesets/changesets
