import type {
  DataSource,
  IncidentArchive,
  Maintenance,
  MonthlyReport,
  NewsFile,
  NewsItem,
  NfseFile,
  NfseMunicipalitiesFile,
  PlannedOutage,
  StatusSnapshot,
  UptimeDaily,
} from '../src/index.js';

/** Domingo, 20/12/2026, 08:00 em Brasília (dentro da janela do SVRS). */
export const SUNDAY_8AM = Date.parse('2026-12-20T11:00:00.000Z');
/** Quarta, 16/12/2026, 13:00 em Brasília. */
export const WEDNESDAY_1PM = Date.parse('2026-12-16T16:00:00.000Z');

export const STATUS: StatusSnapshot = {
  generatedAt: '2026-12-16T15:58:00.000Z',
  services: [
    {
      id: 'CTe:MT',
      document: 'CTe',
      uf: 'MT',
      authorizer: 'MT',
      state: 'DOWN',
      cStat: 108,
      xMotivo: 'Serviço paralisado momentaneamente',
    },
    {
      id: 'NFe:MT',
      document: 'NFe',
      uf: 'MT',
      authorizer: 'MT',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
    },
    {
      id: 'MDFe:MT',
      document: 'MDFe',
      uf: 'MT',
      authorizer: 'SVRS',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
    },
    {
      id: 'NFe:AC',
      document: 'NFe',
      uf: 'AC',
      authorizer: 'SVRS',
      state: 'CONTINGENCY',
      cStat: null,
      xMotivo: null,
    },
    {
      id: 'NFe:SP',
      document: 'NFe',
      uf: 'SP',
      authorizer: 'SP',
      state: 'OPERATIONAL',
      cStat: 107,
      xMotivo: null,
    },
  ],
};

export const INCIDENTS: IncidentArchive = {
  since: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-12-16T15:58:00.000Z',
  runs: [
    // Queda do SVRS que pegou duas UFs juntas.
    {
      id: 'NFe:AC',
      authorizer: 'SVRS',
      state: 'DOWN',
      start: '2026-12-15T13:05:00.000Z',
      end: '2026-12-15T13:40:00.000Z',
    },
    {
      id: 'NFe:AL',
      authorizer: 'SVRS',
      state: 'DOWN',
      start: '2026-12-15T13:05:00.000Z',
      end: '2026-12-15T13:40:00.000Z',
    },
    { id: 'CTe:MT', authorizer: 'MT', state: 'DOWN', start: '2026-12-16T15:00:00.000Z', end: null },
    // Antiga: fora da janela de 7 dias.
    {
      id: 'NFe:SP',
      authorizer: 'SP',
      state: 'SLOWDOWN',
      start: '2026-11-01T10:00:00.000Z',
      end: '2026-11-01T11:00:00.000Z',
    },
  ],
};

export const NEWS: NewsFile = {
  updatedAt: '2026-12-16T15:00:00.000Z',
  items: [
    {
      title: 'Nota Técnica 2026.002',
      link: 'https://example.org/nt-2026-002',
      source: 'Portal da NF-e',
      category: 'technical-note',
      documents: ['NFe', 'NFCe'],
      publishedAt: '2026-12-10',
      firstSeenAt: '2026-12-10T12:00:00.000Z',
    },
    {
      title: 'Informe sobre o CT-e',
      link: null,
      source: 'Portal do CT-e',
      category: 'technical-report',
      documents: ['CTe'],
      publishedAt: null,
      firstSeenAt: '2026-12-08T12:00:00.000Z',
    },
  ],
};

const note = (
  title: string,
  publishedAt: string,
  production: string,
  over: Partial<NewsItem> = {}
): NewsItem => ({
  title,
  link: 'https://www.cte.fazenda.gov.br/nt',
  source: 'Portal do CT-e',
  category: 'technical-note',
  documents: ['BPe'],
  publishedAt,
  firstSeenAt: `${publishedAt}T12:00:00.000Z`,
  taxReform: true,
  rollout: [{ version: '1.00', scope: null, homologation: 'Implantada', production }],
  note: { impact: ['layout', 'tax'], changes: ['Criação de campos'], events: [], rules: [] },
  ...over,
});

/** As Notas Técnicas do BP-e em 16/12/2026, com o conteúdo encurtado. */
export const BPE_NEWS: NewsFile = {
  updatedAt: '2026-12-16T15:00:00.000Z',
  items: [
    {
      title: 'Aviso de parada',
      link: null,
      source: 'Portal do BP-e (SVRS)',
      category: 'news',
      documents: ['BPe'],
      publishedAt: '2026-12-15',
      firstSeenAt: '2026-12-15T12:00:00.000Z',
      summary: 'Linha um\n\u0007linha dois',
    },
    note('Nota Técnica BP-e 2026.006 v1.00', '2026-12-07', '03/2027', {
      rollout: [{ version: '1.00', scope: null, homologation: '02/2027', production: '03/2027' }],
      note: {
        impact: ['event', 'validation', 'tax'],
        changes: ['Criação do evento de confirmação do embarque'],
        events: [{ code: '110130', name: 'Confirmação do Embarque' }],
        rules: [
          { cStat: '249', message: 'UF diverge' },
          { cStat: '1088', message: 'Já existe confirmação' },
        ],
      },
    }),
    note('Nota Técnica BP-e 2026.004_v1.02', '2026-12-03', '14/12/2026'),
    note('Nota Técnica BP-e 2026.004 v1.01', '2026-10-30', '16/11/2026'),
    note('Nota Técnica BP-e 2026.002 v.1.01', '2026-08-04', 'Implementação futura'),
  ],
};

/** Os contadores diários perto de 16/12/2026. */
export const UPTIME_DAILY: UptimeDaily = {
  updatedAt: '2026-12-16T15:58:00.000Z',
  days: {
    '2026-11-30': { 'NFe:MT': [10, 100] },
    '2026-12-01': { 'NFe:MT': [280, 288], 'CTe:MT': [288, 288], 'NFe:SP': [288, 288] },
    '2026-12-15': { 'NFe:MT': [288, 288], 'NFe:SP': [287, 288], 'BPe:MT': [0, 0] },
    '2026-12-16': { 'NFe:MT': [150, 150], 'NFe:SP': 'estragado' },
  },
};

export const MONTHLY_REPORTS: MonthlyReport[] = [
  {
    month: '2026-11',
    days: 30,
    firstDay: '2026-11-01',
    lastDay: '2026-11-30',
    uptime: [19_990, 20_000],
    documents: { NFe: [9_995, 10_000], CTe: [9_995, 10_000] },
    ufs: [
      {
        uf: 'SP',
        uptime: [10_000, 10_000],
        documents: { NFe: [5_000, 5_000], CTe: [5_000, 5_000] },
        incidents: 0,
      },
      {
        uf: 'MT',
        uptime: [9_990, 10_000],
        documents: { NFe: [4_995, 5_000], CTe: [4_995, 5_000] },
        incidents: 3,
      },
    ],
    incidentCount: 3,
    incidentsSince: null,
  },
];

/** O portal lido há pouco, sem nada marcado para o domingo. */
export const MAINTENANCE: Maintenance = {
  updatedAt: '2026-12-16T15:30:00.000Z',
  window: {
    status: 'clear',
    text: 'Não há manutenção prevista para o próximo Domingo',
    sunday: '2026-12-20',
    readAt: '2026-12-16T15:30:00.000Z',
  },
  outages: [],
};

/** Uma parada anunciada dentro da janela de domingo. */
export const OUTAGE: PlannedOutage = {
  title: 'Parada programada',
  link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos',
  documents: ['NFe', 'CTe'],
  date: '2026-12-20',
  start: '2026-12-20T10:30:00.000Z',
  end: '2026-12-20T12:00:00.000Z',
};

/** A Sefin no ar e o ADN fora, com uma queda já encerrada da Sefin. */
export const NFSE: NfseFile = {
  measuredAt: '2026-12-16T15:58:00.000Z',
  services: [
    {
      id: 'sefin',
      name: 'Sefin Nacional',
      environment: 'producao',
      status: 'online',
      unread: false,
      detail: null,
      since: '2026-12-15T12:30:00.000Z',
      uptime24h: 0.99826,
      uptime7d: 1,
    },
    {
      id: 'adn',
      name: 'ADN (Ambiente de Dados Nacional)',
      environment: 'producao',
      status: 'offline',
      unread: false,
      detail: 'HTTP 503',
      since: '2026-12-16T15:30:00.000Z',
      uptime24h: 0.98,
      uptime7d: null,
    },
    {
      id: 'sefin-restrita',
      name: 'Sefin Nacional',
      environment: 'producao-restrita',
      status: 'slow',
      unread: false,
      detail: null,
      since: null,
      uptime24h: null,
      uptime7d: null,
    },
  ],
  incidents: [
    {
      id: 'adn',
      name: 'ADN (Ambiente de Dados Nacional)',
      start: '2026-12-16T15:30:00.000Z',
      end: null,
      detail: 'HTTP 503',
    },
    {
      id: 'sefin',
      name: 'Sefin Nacional',
      start: '2026-12-15T12:00:00.000Z',
      end: '2026-12-15T12:30:00.000Z',
      detail: null,
    },
  ],
};

/** Lista pequena, sintética, com homônimos e as três situações de convênio. */
export const NFSE_MUNICIPALITIES: NfseMunicipalitiesFile = {
  v: 1,
  listDate: '2026-12-14',
  checkedAt: '2026-12-15T16:00:00.000Z',
  sourceUrl: 'https://www.gov.br/nfse/pt-br/municipios/monitoramento-adesoes/lista.xlsx',
  ufs: {
    PI: [['Bom Jesus', 'issuer', '2026-12-01']],
    RN: [['Bom Jesus', 'active', null]],
    SP: [
      ['São Paulo', 'active', '2026-12-01'],
      ['Município Futuro', 'issuer', '2026-12-20'],
    ],
    MG: [
      ['Município Inativo', 'inactive', '2026-12-01'],
      ['Olho-d’Água', 'inactive', null],
    ],
  },
};

export function fakeData(overrides: Partial<DataSource> = {}): DataSource {
  return {
    siteUrl: 'https://monitor.example/',
    status: async () => STATUS,
    incidents: async () => INCIDENTS,
    news: async () => NEWS,
    uptimeDaily: async () => UPTIME_DAILY,
    monthlyReports: async () => MONTHLY_REPORTS,
    maintenance: async () => MAINTENANCE,
    nfse: async () => NFSE,
    nfseMunicipalities: async () => NFSE_MUNICIPALITIES,
    ...overrides,
  };
}
