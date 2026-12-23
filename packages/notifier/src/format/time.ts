/** Hora do evento no fuso de Brasília, como no site; vazio se a data não vale. */
export function brasiliaTime(iso: string): string {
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

/**
 * A mensagem com a hora da ocorrência na última linha: um aviso tentado de novo chega até
 * 1 hora depois, e sem ela pareceria uma queda de agora. Recebe o texto já cortado no limite
 * do canal, para a hora não sair no corte; sem data válida, o texto volta igual.
 */
export function withTime(text: string, iso: string): string {
  const when = brasiliaTime(iso);
  return when ? `${text}\n${when}` : text;
}
