# Política de Segurança

## Versões suportadas

Por ser um projeto em evolução, apenas a versão mais recente da branch `main`
recebe correções de segurança.

| Versão                | Suporte |
| --------------------- | ------- |
| `main` (mais recente) | Sim     |
| versões anteriores    | Não     |

## Reportando uma vulnerabilidade

Não abra uma issue pública para falhas de segurança.

Use o canal privado do GitHub:

1. Acesse a aba
   [Security → Report a vulnerability](https://github.com/felipesauer/monitor-sefaz/security/advisories/new)
   do repositório (GitHub Security Advisories).
2. Descreva a falha, o impacto e, se possível, passos para reproduzir.

Se preferir, abra uma issue sem detalhes sensíveis apenas pedindo um canal de
contato privado.

Resposta esperada: confirmação de recebimento em alguns dias e um plano de
correção combinado de forma responsável (coordinated disclosure) antes da
publicação dos detalhes.

## Escopo e modelo de ameaça

Pontos relevantes ao avaliar a segurança deste projeto:

- Dados públicos: o modo padrão apenas lê fontes públicas (a lista está em
  [Como obtém os dados](README.md#como-obtém-os-dados)). Não há autenticação nem
  dados de contribuintes.
- Certificado A1: usado somente no modo `soap` opcional, lido de um arquivo
  local (`SEFAZ_CERT_PATH`) e nunca versionado nem transmitido a terceiros.
  Nunca faça commit de arquivos `.pfx` ou `.p12`, nem de senhas.
- Servidores da SEFAZ: o modo `soap` confere o certificado do servidor com as raízes do
  Node e a cadeia SSL da ICP-Brasil. `SEFAZ_TLS_VERIFY=false` desliga a conferência.
- Segredos: mantenha tokens e credenciais fora do repositório; use variáveis de
  ambiente ou secrets do GitHub Actions. O arquivo `.env` é ignorado pelo git.
- Sem coleta de dados de usuários: a SPA é estática e não rastreia visitantes.
  A exceção são os avisos no navegador, que a pessoa liga por UF: o navegador manda
  ao Worker a assinatura de push dele (o endereço do serviço de push e as chaves da
  assinatura) e as UFs escolhidas, que ficam no Workers KV até a pessoa desligar os
  avisos, o serviço de push dar a assinatura como vencida ou passarem 180 dias sem o
  navegador reenviá-la. O IP só é usado nos limites de pedidos e não é guardado: o
  limite por dia conta por faixa, entre 1.024, e uma faixa não leva de volta ao IP.

## Reconhecimento

Pesquisadores que reportarem vulnerabilidades de forma responsável serão
creditados, se desejarem, nas notas da correção.
