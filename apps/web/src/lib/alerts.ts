import { ALL_UFS, UF_INFO, type UF } from '@monitor-sefaz/catalog';
import type { PushTopic } from '@monitor-sefaz/contracts';
import { feedPath, NFSE_FEED_PATH, TOPIC_FEEDS } from './feedPaths.js';

/** Os temas do "Receber alertas" e os assuntos de cada um. */

export interface AlertSubject {
  readonly id: string;
  readonly label: string;
  readonly hint?: string;
  /** Caminho do RSS do assunto, para o Slack. */
  readonly feed: string;
  /** O aviso no navegador, quando a coleta o entrega para este assunto. */
  readonly push?: { topic: PushTopic; of: string; when: string };
}

export interface AlertTheme {
  readonly id: 'bpe' | 'uf' | 'nfse' | 'nt';
  readonly label: string;
  readonly hint: string;
  readonly subjects: readonly AlertSubject[];
  /** Um RSS só com todos os assuntos do tema. */
  readonly allFeed?: string;
}

const ufSubject = (uf: UF): AlertSubject => ({
  id: uf,
  label: UF_INFO[uf].nome,
  feed: feedPath(uf),
  push: {
    topic: uf,
    of: `da SEFAZ-${uf}`,
    when: `a SEFAZ-${uf} cair, voltar ou entrar em contingência`,
  },
});

export const ALERT_THEMES: readonly AlertTheme[] = [
  {
    id: 'uf',
    label: 'Estados',
    hint: 'A SEFAZ de cada UF',
    subjects: ALL_UFS.map(ufSubject),
  },
  {
    id: 'bpe',
    label: 'BP-e',
    hint: 'Bilhete de passagem',
    allFeed: TOPIC_FEEDS.bpe.path,
    subjects: [
      {
        id: 'falhas',
        label: 'Falhas na SEFAZ',
        hint: 'Quedas e lentidão do BP-e em qualquer estado',
        feed: TOPIC_FEEDS.bpeIncidents.path,
        push: {
          topic: 'BPE',
          of: 'das falhas do BP-e',
          when: 'o BP-e cair ou voltar em algum estado',
        },
      },
      {
        id: 'producao',
        label: 'Entrada em produção',
        hint: 'Data de cada Nota Técnica, quando ela muda e quando chega',
        feed: TOPIC_FEEDS.bpeProduction.path,
      },
      {
        id: 'reforma',
        label: 'Reforma tributária',
        hint: 'IBS, CBS e split payment no BP-e',
        feed: TOPIC_FEEDS.bpeTaxReform.path,
      },
      {
        id: 'publicacoes',
        label: 'Notas Técnicas e avisos',
        hint: 'Toda publicação oficial do BP-e',
        feed: TOPIC_FEEDS.bpePublications.path,
        push: {
          topic: 'BPE_NT',
          of: 'das Notas Técnicas do BP-e',
          when: 'sair uma Nota Técnica do BP-e',
        },
      },
    ],
  },
  {
    id: 'nfse',
    label: 'NFS-e Nacional',
    hint: 'Nota de serviço',
    subjects: [
      {
        id: 'nfse',
        label: 'Quedas da Sefin e do ADN',
        hint: 'A emissão e a consulta da NFS-e Nacional',
        feed: NFSE_FEED_PATH,
        push: { topic: 'NFSE', of: 'da NFS-e Nacional', when: 'a NFS-e Nacional cair ou voltar' },
      },
    ],
  },
  {
    id: 'nt',
    label: 'Notas Técnicas',
    hint: 'Todos os documentos',
    subjects: [
      {
        id: 'nt',
        label: 'Notas Técnicas novas',
        hint: 'NF-e, CT-e, MDF-e, BP-e e os outros',
        feed: TOPIC_FEEDS.technicalNotes.path,
        push: { topic: 'NT', of: 'de Nota Técnica nova', when: 'sair uma Nota Técnica nova' },
      },
    ],
  },
];

/** O nome curto de uma chave de aviso já ligada neste navegador. */
export const PUSH_NAME: ReadonlyMap<string, string> = new Map(
  ALERT_THEMES.flatMap((theme) =>
    theme.subjects.flatMap((s) =>
      s.push
        ? [
            [
              s.push.topic,
              theme.id === 'uf' ? s.id : theme.id === 'bpe' ? `BP-e: ${s.label}` : s.label,
            ] as const,
          ]
        : []
    )
  )
);

/** Onde está ligada uma chave: o tema e o assunto dela. */
export function findByPush(topic: string): { theme: AlertTheme; subject: AlertSubject } | null {
  for (const theme of ALERT_THEMES) {
    const subject = theme.subjects.find((s) => s.push?.topic === topic);
    if (subject) return { theme, subject };
  }
  return null;
}

/** Os RSS da escolha: um só quando o tema tem um que junta todos os assuntos. */
export function chosenFeeds(theme: AlertTheme, chosen: ReadonlySet<string>): AlertSubject[] {
  const picked = theme.subjects.filter((s) => chosen.has(s.id));
  return theme.allFeed && picked.length === theme.subjects.length
    ? [{ id: 'all', label: `Tudo do ${theme.label}`, feed: theme.allFeed }]
    : picked;
}
