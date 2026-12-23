import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describeEvent, isSlowdown, labelForEvent } from './labels.js';

/** Um bloco de texto de Adaptive Card. */
interface TeamsTextBlock {
  type: 'TextBlock';
  text: string;
  wrap: true;
  weight?: 'Bolder';
  size?: 'Medium';
  color?: 'Attention' | 'Warning' | 'Good' | 'Accent';
  isSubtle?: true;
  spacing?: 'None';
}

/**
 * Payload aceito pelo fluxo "Postar em um canal quando uma solicitação de
 * webhook for recebida" do Workflows (Power Automate) do Teams, que substituiu
 * os Incoming Webhooks antigos: uma mensagem com um Adaptive Card anexo.
 */
export interface TeamsPayload {
  type: 'message';
  attachments: Array<{
    contentType: 'application/vnd.microsoft.card.adaptive';
    contentUrl: null;
    content: {
      $schema: 'http://adaptivecards.io/schemas/adaptive-card.json';
      type: 'AdaptiveCard';
      version: '1.4';
      body: TeamsTextBlock[];
    };
  }>;
}

/**
 * O Adaptive Card não aceita cor livre, só as do tema do Teams. Cada evento
 * leva a mais próxima da cor que tem nos outros canais.
 */
function teamsColor(event: NotificationEventDTO): TeamsTextBlock['color'] {
  if (isSlowdown(event)) return 'Warning';
  switch (event.type) {
    case 'SERVICE_DOWN':
    case 'NFSE_DOWN':
      return 'Attention';
    case 'SERVICE_RECOVERED':
    case 'CONTINGENCY_EXITED':
    case 'NFSE_RECOVERED':
      return 'Good';
    case 'TECHNICAL_NOTE':
    case 'OFFICIAL_PUBLICATION':
    case 'DAILY_DIGEST':
      return 'Accent';
    default:
      return 'Warning';
  }
}

/** Hora do evento no fuso de Brasília, como no site; vazio se a data não vale. */
function brasiliaTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const text = at.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
  return `${text} (Brasília)`;
}

/** Formata um evento como Adaptive Card para o Teams (função pura). */
export function toTeamsPayload(event: NotificationEventDTO): TeamsPayload {
  const label = labelForEvent(event);
  const body: TeamsTextBlock[] = [
    {
      type: 'TextBlock',
      text: label.title,
      wrap: true,
      weight: 'Bolder',
      size: 'Medium',
      color: teamsColor(event),
    },
    { type: 'TextBlock', text: describeEvent(event), wrap: true, spacing: 'None' },
  ];
  const when = brasiliaTime(event.occurredAt);
  if (when) body.push({ type: 'TextBlock', text: when, wrap: true, isSubtle: true });
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
        },
      },
    ],
  };
}
