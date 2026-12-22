---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c8af-c18d-7000-8e4a-052811cedd15
---

# Refinos do painel a partir de status pages de referência: ocorrências derivadas do histórico por autorizador, manutenção do SVRS, horário de Brasília, Panorama abaixo do mapa e card compacto

> Derived from the signed record: this file is a reading of decision 01a1c8af-c18d-7000-8e4a-052811cedd15 (ADR-19), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c8af-c18d-7000-8e4a-052811cedd15` and `mnema verify` say what the record holds.

## Decision Outcome

Depois de olhar GitHub Status, Linear, Cloudflare, os monitores TecnoSpeed e Oobj e o portal do SVRS, o painel ganhou:
- Ocorrências recentes derivadas do próprio histórico (sem cadastro manual). Trechos seguidos fora do ar ou instáveis de cada serviço, juntando os do mesmo autorizador e documento que se sobrepõem (janela de 15 min). "Sem dados" não conta, porque é falha da fonte e não da SEFAZ.
- Aviso da janela de manutenção que o SVRS publica (domingos, 7h–9h).
- Todos os horários fixos no fuso de Brasília (America/Sao_Paulo).
- Legenda junto do Panorama, disponibilidade de 24h por estado e lista compacta como alternativa aos cards.
- Panorama e Ocorrências abaixo do mapa, com o resumo "Brasil agora" ao lado do mapa.
- Card compacto que cabe em ~140 px, para 8 documentos lado a lado sem cortar texto.
Revisado com capturas reais em desktop e celular, nos temas claro e escuro. O mantenedor aprovou o resultado na demo local.

## Alternatives Considered

Feed RSS/Atom das ocorrências: fica para depois, porque o coletor precisaria gerar o arquivo. Janela de confirmação antes de marcar "fora", como o amarelo de 10 min da TecnoSpeed: mexe no consenso e fica para outra decisão. Histórico de 90 dias como o GitHub: hoje o KV guarda 72h. Contar "Sem dados" como ocorrência: confundiria falha da fonte com queda da SEFAZ. Horário no fuso do navegador: quem emite nota pensa no horário de Brasília, e o SVRS publica nele.
