---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-a776-7000-a7b1-969530d98da3
supersedes: ADR-3
---

# A NFS-e Nacional entra no escopo, medida só por sonda de disponibilidade nas APIs Sefin e ADN (produção e produção restrita), sem emitir nota, com página própria, avisos e relatório mensal

> Derived from the signed record: this file is a reading of decision 01a298f0-a776-7000-a7b1-969530d98da3 (ADR-34), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-a776-7000-a7b1-969530d98da3` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #238, #240, #245, #255 (16/12/2026). A NFS-e Nacional ficou obrigatória para boa parte dos municípios e não aparecia no monitor. A coleta abre a página pública de documentação de cada API, no mesmo servidor que recebe as notas, e mede conexão, TLS e resposta: abaixo de HTTP 500 conta como no ar, acima de 5 s é lenta, 5xx, recusa ou 15 s sem resposta é fora do ar; um alerta TLS pedindo certificado de cliente (o ADN) prova que o servidor está no ar (#240). Saídas nfse.json, nfse-window.json (pelo cache do Actions) e nfse-daily.json (200 dias). Avisos só em produção e só depois de 2 rodadas seguidas fora (~10 min): NFSE_DOWN/NFSE_RECOVERED no notifier, chave NFSE no push e RSS nfse-nacional/feed.xml. Página /nfse-nacional/ ligada pelo rodapé. Supera o ADR-3 de 10/11 (NFS-e fora do escopo), id 01a17a19-dd08-7000-99cb-966f29941b9b: as NFS-e municipais continuam fora; entra só o ambiente nacional, e por disponibilidade, não por cStat.

## Alternatives Considered

Consultar status por webservice com emissão ou consulta real: a API exige certificado A1, que o projeto não tem (ver o ADR-3 do certificado). Avisar na primeira rodada fora: uma rodada sozinha costuma ser a rede de quem mede. Tratar o alerta TLS do ADN como fora do ar: deu falso fora do ar na primeira coleta.
