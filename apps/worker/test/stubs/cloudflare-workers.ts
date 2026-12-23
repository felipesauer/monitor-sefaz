// Os testes rodam no Node, sem o runtime do Cloudflare: este é o
// `cloudflare:workers` deles, só com a classe base dos Durable Objects.
export class DurableObject {
  protected readonly ctx: unknown;
  protected readonly env: unknown;

  constructor(ctx: unknown, env: unknown) {
    this.ctx = ctx;
    this.env = env;
  }
}
