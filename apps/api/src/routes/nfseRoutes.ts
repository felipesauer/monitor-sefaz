import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import type { NfseStore } from '../store/NfseStore.js';
import { queryOf } from './query.js';

/**
 * `/api/v1/nfse` e `/data/nfse.json`: a NFS-e Nacional medida por esta instalação, no
 * formato do `nfse.json` do site oficial, para a página da NFS-e e o quadro `/embed.html`.
 * Antes da primeira medição, a API responde 503, como as outras rotas sem rodada, e o
 * arquivo, 404, que a página lê como "ainda não há medição".
 */
export function registerNfseRoutes(app: FastifyInstance, store: NfseStore): void {
  const read = async (request: FastifyRequest) => {
    // A mesma resposta da API pública: um filtro de UF ou documento não tem o que filtrar.
    const filter = ['uf', 'document'].find((name) => name in (request.query as object));
    if (filter) {
      throw new ZodError([
        {
          code: 'custom',
          path: [filter],
          message: `a NFS-e Nacional é uma só para o país: não há filtro ${filter}`,
          input: undefined,
        },
      ]);
    }
    queryOf(request);
    return store.getNfseFile();
  };

  app.get('/api/v1/nfse', async (request, reply) => {
    const file = await read(request);
    return file ?? reply.code(503).send({ message: 'Ainda não há medição da NFS-e Nacional' });
  });

  app.get('/data/nfse.json', async (request, reply) => {
    const file = await read(request);
    return file ?? reply.code(404).send({ message: 'endereço não encontrado' });
  });
}
