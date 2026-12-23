# @monitor-sefaz/catalog

Catálogo dos documentos fiscais eletrônicos brasileiros: qual autorizador atende
cada UF, o endpoint de cada webservice e a tabela de `cStat`.

Sem dependências, sem I/O, são dados estáticos e a lógica de resolução em cima
deles. Faz parte do [Monitor SEFAZ](https://github.com/felipesauer/monitor-sefaz),
mas é útil sozinho para qualquer integração com NF-e, NFC-e, CT-e, MDF-e, DC-e, BP-e, NFCom ou NF3e.

## O problema que resolve

"Para onde eu mando a consulta de NF-e do Acre?" não tem resposta óbvia: o AC não
tem autorizador próprio, quem atende é o SVRS. O Maranhão usa SVAN. O CT-e do
Amapá, de Pernambuco e de Roraima vai para a Sefaz Virtual de São Paulo (SVSP). A
NFC-e usa o mesmo serviço da NF-e, mas na maioria dos estados num host próprio
(`nfce.*`). Em contingência muda de novo. Esse mapeamento costuma acabar
hard-coded e desatualizado em cada projeto.

O `cUF` que `resolve` devolve é sempre o da UF, também quando quem atende é um
autorizador virtual.

## Instalação

    npm i @monitor-sefaz/catalog

## Uso

```ts
import { Catalog, DocumentType, Environment } from '@monitor-sefaz/catalog';

const catalog = new Catalog();

// Quem atende NF-e no Acre?
catalog.resolveAuthorizer(DocumentType.NFe, 'AC'); // 'SVRS'

// Entrada completa: autorizador, URL do webservice e cUF do envelope.
const entry = catalog.resolve(DocumentType.NFe, 'AC', Environment.Production);
// { document: 'NFe', uf: 'AC', authorizer: 'SVRS', environment: 1,
//   cUF: 12, url: 'https://nfe.svrs.rs.gov.br/ws/NfeStatusServico/...' }

// Todas as 27 UFs de um documento, ou os 216 serviços de uma vez.
catalog.list(DocumentType.CTe, Environment.Production); // 27 entradas
catalog.listAll(Environment.Production); // 216 entradas

// Para onde vai a NF-e de SP quando a contingência é ativada?
catalog.resolveContingency(DocumentType.NFe, 'SP'); // 'SVCAN'
catalog.resolveContingency(DocumentType.NFe, 'PR'); // 'SVCRS'

// E o CT-e? SVC-RS para AP, MS, MT, PE, RR e SP; SVC-SP para os demais.
catalog.resolveContingency(DocumentType.CTe, 'SP'); // 'SVCRS'
catalog.resolveContingency(DocumentType.CTe, 'PR'); // 'SVCSP'

// O EPEC da NF-e é rejeitado no PR e na PB desde 05/10/2026.
catalog.isEpecBlocked(DocumentType.NFe, 'PR'); // true
// E no PR a SVC-RS da NF-e fica ativa por tempo indeterminado.
catalog.isContingencyAlwaysActive(DocumentType.NFe, 'PR'); // true
```

Só NF-e e CT-e usam SVC; para os demais documentos, que têm contingência off-line ou EPEC,
`resolveContingency` devolve `null`.

Dados e constantes também são exportados diretamente:

```ts
import {
  ALL_UFS, // as 27 siglas
  CSTAT, // { 107: 'Serviço em Operação', ... }
  CSTAT_OPERATIONAL, // 107
  CSTAT_SLOWDOWN, // 108
  CSTAT_DOWN, // 109
  REGIONS, // as 5 regiões, na ordem do IBGE
  UF_AUTHORIZERS, // mapa documento → UF → autorizador
  UF_CONTINGENCY_AUTHORIZERS, // mapa documento → UF → SVC (NF-e e CT-e)
  UF_INFO, // nome, código IBGE e região de cada UF
  UFS_WITH_SVC_ALWAYS_ACTIVE, // UFs com o SVC sempre ativo, por documento
  UFS_WITHOUT_EPEC, // UFs em que o EPEC é rejeitado, por documento
} from '@monitor-sefaz/catalog';
```

## Ambientes

`Environment.Production` (1) e `Environment.Homologation` (2), os valores
numéricos coincidem com o `tpAmb` da SEFAZ, então dá para usar o enum direto na
montagem do envelope.

## Aviso

Endpoints de webservice mudam sem aviso prévio. O repositório roda uma
verificação periódica, mas **valide antes de usar em produção** e
[abra uma issue](https://github.com/felipesauer/monitor-sefaz/issues) se algum
estiver desatualizado.

Projeto independente, sem afiliação com a SEFAZ ou a Receita Federal.

## Licença

[MIT](LICENSE) © Felipe Sauer
