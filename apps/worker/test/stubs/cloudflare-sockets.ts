// Os testes rodam no Node, sem o runtime do Cloudflare: este é o
// `cloudflare:sockets` deles. Quem testa a medição passa um connect falso.
export function connect(): never {
  throw new Error('cloudflare:sockets indisponível nos testes');
}
