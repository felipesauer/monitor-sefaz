import { collectedFileHref } from '../lib/selfHost.js';

/**
 * Marca do GitHub (octocat). Fica inline porque o lucide-react 1.x removeu os
 * ícones de marca; um SVG próprio não depende da biblioteca para isso.
 */
function GithubMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

const SVRS = 'https://dfe-portal.svrs.rs.gov.br';

/** Uma página pública de onde a coleta lê o estado, e o que ela cobre. */
interface Source {
  label: string;
  href: string;
  covers: string;
}

/**
 * As fontes oficiais, uma por página. O SVRS tem uma página por documento; a
 * Receita publica a NF-e e o CT-e no portal nacional de cada um.
 */
export const OFFICIAL_SOURCES: readonly Source[] = [
  { label: 'NF-e', href: `${SVRS}/Nfe/Disponibilidade`, covers: 'SVRS e RS' },
  { label: 'NFC-e', href: `${SVRS}/Nfce/Disponibilidade`, covers: 'SVRS e RS' },
  { label: 'CT-e', href: `${SVRS}/Cte/Disponibilidade`, covers: 'SVRS' },
  { label: 'MDF-e e DC-e', href: `${SVRS}/Mdfe/Disponibilidade`, covers: '27 UFs' },
  { label: 'BP-e', href: `${SVRS}/Bpe/Disponibilidade`, covers: '22 UFs' },
  { label: 'NFCom', href: `${SVRS}/Nfcom/Disponibilidade`, covers: '24 UFs' },
  { label: 'NF3e', href: `${SVRS}/Nf3e/Disponibilidade`, covers: '23 UFs' },
];

export const RECEITA_SOURCES: readonly Source[] = [
  {
    label: 'NF-e',
    href: 'https://www.nfe.fazenda.gov.br/portal/disponibilidade.aspx',
    covers: '14 autorizadores',
  },
  {
    label: 'CT-e',
    href: 'https://www.cte.fazenda.gov.br/portal/disponibilidade.aspx',
    covers: '8 autorizadores',
  },
];

export const SEFAPR_SOURCES: readonly Source[] = [
  {
    label: 'BP-e e NF3e',
    href: 'https://monitornacionaldfe.com.br/',
    covers: 'autorizadores próprios',
  },
];

export const SEFAZMS_SOURCES: readonly Source[] = [
  {
    label: 'NF-e, NFC-e, CT-e, BP-e, NFCom e NF3e',
    href: 'https://disponibilidade.sefaz.ms.gov.br/',
    covers: 'MS',
  },
];

const footerLink = 'inline-flex min-h-8 items-center gap-1.5 hover:underline';
const link = { color: 'var(--link)' };

function SourceList({ title, sources }: { title: string; sources: readonly Source[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold" style={{ color: 'var(--text)' }}>
        {title}
      </h3>
      <ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-1">
        {sources.map((s) => (
          <li key={s.href}>
            <a className={footerLink} href={s.href} target="_blank" rel="noreferrer" style={link}>
              {s.label}
            </a>{' '}
            <span>· {s.covers}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Rodapé: aviso de não-afiliação, todas as páginas oficiais que a coleta lê
 * (com os documentos de cada uma) e os acessos para quem integra: API, MCP,
 * RSS e o código.
 */
export function Footer() {
  const base = import.meta.env.BASE_URL;
  return (
    <footer
      className="mt-10 border-t text-xs"
      style={{ background: 'var(--surface)', color: 'var(--text-dim)' }}
    >
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-8 md:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <p className="leading-relaxed">
            <strong className="font-semibold" style={{ color: 'var(--text)' }}>
              Monitor SEFAZ
            </strong>{' '}
            · projeto aberto, sem vínculo com a SEFAZ ou com a Receita Federal. O estado de cada
            documento vem das páginas públicas de disponibilidade, listadas em Fontes oficiais.
          </p>
          <a className={footerLink} href={`${base}disponibilidade/#como-medimos`} style={link}>
            Como medimos
          </a>
          <a className={footerLink} href={`${base}nfse-nacional/`} style={link}>
            NFS-e Nacional: Sefin e ADN no ar?
          </a>
          <a className={footerLink} href={`${base}bpe/`} style={link}>
            BP-e: status, prazos e reforma tributária
          </a>
          <a className={footerLink} href={`${base}agenda/`} style={link}>
            Agenda: quando cada Nota Técnica entra em produção
          </a>
          <a className={footerLink} href={`${base}relatorios/`} style={link}>
            Relatórios mensais
          </a>
          <a className={footerLink} href={`${base}svrs/`} style={link}>
            SVRS, SVAN e SVSP: os ambientes virtuais
          </a>
        </div>

        <section aria-labelledby="rodape-fontes" className="flex flex-col gap-3">
          <h2
            id="rodape-fontes"
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text)' }}
          >
            Fontes oficiais
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SourceList title="Portal DF-e do SVRS" sources={OFFICIAL_SOURCES} />
            <div className="flex flex-col gap-4">
              <SourceList title="Portais nacionais da Receita" sources={RECEITA_SOURCES} />
              <SourceList title="Monitor Nacional DF-e (SEFA-PR)" sources={SEFAPR_SOURCES} />
              <SourceList title="Disponibilidade da SEFAZ-MS" sources={SEFAZMS_SOURCES} />
            </div>
          </div>
        </section>

        <section aria-labelledby="rodape-dev" className="flex flex-col gap-3">
          <h2
            id="rodape-dev"
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text)' }}
          >
            Para desenvolvedores
          </h2>
          <ul className="flex flex-col">
            <li>
              <a className={footerLink} href={`${base}integracoes/`} style={link}>
                Integrações: selo, quadro, CLI e mais
              </a>
            </li>
            <li>
              <a
                className={footerLink}
                href={`${base}openapi.json`}
                type="application/json"
                style={link}
              >
                API pública (OpenAPI)
              </a>
            </li>
            <li>
              <a
                className={footerLink}
                href="https://github.com/felipesauer/monitor-sefaz/tree/main/packages/mcp#readme"
                target="_blank"
                rel="noopener"
                style={link}
              >
                Servidor MCP para IA
              </a>
            </li>
            <li>
              <a
                className={footerLink}
                href={collectedFileHref('feed.xml')}
                type="application/rss+xml"
                style={link}
              >
                RSS das ocorrências
              </a>
            </li>
            <li>
              <a
                className={footerLink}
                href="https://github.com/felipesauer/monitor-sefaz"
                target="_blank"
                rel="noopener"
                style={link}
              >
                <GithubMark className="h-3.5 w-3.5" />
                Código no GitHub
              </a>
            </li>
          </ul>
        </section>
      </div>
    </footer>
  );
}
