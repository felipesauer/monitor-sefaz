---
status: accepted
date: 2026-12-07
mnema-decision: 01a250ed-fdf3-7000-90b2-0975a7669ff9
---

# O IntegraNotas passa a ser lido pela rota pública nova /api/sefaz/<doc>, com parse estrito do formato estados[].situacao

> Derived from the signed record: this file is a reading of decision 01a250ed-fdf3-7000-90b2-0975a7669ff9 (ADR-25), not the source of truth. Change the decision in the record, never here; `mnema show 01a250ed-fdf3-7000-90b2-0975a7669ff9` and `mnema verify` say what the record holds.

## Decision Outcome

A rota antiga (/doc/sefaz/monitor/<doc> com X-Requested-With) passou a devolver o HTML do site novo, e o IntegraNotas zerava em toda coleta. Sem ele, cada timeout intermitente do SVRS a partir do runner deixava só a página da Receita (81 de 216) e a guarda de piso derrubava cerca de 5% das execuções do collect.yml. A rota nova é documentada pelo próprio IntegraNotas como pública e sem token, cobre os mesmos seis documentos e traz a situação já classificada (normal, instavel, lenta, parada, contingencia), o que dispensa o mapeamento por cor. O parse segue estrito: sem a lista de estados, ou com uma entrada sem uf/situacao, a fonte lança, para o consenso não confundir a fonte quebrada com cobertura vazia. Uma situação desconhecida vira Error, e não operacional. A troca da assinatura de mapIntegraNotasState vai num minor do core.

## Alternatives Considered

Baixar o piso de cobertura: esconderia a perda da fonte e publicaria snapshots com metade das UFs. Tirar o IntegraNotas do consenso: o SVRS ficaria sem fallback e as falhas continuariam. Aumentar timeout/tentativas do SVRS: ataca o sintoma, alonga as execuções e não devolve a cobertura das UFs que o SVRS não publica. Manter mapIntegraNotasState com a assinatura antiga ao lado da nova: o formato antigo não existe mais, então só deixaria código morto exportado.
