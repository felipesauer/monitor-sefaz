---
'@monitor-sefaz/notifier': minor
---

Canal novo: ntfy, para receber os avisos como notificação push no celular, sem conta. Liga com `NOTIFY_NTFY_URL` (`https://ntfy.sh/meu-topico` ou um servidor próprio) e, em tópico protegido, `NOTIFY_NTFY_TOKEN`. A queda vai com prioridade alta. Exporta `NtfyChannel` e `toNtfyPayload`.
