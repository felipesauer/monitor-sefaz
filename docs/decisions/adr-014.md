---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c837-2d4e-7000-8759-aee3d532a7c1
---

# Camada de detalhe lê as páginas já baixadas pelo consenso, só para o documento dono de cada página, com uma linha por fonte

> Derived from the signed record: this file is a reading of decision 01a1c837-2d4e-7000-8759-aee3d532a7c1 (ADR-14), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c837-2d4e-7000-8759-aee3d532a7c1` and `mnema verify` say what the record holds.

## Decision Outcome

Implementação da ADR-2 (camada de detalhe autorizador × ambiente × serviço). (1) O consenso já baixa, a cada 5 min, as páginas do SVRS e da Receita de onde o detalhe sai; baixá-las de novo aumentaria em ~70% a carga sobre portais públicos. Por isso createForNode grava as páginas da rodada num PageLog, e o DetailCollector as lê de lá; as únicas buscas a mais são as duas páginas de homologação da Receita (NF-e e CT-e), que o consenso não usa. (2) O detalhe só sai para o documento dono de cada página: o DC-e usa a página do MDF-e no SVRS e a NFC-e usa a da NF-e na Receita, e repetir aquelas operações com o nome de outro documento seria inventar um dado. (3) Cada fonte tem sua linha (source svrs ou availability), sem fundir SVRS e Receita no mesmo autorizador: as duas publicam operações e nomes diferentes, e o painel mostra de onde veio cada estado. (4) Os nomes das operações são os da fonte; o mojibake dos cabeçalhos da Receita (página UTF-8 decodificada como latin-1) é desfeito só nos rótulos, sem mudar a decodificação que o parse de status usa. Resultado medido numa coleta real: 51 linhas, 324 operações, ~30 KB.

## Alternatives Considered

Buscar as páginas de novo no DetailCollector: recusado pela carga extra nos portais públicos. Fundir as fontes numa linha por autorizador: recusado porque esconde de onde vem cada estado e mistura vocabulários de operação diferentes. Normalizar os nomes das operações num vocabulário único (Autorização, Consulta, Eventos…): adiado para a D2, que decide a apresentação; o dado guarda o rótulo original. Trocar a decodificação do provider da Receita para UTF-8: recusado por ora, porque mexe no parse de status em produção sem necessidade.
