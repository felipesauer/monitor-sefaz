---
'@monitor-sefaz/contracts': minor
---

`expandCompactHistory` e `expandAllSeries` aceitam `worstState: true`: cada ponto traz também o pior estado até o ponto seguinte, para uma queda curta não sumir num gráfico de um ponto por hora. O `state`, de onde sai a disponibilidade, não muda, e sem a opção o resultado é o de antes. A entrada `lite` passa a ter `recordIncidentRound`.
