import { z } from 'zod';

/**
 * Latência medida a partir de São Paulo (`brazil-latency.json`).
 *
 * Um Worker de teste da Cloudflare, posicionado perto de São Paulo, abre uma
 * conexão TCP com cada servidor de autorização, manda um ClientHello de TLS e
 * mede até o primeiro byte da resposta (a conexão mais uma ida e volta). A
 * coleta do Actions, que roda nos EUA, pede essa medida a cada rodada e publica
 * este arquivo ao lado do status.
 *
 * Servidor que não responde ao Worker (fora do ar ou recusando a Cloudflare)
 * fica com `null`.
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
