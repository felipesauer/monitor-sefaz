import { z } from 'zod';

/**
 * Disponibilidade das APIs do Sistema Nacional da NFS-e (`nfse.json`).
 *
 * A coleta abre, a cada rodada, a página pública de documentação de cada API
 * (Sefin Nacional, para emitir, e ADN, para consultar e distribuir), em
 * produção e em produção restrita, e cronometra a conexão com TLS e a resposta.
 * Não emite nota: as chamadas da API exigem certificado A1. Uma resposta abaixo
 * de HTTP 500 conta como no ar; erro 5xx, recusa ou tempo esgotado, como fora.
 * Uma falha só da rede da coleta deixa a API sem leitura na rodada (`unread`).
 *
 * `strip` resume as últimas 24 h, um caractere por intervalo de `stepMinutes`
 * (do mais antigo ao mais novo): `o` no ar, `s` lento, `x` fora, `-` sem medida.
 */
export const nfseStatusSchema = z.enum(['online', 'slow', 'offline']);
export type NfseStatus = z.infer<typeof nfseStatusSchema>;

export const nfseServiceSchema = z.object({
  /** `sefin`, `adn`, `sefin-restrita`, `adn-restrita`. */
  id: z.string(),
  name: z.string(),
  /** O que a API faz, em uma frase. */
  role: z.string(),
  environment: z.enum(['producao', 'producao-restrita']),
  /** A página pública que a coleta abre (a documentação da API). */
  url: z.string(),
  status: nfseStatusSchema,
  /**
   * `true` quando a rodada ficou sem leitura desta API: a coleta não conseguiu
   * nem abrir a conexão, mas uma sonda no Brasil alcançou o servidor, então a
   * falha é da rede de quem mede. `status` repete a última leitura (`offline`, se
   * nunca houve uma), e `since`, desde quando ela vale; mostre "sem leitura".
   */
  unread: z.boolean().optional(),
  /** Código HTTP da resposta; `null` sem resposta. */
  httpStatus: z.number().int().nullable(),
  /** Da conexão aberta ao fim do handshake TLS, em ms. */
  handshakeMs: z.number().int().nonnegative().nullable(),
  /** Da conexão aberta ao 1º byte da resposta HTTP, em ms. */
  responseMs: z.number().int().nonnegative().nullable(),
  /** O motivo, quando não está no ar. */
  detail: z.string().optional(),
  /** Desde quando está neste estado (ISO 8601), pelo que a janela guardada mostra. */
  since: z.string().nullable(),
  /** Fração das medidas no ar (no ar ou lento), de 0 a 1; `null` sem medidas. */
  uptime24h: z.number().min(0).max(1).nullable(),
  uptime7d: z.number().min(0).max(1).nullable(),
  /** Uma letra por intervalo das últimas 24 h (veja acima). */
  strip: z.string(),
  /** Mediana de `responseMs` por intervalo das últimas 24 h; `null` sem medida no ar. */
  latency: z.array(z.number().int().nonnegative().nullable()),
});
export type NfseServiceDTO = z.infer<typeof nfseServiceSchema>;

/**
 * Uma queda de uma API de produção nos últimos 7 dias: duas rodadas seguidas ou
 * mais fora do ar (uma só costuma ser a rede de quem mede). `end` é a primeira
 * rodada de volta; `null`, ainda fora. Uma rodada sem leitura não abre nem encerra
 * uma queda.
 */
export const nfseIncidentSchema = z.object({
  /** `sefin` ou `adn`. */
  id: z.string(),
  name: z.string(),
  start: z.string(),
  end: z.string().nullable(),
  /** O motivo visto na primeira rodada fora, quando a coleta guardou. */
  detail: z.string().optional(),
});
export type NfseIncidentDTO = z.infer<typeof nfseIncidentSchema>;

export const nfseFileSchema = z.object({
  v: z.literal(1),
  /** Quando a coleta mediu. */
  measuredAt: z.string(),
  /** Início do primeiro intervalo de `strip` e `latency`. */
  start: z.string(),
  stepMinutes: z.number().int().positive(),
  services: z.array(nfseServiceSchema),
  /** As quedas das APIs de produção nos últimos 7 dias, da mais nova à mais antiga. */
  incidents: z.array(nfseIncidentSchema).optional(),
});
export type NfseFileDTO = z.infer<typeof nfseFileSchema>;
