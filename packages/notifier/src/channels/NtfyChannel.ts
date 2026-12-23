import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { toNtfyPayload } from '../format/ntfy.js';
import { postJson, type Channel, type DeliveryOptions } from './Channel.js';
import { DeliveryError } from './DeliveryError.js';

/** O servidor e o tópico de uma URL do ntfy, como `https://ntfy.sh/meu-topico`. */
function parseTopicUrl(raw: string): { server: string; topic: string } {
  // As mensagens não citam o valor: quem conhece o tópico recebe os avisos.
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new DeliveryError('NOTIFY_NTFY_URL não é uma URL válida');
  }
  if (url.username || url.password) {
    throw new DeliveryError('NOTIFY_NTFY_URL não aceita usuário e senha: use NOTIFY_NTFY_TOKEN');
  }
  const path = url.pathname.split('/').filter(Boolean);
  const topic = path.pop();
  if (!topic)
    throw new DeliveryError('NOTIFY_NTFY_URL precisa terminar no tópico (https://ntfy.sh/topico)');
  return { server: `${url.origin}/${path.map((part) => `${part}/`).join('')}`, topic };
}

/**
 * Entrega eventos a um tópico do ntfy (ntfy.sh ou servidor próprio), que os leva ao
 * celular como notificação push. O token só é preciso em tópico protegido.
 *
 * URL ou token inválido vira erro no envio, não na criação: o Notifier isola cada
 * canal, e um ntfy mal configurado não derruba a coleta nem os outros avisos.
 */
export class NtfyChannel implements Channel {
  public readonly name = 'ntfy';

  constructor(
    private readonly topicUrl: string,
    private readonly opts: DeliveryOptions = {},
    private readonly token?: string
  ) {}

  public async send(event: NotificationEventDTO): Promise<void> {
    const { server, topic } = parseTopicUrl(this.topicUrl);
    const { token } = this;
    // O erro do fetch para um header inválido traz o valor inteiro; este não.
    if (token && !/^[\x21-\x7e]+$/.test(token)) {
      throw new DeliveryError('NOTIFY_NTFY_TOKEN tem espaço ou caractere inválido');
    }
    await postJson(
      server,
      toNtfyPayload(event, topic),
      this.opts,
      token ? async () => ({ Authorization: `Bearer ${token}` }) : undefined
    );
  }
}
