---
'@monitor-sefaz/notifier': minor
---

Dois canais novos: Microsoft Teams (`NOTIFY_TEAMS_WEBHOOK_URL`, webhook de um fluxo do Workflows, com um Adaptive Card por evento) e Google Chat (`NOTIFY_GOOGLE_CHAT_WEBHOOK_URL`, webhook do espaço). Os formatadores `toTeamsPayload` e `toGoogleChatPayload` e as classes `TeamsChannel` e `GoogleChatChannel` também ficam exportados.
