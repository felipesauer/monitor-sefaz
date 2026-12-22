---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-a7d0-7000-9bbc-c7a5f9e657db
---

# A disponibilidade de longo prazo sai de contadores diários por serviço (uptime-daily.json, 200 dias), de um arquivo de ocorrências de 90 dias (incidents.json) e de um relatório mensal imutável (monthly-reports.json), cuja restauração é obrigatória na coleta

> Derived from the signed record: this file is a reading of decision 01a298f0-a7d0-7000-9bbc-c7a5f9e657db (ADR-35), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-a7d0-7000-9bbc-c7a5f9e657db` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #124, #128, #138, #241, #242, #255. O histórico de 7 dias não respondia "qual foi a disponibilidade da SEFAZ-SP em novembro?". Cada serviço guarda [leituras no ar, leituras com dado] por dia no horário de Brasília (~4 KB/dia); contingência conta como no ar, sem dado não entra, e 100,00% nunca aparece num mês com queda. incidents.json funde serviços do mesmo autorizador que caíram juntos e alimenta a aba Ocorrências e o ranking mensal. No dia 1º a coleta grava o mês fechado em monthly-reports.json sem nunca recalcular (páginas /relatorios/AAAA-MM/ e feed), porque os arquivos de 200 e 90 dias perdem os meses antigos. monthly-reports.json entrou nos obrigatórios do restore-published-data.sh: se o Pages não responder, é melhor a coleta parar do que apagar meses. O primeiro relatório é o de dezembro de 2026.

## Alternatives Considered

Derivar tudo do history.json de 7 dias (ADR-22): não cobre o mês. Recalcular o relatório a partir dos arquivos de janela: os números de um mês mudariam ou sumiriam com o tempo. Restauração opcional do relatório: uma falha do Pages apagaria os meses gravados.
