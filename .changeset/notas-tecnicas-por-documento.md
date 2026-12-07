---
'@monitor-sefaz/core': minor
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/notifier': patch
---

As Notas Técnicas passam a vir de todos os documentos do monitor, cada uma com o documento a que se refere: NF-e/NFC-e, NF3e e NFCom do portal da NF-e; CT-e e BP-e do portal do CT-e; MDF-e e DC-e do portal DF-e do SVRS.

- `core`: `TechnicalNote` ganha `document` e `publishedAt`. O `TechnicalNotesProvider` lê as listas de `TECHNICAL_NOTES_SOURCES` em paralelo (uma que falha não derruba as outras) e ganha `fetchWithDiagnostics`. Novos: `parseSvrsTechnicalNotes`, `publishedAtFromTitle`, `ctePortalDocumentOf`. `parseTechnicalNotes` aceita a base dos links e devolve `publishedAt`.
- `contracts`: `technicalNoteSchema` ganha `document` e `publishedAt`, opcionais (os arquivos antigos seguem válidos). Novos: `technicalNoteSortKey` e `compareTechnicalNotes`, para ordenar da mais recente para a mais antiga.
- `notifier`: a mensagem de `TECHNICAL_NOTE` traz a sigla do documento quando o payload a informa.
