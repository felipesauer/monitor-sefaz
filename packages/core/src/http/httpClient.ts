import axios, { AxiosError, type AxiosInstance, type CreateAxiosDefaults } from 'axios';

/**
 * Prazo da resposta inteira, em múltiplos do `timeout` do cliente. O `timeout` já limita a
 * espera até a resposta começar; o dobro deixa outro tanto para o corpo, e as páginas
 * chegam inteiras em poucos segundos. No pior caso, uma página que só pinga gasta o
 * aquecimento (20 s) e três tentativas (3 × 40 s), e ainda acaba dentro dos 5 minutos
 * entre as rodadas.
 */
const RESPONSE_DEADLINE_FACTOR = 2;

/**
 * O maior corpo aceito, já descompactado: a maior página lida tem poucas centenas de KB, e o
 * axios não tem limite. Quem lê páginas ou PDFs maiores passa o seu na própria requisição.
 */
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

/**
 * `axios.create` com um limite de tamanho e um prazo para a resposta inteira. Depois que ela começa, o `timeout`
 * do axios só conta o tempo parado: um servidor que manda um byte por vez nunca o
 * estoura, e a coleta ficava presa até reiniciarem o processo.
 *
 * Quem estoura o prazo recebe o mesmo erro do `timeout` (código e texto), e não o
 * "canceled" do axios: para quem trata a falha, é a mesma fonte que não respondeu a tempo.
 * Uma requisição que já traz o seu `signal` fica com ele.
 */
export function createHttpClient(defaults: CreateAxiosDefaults): AxiosInstance {
  const client = axios.create({ maxContentLength: MAX_RESPONSE_BYTES, ...defaults });
  const send = axios.getAdapter(client.defaults.adapter);
  client.defaults.adapter = async (config) => {
    if (!config.timeout || config.signal) return send(config);
    const deadline = AbortSignal.timeout(config.timeout * RESPONSE_DEADLINE_FACTOR);
    try {
      return await send({ ...config, signal: deadline });
    } catch (err) {
      if (!deadline.aborted) throw err;
      throw new AxiosError(
        `timeout of ${config.timeout}ms exceeded`,
        AxiosError.ECONNABORTED,
        config
      );
    }
  };
  return client;
}
