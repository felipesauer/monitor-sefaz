---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-fd19-7000-b905-089d66ab1ae0
---

# O site adota a identidade e o protótipo visual novos (índigo, Space Grotesk só nos títulos, faixa escura com números, cartões, esqueletos) e navega entre páginas sem recarregar, sobre o HTML pré-renderizado, com páginas próprias para SVRS, SVAN e SVSP

> Derived from the signed record: this file is a reading of decision 01a298f0-fd19-7000-b905-089d66ab1ae0 (ADR-43), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-fd19-7000-b905-089d66ab1ae0` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #179, #183 a #227, #212, #230, #234, #247, #248, #250, #252, #254, #257. Complementa o ADR-18 (grade de cards) e o ADR-20 (cabeçalho). A fonte é um subconjunto latino de 22 KB servido pelo site, font-display optional com preload, sem CLS. A navegação (Root.tsx) intercepta links internos com pushState, carrega o código da página sob demanda com prefetch no hover e cuida de rolagem, foco e metadados; o HTML pré-renderizado segue igual para SEO; ficam de fora teclas modificadoras, target, download, outro domínio, arquivos e âncora na mesma página. Os botões Atualizar agora e Pausar saíram do topo (o polling segue a cada 1 min). /svrs/, /svan/ e /svsp/ mostram o ambiente virtual inteiro (estados atendidos, quedas de 90 dias, saída de contingência).

## Alternatives Considered

Cada página como HTML separado com recarga (antes da #212): baixava os dados de novo e o layout pulava. Ver ambiente virtual estado por estado: sem visão do autorizador como um todo.
