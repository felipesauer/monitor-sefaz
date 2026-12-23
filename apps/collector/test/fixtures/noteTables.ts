import type { Cell, Rule } from '../../src/noteTable.js';

/**
 * Tabelas "Histórico de atualizações" tiradas de PDFs reais: só os textos e os traços da
 * página dela, com a posição, sem o PDF. Uma linha por item: `x|y|largura|texto` nos
 * textos e `x1|x2|y` nos traços.
 */
function table(
  pages: readonly string[],
  rules: readonly string[]
): { pages: Cell[][]; rules: Map<number, Rule[]> } {
  const lines = (block: string) => block.split('\n').filter(Boolean);
  return {
    pages: pages.map((block) =>
      lines(block).map((line) => {
        const [x, y, width, ...str] = line.split('|');
        return { x: Number(x), y: Number(y), width: Number(width), str: str.join('|') };
      })
    ),
    rules: new Map(
      rules.map((block, page) => [
        page,
        lines(block).map((line) => {
          const [x1, x2, y] = line.split('|').map(Number);
          return { x1: x1!, x2: x2!, y: y! };
        }),
      ])
    ),
  };
}

/** A tabela da NT 2026.008 v1.02 da NF-e, com as datas trocadas riscadas. */
export const NFE_TABLE = table(
  [
    `
70.9|797.2|135.6|Nota Fiscal Eletrônica - NF-e
70.9|785.6|59.9|NF-e / NFC-e
133.7|785.6|5.5|–
142|785.6|63.9|Valor Líquido
70.9|776|46.3|NT 2026.008
476.6|49.9|28.1|Página
507.2|49.9|5|3
514.8|49.9|2.5|/
519.7|49.9|5|8
70.9|746.9|286.9|Histórico de Alterações / Cronograma
76.3|711.9|27.3|Versão
197.1|711.9|98.4|Histórico de atualizações
394.8|711.9|47.9|Implantação
391.6|700.4|54.2|Homologação
465.3|711.9|47.9|Implantação
470.4|700.4|37.8|Produção
82.8|682.9|14.3|1.00
114.5|681.9|258|- Criação dos campos que representam os valores líquidos do produto.
114.5|670.5|238.6|- Criação do campo para informar o ICMS previsto no Pagamento
128.7|659|43.2|Antecipado.
114.5|647.6|254.4|- Regras de validação incluídas: I11c-10, I11c-20, NB01-10, NB01-20,
128.7|636.1|73.3|W01a-10, W01a-20.
114.5|624.6|221.9|- Regras de validação alteradas: B25-80, VB01-10, VB01-20.
114.5|613.2|159|- Regras de validação removidas: UB16-10.
398.2|681.9|41|05/10/2026
390.4|670.5|56.5|Até 26/10/2026
468.8|681.9|41|03/11/2026
468.8|670.5|41|16/11/2026
82.8|601.5|14.3|1.00
114.5|600.7|145.5|- Regra de validação incluída: NB01-30.
398.2|600.7|41|01/02/2027
468.8|600.7|41|01/03/2027
82.8|589.1|14.3|1.01
114.5|588.2|245.9|- Alteração das datas de implantação em Homologação e Produção
128.7|576.7|77.9|(exceto RV NB01-30)
390.4|588.2|56.5|Até 26/10/2026
468.8|588.2|41|16/11/2026
82.8|565.2|14.3|1.01
114.5|564.2|53.7|- Retirado item
170.5|564.2|197.2|“Composição do valor do produto com informações de
128.7|552.8|44.1|IBS e CBS”.
417.3|564.2|2.7|-
487.9|564.2|2.7|-
82.8|541.2|14.3|1.01
114.5|540.3|190.9|- Regras de validação alteradas: VB01-10, VB01-20.
388.9|540.3|59.8|Implementação
405.9|528.8|25.6|Futura
459.5|540.3|59.8|Implementação
476.5|528.8|25.6|Futura
82.8|517.3|14.3|1.02
114.5|516.3|173.1|Alteração da data de implantação em Produção
127.7|504.8|155.4|(exceto RV NB01-30, VB01-10 e VB01-20)
417.3|516.3|2.7|-
468.8|516.3|41|14/12/2026`,
  ],
  [
    `
70.9|109.1|727.8
110.1|383.5|727.8
384.4|454.1|727.8
455|524.6|727.8
398.2|439.3|684.2
468.8|509.9|684.2
468.8|509.9|672.8
70.9|109.1|691.8
110.1|383.5|691.8
384.4|454.1|691.8
455|524.6|691.8
70.9|109.1|610.5
110.1|383.5|610.5
384.4|454.1|610.5
455|524.6|610.5
468.8|509.9|590.5
70.9|109.1|598.1
110.1|383.5|598.1
384.4|454.1|598.1
455|524.6|598.1
70.9|109.1|574
110.1|383.5|574
384.4|454.1|574
455|524.6|574
70.9|109.1|550.1
110.1|383.5|550.1
384.4|454.1|550.1
455|524.6|550.1
70.9|109.1|526.1
110.1|383.5|526.1
384.4|454.1|526.1
455|524.6|526.1
70.2|109.1|502.2
109.3|383.5|502.2
383.7|454.1|502.2
454.3|524.6|502.2`,
  ]
);

/** A tabela da NT conjunta 2025.001 v1.00 (MDF-e, DC-e e outros): cabeçalho quebrado no hífen. */
export const JOINT_TABLE = table(
  [
    `
553.6|16.3|6|3
28.3|743.2|287|Histórico de Alterações / Cronograma
32.6|708.2|27.3|Versão
181.8|708.2|98.4|Histórico de atualizações
402.5|708.2|63.9|Implantação Ho-
412.7|696.7|43.4|mologação
482.2|708.2|66.6|Implantação Pro-
503.3|696.7|24.1|dução
38.3|672.2|15.9|1.00
75|677.5|4.6|
93|677.5|170.1|Versão inicial da NT Conjunta sobre CNPJ Alfa
413.9|672.2|40.9|06/04/2026
494.9|672.2|40.9|06/07/2026`,
  ],
  [
    `
23|477.2|724.1
477.2|554.3|724.1
23|477.2|688.2
477.2|554.3|688.2
22.3|476.5|663.6
476.5|554.3|663.6`,
  ]
);

/** A tabela da NT 2026.005 v1.01 da NFCom. */
export const NFCOM_TABLE = table(
  [
    `
56.8|820.2|27.7|Projeto
56.8|809.2|441.7|Nota Fiscal Fatura de Serviços de Comunicação Eletrônica - Reforma Tributária do Consumo
56.8|799.6|68.7|NT 2026.005 v1.01
485.5|37.3|28.1|Página
516.1|37.3|5|3
523.7|37.3|2.5|/
528.6|37.3|10|12
56.6|764.6|287|Histórico de Alterações / Cronograma
61.6|737.6|21.9|Versão
200.6|737.6|78.8|Histórico de atualizações
405.3|737.6|38.3|Implantação
402.8|728.4|43.4|Homologação
478.8|737.6|38.3|Implantação
482.9|728.4|30.3|Produção
66.1|718.2|12.8|1.00
99|718.2|209.4|Criação de campos da tributação de IBS e da CBS no Simples Nacional
66.1|699.8|12.8|1.00
99|699.8|128.8|Aplicação da Regras de Validação desta NT
66.1|681.5|12.8|1.00
99|676.9|82.5|Evento de Tributação do SN
400.6|681.5|47.8|Implementação
414.2|672.4|20.5|Futura
474|681.5|47.8|Implementação
487.8|672.4|20.5|Futura
66.1|663.1|12.8|1.01
99|660|210.8|Ajusta datas de produção da criação dos campos e Regras de validação
407.2|663.1|34.7|Implantada
481.6|663.1|32.9|14/12/2026
56.6|630.8|6.7|1
78.2|630.8|62|Introdução
56.6|613|482|Esta Nota Técnica tem por objetivo disciplinar as adequações adicionais nos leiautes da NFCom, necessárias à
56.6|597.5|481.9|implementação das disposições decorrentes da Reforma Tributária do Consumo, regulamentada pela Lei Complementar
56.6|582|393.1|nº 214/2025, aplicáveis às operações realizadas por contribuintes optantes pelo Simples Nacional.
56.6|550.9|482|As alterações apresentadas visam viabilizar a apuração assistida do Simples Nacional, por meio da captura estruturada,
56.6|535.3|482|em nível de item do documento fiscal eletrônico, das informações indispensáveis ao cálculo da Receita Bruta do Simples
56.6|519.8|482|Nacional (RBSN) e da receita bruta acumulada nos doze meses antecedentes ao mês anterior ao do período de apuração
56.6|504.4|482|(RBT12), bem como ao cálculo do Imposto sobre Bens e Serviços (IBS) e da Contribuição sobre Bens e Serviços (CBS)
56.6|488.8|98.6|no âmbito desse regime.
56.6|457.8|481.9|Para atender a esse objetivo, esta Nota Técnica estabelece a inclusão de novos campos e regras de validação destinados
56.6|442.2|48.5|a identificar:
78.2|426.7|356.8|• a situação cadastral e o enquadramento do contribuinte no âmbito do Simples Nacional;
78.2|411.1|370.9|• a adequada classificação tributária das operações para fins de incidência do IBS e da CBS;
78.2|395.6|281.8|• informações do IBS e da CBS para tributação pelo Simples Nacional.
56.6|364.6|333.4|Adicionalmente, esta Nota Técnica cria o evento fiscal específico denominado “
390|364.6|148.5|Evento de Tributação do Simples
56.6|349.1|37.6|Nacional
94.3|349.1|45.6|” (tpEvent =
141.8|349.1|30|412140
172|349.1|103.9|). Este evento será gerado
277.8|349.1|74|automaticamente
353.7|349.1|184.8|pela Administração Tributária, com a finalidade
56.6|333.6|232.2|de apoiar ações de conformidade das informações fiscais.`,
  ],
  [
    `
51.4|463.4|745.6
463.4|533.3|745.6
51.4|463.4|726.2
463.4|533.3|726.2
50.6|462.7|654.6
462.7|533.3|654.6`,
  ]
);

/** A tabela da NT 2025.001 v1.14b do CT-e: a tabela segue na página seguinte. */
export const CTE_TABLE = table(
  [
    `
71|799|27.7|Projeto
71|788|352.6|Conhecimento de Transporte Eletrônico - Reforma Tributária do Consumo
71|778.3|75.7|NT 2025.001 v1.14 b
471.5|50|28.1|Página
502.1|50|5|3
509.6|50|2.5|/
514.6|50|10|21
70.9|743.2|287|Histórico de Alterações / Cronograma
71.8|720.2|27.3|Versão
193.8|720.2|98.5|Histórico de atualizações
392.6|720.2|47.9|Implantação
389.5|708.8|54.2|Homologação
461.9|720.2|47.9|Implantação
467|708.8|37.8|Produção
78.2|697.2|14.3|1.00
110.6|696.6|4.1|
128.6|696.6|152.5|Previsão das informações do IBS/CBS no CTe
110.6|680.5|4.1|
128.6|680.5|234.8|Alteração de regras do CTeOS Transporte Valores exigir UF e Mun Fim
110.6|664.4|4.1|
128.6|664.4|237.5|Alteração das regras do CTe Simplificado para limitar em apenas um fim
128.6|649|42.6|de prestação
110.6|632.8|4.1|
128.6|632.8|110.8|Alteração no leiaute do Dutoviário
110.6|616.7|4.1|
128.6|616.7|207.1|Exceção para não exigir evento de prestação em desacordo na
128.6|601.2|100.4|substituição de tomador do EX
110.6|585.1|4.1|
128.6|585.1|174.6|Preparação das Expressões Regulares do CNPJ Alfa
110.6|569|4.1|
128.6|569|101.6|Eliminação da SVC para GTVe
110.6|553|4.1|
128.6|553|146.9|Inclusão da DCe nos documentos originários
110.6|536.8|4.1|
128.6|536.8|229.6|Ampliação do código de retorno das mensagens suportar até 4 dígitos
78.2|521.3|14.3|1.01
110.6|520.7|4.1|
128.6|520.7|214.6|Correções e orientações sobre aplicação das regras de validação
110.6|504.6|4.1|
128.6|504.6|121.4|Renumeração das regras de rejeição
110.6|488.5|4.1|
128.6|488.5|123.9|Ajuste no grupo de Tributação regular
110.6|472.3|4.1|
128.6|472.3|181.3|Ajuste na regra do CTe Complementar para Multimodal
77.8|456.8|14.3|1.02
109.7|456.2|4.1|
127.7|456.2|197.7|Ajustes nas regras do crédito presumido e tributação regular
109.7|440.2|4.1|
127.7|440.2|221.1|Ajuste nas regras para Crédito Presumido Condição Suspensiva no
127.7|424.7|89.8|grupo do crédito presumido
77.8|408.1|14.3|1.03
109.7|407.5|4.1|
127.7|407.5|231.7|Ajustes nas regras de compras governamentais, redução de alíquota e
127.7|392|65.1|valores de IBS/CBS
109.7|376|4.1|
127.7|376|155.1|Correção no schema dos eventos tipos básicos
77.8|359.5|14.3|1.04
109.7|358.9|4.1|
127.7|358.9|149.2|Ajustes em regras de validação e mensagens
77.8|342.4|14.3|1.05
109.7|341.8|4.1|
127.7|341.8|226|Ajuste na regra de compras governamentais e exigência do grupo de
127.7|326.3|61.5|tributação para SN
109.7|310.2|4.1|
127.7|310.2|237.1|Novo grupo de informações da tributação para compras governamentais
74.6|293.6|20.4|1.05 a
109.7|293|4.1|
127.7|293|135.9|Correção de datas no texto da introdução
75.5|276.6|18.8|1.05b
109.7|276|4.1|
127.7|276|156.6|Correção em nome de campos citados nas RVs
77.8|260.4|14.3|1.06
109.7|259.8|4.1|
127.7|259.8|144|Novas regras de validação complementares
109.7|243.7|4.1|
127.7|243.7|79.4|Inclusão do campo vIBS
109.7|227.6|4.1|
127.7|227.6|201.8|Ajuste na expressão regular do qrcode prevendo o CNPJ Alfa
77.8|211.1|14.3|1.07
109.7|210.5|4.1|
127.7|210.5|156.6|Campo vIBS passa a ser obrigatório no schema
77.8|195|14.3|1.08
109.7|194.4|4.1|
127.7|194.4|231.1|Alteração da regra de validação 004-a para verificar no cClassTrib sua
127.7|178.9|107.5|aplicabilidade ao modelo de DFe
109.7|162.8|4.1|
127.7|162.8|158.3|Correção na posição do campo vIBS no schema
109.7|146.8|4.1|
127.7|146.8|165.6|Correção na obrigatoriedade das regras 038 e 044
74.6|131.2|20.4|1.08 a
109.7|130.6|4.1|
127.7|130.6|160|Ajuste na redação da regra de total geral do DFe`,
    `
71|799|27.7|Projeto
71|788|352.6|Conhecimento de Transporte Eletrônico - Reforma Tributária do Consumo
71|778.3|75.7|NT 2025.001 v1.14 b
471.5|50|28.1|Página
502.1|50|5|4
509.6|50|2.5|/
514.6|50|10|21
73.1|748.8|14.3|1.09
105.8|748.2|4.1|
123.8|748.2|102.5|Ajustes na regra do diferimento
105.8|732.1|4.1|
123.8|732.1|235.5|Altera data de exigência do grupo IBSCBS em homologação para 03/11
73.1|716.5|14.3|1.10
105.8|715.9|4.1|
123.8|715.9|245.3|Exclusão do grupo de informações do crédito presumido por não se aplicar
123.8|700.4|114|aos cClassTrib associados ao DFe
105.8|684.4|4.1|
123.8|684.4|247|Criação do indicador de doação e do grupo de Estorno de crédito vinculado
123.8|668.9|202.2|a um novo indicador na tabela cClassTrib para esta finalidade
71|653.4|18.4|1.11a
105.8|652.8|4.1|
123.8|652.8|250.2|Correção na regra de validação do CBS, permitindo alíquota zero para a CBS
123.8|637.2|184.7|em operações específicas dentro de áreas incentivadas.
105.8|605.6|4.1|
123.8|605.6|188.3|Ajuste na explicação da regra de valor do tributo negativo
73.1|579|14.3|1.12
105.8|578.4|4.1|
123.8|578.4|152.3|Esclarecimento do preenchimento do vTotDFe
70.1|562.3|20.4|1.12 a
105.8|561.7|4.1|
123.8|561.7|151.3|Correção da validação da redução de alíquota
392.6|562.3|45.9|Já implantado
462.5|562.3|45.9|Já implantado
73.1|544.7|14.3|1.13
105.8|544.1|4.1|
123.8|544.1|247.7|Criação de regra específica para exigir vTotDFe quando informado IBSCBS
397.2|544.7|36.8|03/02/2026
467|544.7|36.8|02/03/2026
73.1|528.1|14.3|1.14
105.8|527.5|4.1|
123.8|527.5|250.2|Inclusão de campos do tipo de operação e DFe referenciado nas compras
123.8|511.9|52.4|governamentais
70.1|496.4|20.4|1.14 a
105.8|495.8|4.1|
123.8|495.8|176.3|Ajuste nas mensagens de validação das compras gov
397.2|496.4|36.8|06/04/2026
467|496.4|36.8|04/05/2026
70.9|479.8|18.8|1.14b
105.8|479.2|4.1|
123.8|479.2|208.3|Novas regra de validação para o CTe Aquaviário de cabotagem
397.2|479.8|36.9|04/05/2026
460.4|479.8|49.9|Até 15/05/2026
70.9|446.6|51.6|Observação
122.5|446.6|402.3|: No ambiente de produção, os campos ficam à disposição desde 20 de outubro, validados apenas se
70.9|431.2|453.7|informados. No ambiente de homologação os campos da reforma tributária estarão à disposição desde julho,
70.9|415.6|131.7|validados apenas se informados.`,
  ],
  [
    `
70.3|460.8|771
460.3|595.3|771
65.6|453.6|730.1
453.6|519.2|730.1
65.6|453.6|706.2
453.6|519.2|706.2
65.6|443.6|417.1
443.6|507.5|417.1
65.6|443.6|368.4
443.6|507.5|368.4
65.6|443.6|351.2
443.6|507.5|351.2
65.6|443.6|302.5
443.6|507.5|302.5
65.6|443.6|285.5
443.6|507.5|285.5
65.6|443.6|220.1
443.6|507.5|220.1
64.9|442.9|123
442.9|507.5|123`,
    `
70.3|460.8|771
460.3|595.3|771
60.2|452.9|757.7
452.9|519.2|757.7
60.2|452.9|553.7
452.9|519.2|553.7
59.5|452.2|471
452.2|519.2|471`,
  ]
);
