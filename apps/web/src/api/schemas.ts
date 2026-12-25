import './zodConfig.js';

/**
 * Os schemas Zod que o site ainda usa, num módulo só, carregado sob demanda por
 * `loadSchemas()`. Assim a biblioteca de validação fica fora da carga da home:
 * só baixa quando uma página (ou o painel de detalhe) lê um arquivo que ainda
 * passa pelo Zod.
 */
export {
  brazilLatencySchema,
  classTribFileSchema,
  detailSnapshotSchema,
  historyFileSchema,
  historyResponseSchema,
  newsFileSchema,
  nfseFileSchema,
  nfseMunicipalitiesFileSchema,
  monthlyReportsFileSchema,
  uptimeDailySchema,
} from '@monitor-sefaz/contracts';
