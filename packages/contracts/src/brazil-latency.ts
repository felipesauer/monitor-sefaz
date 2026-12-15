import { z } from 'zod';

/**
 * Latência medida a partir de São Paulo (`brazil-latency.json`).
 *
 * Um Worker de teste da Cloudflare, posicionado perto de São Paulo, abre uma
 * conexão com cada servidor de autorização e mede até o primeiro byte da
 * resposta (TCP, TLS e um `HEAD /`). A coleta do Actions, que roda nos EUA,
 * pede essa medida a cada rodada e publica este arquivo ao lado do status.
 *
 * Alguns servidores não respondem ao Worker (exigem certificado digital ou
 * recusam a Cloudflare): para esses o valor é `null`.
 */
export const brazilLatencySchema = z.object({
  v: z.literal(1),
  /** Quando o Worker mediu. */
  measuredAt: z.string(),
  /** Datacenter da Cloudflare de onde saíram as conexões (ex.: GRU). */
  colo: z.string().nullable(),
  /** Por serviço (`documento:UF`): ms até o 1º byte, ou `null` sem resposta. */
  services: z.record(z.string(), z.number().int().nonnegative().nullable()),
});
export type BrazilLatencyDTO = z.infer<typeof brazilLatencySchema>;
