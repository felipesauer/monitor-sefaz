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
 * fica com `null`. Entram também os serviços sem leitura de status (BP-e e
 * NF3e dos autorizadores próprios): o servidor está no catálogo, só a fonte
 * pública de status é que não os traz.
 */
export const brazilLatencySchema = z.object({
  v: z.literal(1),
  /** Quando o Worker mediu. */
  measuredAt: z.string(),
  /** Datacenter da Cloudflare de onde saíram as conexões (ex.: GRU). */
  colo: z.string().nullable(),
  /** Por serviço (`documento:UF`): ms até o 1º byte, ou `null` sem resposta. */
  services: z.record(z.string(), z.number().int().nonnegative().nullable()),
  /**
   * A medida da própria coleta (GitHub Actions, nos EUA) para os mesmos
   * serviços: o handshake TLS, mediana da última hora; `null` quando a coleta
   * não mediu. Serve à comparação da página da UF, já que os cards passam a
   * mostrar a medida de São Paulo.
   */
  collector: z.record(z.string(), z.number().int().nonnegative().nullable()).optional(),
  /**
   * Serviços cujo servidor aceita a conexão TCP vinda de São Paulo mas não
   * responde ao ClientHello: o número deles é estimado pelo tempo da conexão,
   * na proporção que os outros servidores mostraram na mesma rodada.
   */
  estimated: z.array(z.string()).optional(),
  /**
   * Serviços cujo servidor recusa a Cloudflare e foi medido por uma sonda da
   * rede Globalping no Brasil: o número é a conexão TCP mais o handshake TLS
   * completo, um pouco acima da medida do Worker, que para no 1º byte. Um
   * serviço que está aqui e também em `estimated` pede certificado de cliente:
   * a sonda mediu só a conexão TCP, e o número foi estimado por ela.
   */
  globalping: z.array(z.string()).optional(),
  /**
   * As últimas 24 h da medida de São Paulo, em intervalos de `stepMinutes`
   * (mediana de cada intervalo, `null` sem medida). Uma série por servidor em
   * `series`; `index` diz qual série é a de cada serviço (vários serviços
   * dividem o mesmo servidor, como os do SVRS).
   */
  history: z
    .object({
      /** Início do primeiro intervalo (ISO 8601). */
      start: z.string(),
      stepMinutes: z.number().int().positive(),
      series: z.array(z.array(z.number().int().nonnegative().nullable())),
      index: z.record(z.string(), z.number().int().nonnegative()),
    })
    .optional(),
});
export type BrazilLatencyDTO = z.infer<typeof brazilLatencySchema>;
