import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { PageHero } from '../components/PageHero.js';
import { Footer } from '../components/Footer.js';
import { Select } from '../components/Select.js';
import { CodeBlock } from '../components/CodeBlock.js';
import { DOC_LABEL, UF_NAME } from '../lib/labels.js';
import { HOME, INTEGRATIONS, pageHref, pagePath } from '../lib/pages.js';
import { DOCUMENTS } from '../lib/ufFacts.js';
import {
  API_ROUTES,
  MCP_LOCAL_CONFIG,
  NPM_PACKAGES,
  SELF_HOST_ALERTS,
  badgeAlt,
  badgeHtml,
  badgeMarkdown,
  badgeUrl,
  NFSE_CHOICE,
  cliSnippet,
  embedSize,
  embedSnippet,
  embedTitle,
  embedUrl,
  feedUrl,
  mcpUrl,
  workerBase,
} from '../lib/integrations.js';
import { isSelfHosted, PUBLIC_SITE_URL } from '../lib/selfHost.js';

const dim = { color: 'var(--text-dim)' };
const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const link = 'font-semibold underline underline-offset-2';

const UF_OPTIONS = [...ALL_UFS]
  .sort((a, b) => UF_NAME[a]!.localeCompare(UF_NAME[b]!, 'pt-BR'))
  .map((uf) => ({ value: uf, label: `${UF_NAME[uf]} (${uf})` }));

const DOC_OPTIONS = [
  { value: '', label: 'Todos os documentos' },
  ...DOCUMENTS.map((d) => ({ value: d, label: DOC_LABEL[d] ?? d })),
  { value: NFSE_CHOICE, label: 'NFS-e Nacional' },
];

const SECTIONS = [
  { id: 'selo', label: 'Selo' },
  { id: 'quadro', label: 'Quadro' },
  { id: 'rss', label: 'RSS' },
  { id: 'avisos', label: 'Avisos no chat' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'ia', label: 'IA (MCP)' },
  { id: 'api', label: 'API' },
  { id: 'npm', label: 'npm' },
] as const;

/**
 * O endereço absoluto do site. No HTML pronto ele sai relativo (o pré-render
 * não sabe onde a página vai ser aberta); depois de carregar, vira o endereço
 * completo, que é o que precisa ir para o README ou o ERP de quem copia.
 */
function useSiteUrl(): string {
  const base = import.meta.env.BASE_URL;
  const [site, setSite] = useState(base);
  useEffect(() => setSite(new URL(base, window.location.origin).href), [base]);
  return site;
}

function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-titulo`}
      className="flex scroll-mt-32 flex-col gap-4 rounded-2xl border p-5 sm:p-6"
      style={card}
    >
      <div className="flex flex-col gap-1.5">
        <h2 id={`${id}-titulo`} className="text-xl font-semibold">
          {title}
        </h2>
        <p className="text-sm leading-relaxed" style={dim}>
          {intro}
        </p>
      </div>
      {children}
    </section>
  );
}

function NoApi() {
  return (
    <p className="text-sm leading-relaxed" style={dim}>
      Esta cópia do site foi publicada sem a API ao vivo, então este recurso não está disponível
      aqui.
    </p>
  );
}

/** O que a instalação própria não monta e o site público tem pronto. */
function OnPublicSite({ hash, children }: { hash: string; children: ReactNode }) {
  return (
    <p className="text-sm leading-relaxed" style={dim}>
      {children}{' '}
      <a
        className={link}
        href={`${PUBLIC_SITE_URL}${pagePath(INTEGRATIONS)}#${hash}`}
        target="_blank"
        rel="noopener"
      >
        Ver no site público
      </a>
    </p>
  );
}

/**
 * Aba de integrações: tudo o que leva o status da SEFAZ para fora do site, com
 * o trecho pronto para copiar. O estado escolhido no topo vale para o selo, o
 * quadro, o RSS e os comandos do terminal.
 */
export function IntegrationsPage() {
  const { toggle } = useTheme();
  const [uf, setUf] = useState<UF>('SP');
  const [document, setDocument] = useState('');
  const [dark, setDark] = useState(false);
  const site = useSiteUrl();
  const selfHosted = isSelfHosted();
  // O selo e o MCP remoto são do Worker, que uma instalação própria não tem.
  const api = selfHosted
    ? null
    : workerBase(import.meta.env.VITE_API_BASE_URL as string | undefined);
  const feedSite = selfHosted ? PUBLIC_SITE_URL : site;
  const doc = document || undefined;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} currentTab="integrations" onToggleTheme={toggle} />

      <PageHero
        eyebrow="Integrações"
        title="Leve o status da SEFAZ para o seu sistema"
        width="max-w-5xl"
        intro={
          <>
            Selo para o README, quadro para o ERP, RSS, linha de comando, servidor MCP para
            assistentes de IA e API pública. Tudo sem chave e sem cadastro, com os mesmos dados do
            painel, atualizados a cada 5 minutos.
          </>
        }
      />

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6"
      >
        <div className="flex flex-col gap-4 rounded-2xl border p-5 sm:p-6" style={card}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Select
              label="Estado dos exemplos"
              value={uf}
              options={UF_OPTIONS}
              onChange={(v) => setUf(v as UF)}
              className="sm:w-64"
            />
            <Select
              label="Documento dos exemplos"
              value={document}
              options={
                selfHosted ? DOC_OPTIONS.filter((o) => o.value !== NFSE_CHOICE) : DOC_OPTIONS
              }
              onChange={setDocument}
              className="sm:w-56"
            />
          </div>
          <nav aria-label="Nesta página" className="flex flex-wrap gap-1.5">
            {SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className="rounded-full border px-3 py-1 text-xs font-semibold hover:brightness-95"
                style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
              >
                {s.label}
              </a>
            ))}
          </nav>
        </div>

        <Section
          id="selo"
          title="Selo para o README"
          intro="Uma imagem que mostra se a SEFAZ do estado, ou a NFS-e Nacional, está no ar e muda sozinha. Serve para o README do projeto, a wiki da equipe ou a página de status do seu sistema."
        >
          {api ? (
            <>
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider" style={dim}>
                  Agora
                </span>
                {/* Imagem ao vivo do Worker: muda com o estado. */}
                <img
                  src={badgeUrl(api, uf, doc)}
                  alt={`Selo da ${doc === NFSE_CHOICE ? badgeAlt(uf, doc) : `SEFAZ-${uf}`}`}
                  height={20}
                  className="h-5 w-auto"
                />
              </div>
              <CodeBlock label="Selo em Markdown" code={badgeMarkdown(api, site, uf, doc)} />
              <CodeBlock label="Selo em HTML" code={badgeHtml(api, site, uf, doc)} />
            </>
          ) : selfHosted ? (
            <OnPublicSite hash="selo">
              Esta instalação do monitor não gera o selo. O do site público fala das mesmas SEFAZ.
            </OnPublicSite>
          ) : (
            <NoApi />
          )}
        </Section>

        <Section
          id="quadro"
          title="Quadro para o seu sistema"
          intro="A situação de cada documento da UF, ou da NFS-e Nacional, num quadro pequeno, para pôr num iframe no ERP, no sistema de notas ou na intranet. Ele se atualiza sozinho a cada 5 minutos."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[320px_minmax(0,1fr)] md:items-start">
            <iframe
              src={embedUrl(import.meta.env.BASE_URL, uf, dark, doc)}
              width={320}
              height={embedSize(doc)}
              loading="lazy"
              title={`Prévia do quadro: ${embedTitle(uf, doc)}`}
              className="max-w-full rounded-xl border"
              style={{ borderColor: 'var(--border)' }}
            />
            <div className="flex min-w-0 flex-col gap-3">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={dark}
                  onChange={(e) => setDark(e.target.checked)}
                  className="h-4 w-4"
                />
                Tema escuro
              </label>
              <CodeBlock label="Quadro em HTML" code={embedSnippet(site, uf, dark, doc)} />
              <p className="text-sm leading-relaxed" style={dim}>
                Para mostrar mais de um documento, ponha <code>&amp;doc=nfe,cte</code> no endereço.
                Com menos linhas, dá para diminuir o <code>height</code>.
              </p>
            </div>
          </div>
        </Section>

        <Section
          id="rss"
          title="RSS das ocorrências"
          intro="Quedas, instabilidades e normalizações dos últimos 7 dias, em qualquer leitor de RSS, no Slack (app RSS), no Teams (conector RSS) ou num robô de e-mail."
        >
          <CodeBlock label={`RSS da SEFAZ-${uf}`} code={feedUrl(feedSite, uf)} />
          <CodeBlock label="RSS de todos os estados" code={feedUrl(feedSite)} />
          {selfHosted && (
            <OnPublicSite hash="rss">
              Estes endereços são do site público do projeto: esta instalação do monitor não gera
              RSS.
            </OnPublicSite>
          )}
        </Section>

        <Section
          id="avisos"
          title="Avisos no Teams, no Google Chat, no celular e em outros canais"
          intro="Para receber as quedas, as voltas e as publicações oficiais num canal de chat, rode o monitor no seu servidor. O envio sai de lá, e a URL do canal fica só com você: o monitor público não guarda endereço de webhook de ninguém."
        >
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed">
            <li>
              Crie a URL de entrada do canal. No <strong>Teams</strong>, em <em>Workflows</em>, use
              o modelo “Postar em um canal quando uma solicitação de webhook for recebida”. No{' '}
              <strong>Google Chat</strong>, abra <em>Apps e integrações</em> e depois{' '}
              <em>Webhooks</em>. Para receber no celular, assine um tópico de nome aleatório no
              aplicativo do <strong>ntfy</strong>, que não pede conta.
            </li>
            <li>
              Ponha a URL no <code className="font-mono text-[13px]">.env</code> e suba o monitor
              com o Docker. A coleta roda a cada 5 minutos e avisa a cada mudança.
            </li>
          </ol>
          <CodeBlock label="Avisos no Teams, no Google Chat e no celular" code={SELF_HOST_ALERTS} />
          <p className="text-sm leading-relaxed" style={dim}>
            O mesmo vale para Discord, Slack, Telegram e um webhook assinado com HMAC.{' '}
            <a
              className={link}
              href="https://github.com/felipesauer/monitor-sefaz#notificações"
              target="_blank"
              rel="noopener"
            >
              Todos os canais e tipos de aviso
            </a>
          </p>
        </Section>

        <Section
          id="terminal"
          title="No terminal e em scripts"
          intro={
            <>
              O CLI mostra o status e espera a SEFAZ voltar antes de emitir um lote. Não precisa
              instalar: o npx baixa na hora. Requer Node 20 ou mais novo.{' '}
              <a
                className={link}
                href="https://github.com/felipesauer/monitor-sefaz/tree/main/packages/cli#readme"
                target="_blank"
                rel="noopener"
              >
                Todas as opções
              </a>
            </>
          }
        >
          <CodeBlock label="Comandos do CLI" code={cliSnippet(uf)} />
          <p className="text-sm leading-relaxed" style={dim}>
            O código de saída é 0 com tudo no ar, 2 com algum serviço fora do normal, sem leitura ou
            com a leitura velha, e 1 quando o site não responde.
          </p>
        </Section>

        <Section
          id="ia"
          title="Assistentes de IA (MCP)"
          intro="Com o servidor MCP, o Claude, o ChatGPT, o Cursor e outros respondem se a SEFAZ está no ar, listam as quedas recentes, as Notas Técnicas e a próxima manutenção do SVRS, com os dados do monitor."
        >
          {api ? (
            <>
              <p className="text-sm leading-relaxed">
                <strong>Remoto</strong>, para o Claude na web e o ChatGPT: adicione um conector
                personalizado com este endereço, sem autenticação.
              </p>
              <CodeBlock label="Endereço do servidor MCP" code={mcpUrl(api)} />
              <CodeBlock
                label="Comando do Claude Code"
                code={`claude mcp add --transport http monitor-sefaz ${mcpUrl(api)}`}
              />
            </>
          ) : null}
          <p className="text-sm leading-relaxed">
            <strong>Local</strong>, para o Claude Desktop, o Cursor e afins, no arquivo de
            configuração de servidores MCP:
          </p>
          <CodeBlock label="Configuração do servidor MCP local" code={MCP_LOCAL_CONFIG} />
        </Section>

        <Section
          id="api"
          title="API pública"
          intro="JSON sem chave, com CORS aberto. Cada resposta pode estar até 1 minuto atrás da última coleta. Os dados mudam a cada 5 minutos: consultar mais de uma vez por minuto não traz nada novo."
        >
          {selfHosted ? (
            <CodeBlock label="Exemplo com curl" code={`curl ${site}api/v1/status`} />
          ) : api ? (
            <>
              <CodeBlock label="Exemplo com curl" code={`curl ${api}/api/v1/status`} />
              <ul
                className="flex flex-col divide-y text-sm"
                style={{ borderColor: 'var(--border)' }}
              >
                {API_ROUTES.map((r) => (
                  <li
                    key={r.path}
                    className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:gap-4"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <code className="font-mono text-[13px] sm:w-72 sm:shrink-0">{r.path}</code>
                    <span style={dim}>{r.description}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <NoApi />
          )}
          <p className="text-sm leading-relaxed" style={dim}>
            A descrição completa está no{' '}
            <a
              className={link}
              href={`${import.meta.env.BASE_URL}openapi.json`}
              type="application/json"
            >
              openapi.json
            </a>
            . Os mesmos dados também ficam em arquivos estáticos no site, como{' '}
            <code className="font-mono text-[13px] break-all">{site}data/status.json</code>.
          </p>
        </Section>

        <Section
          id="npm"
          title="Pacotes no npm"
          intro="O código do monitor em pacotes, todos com licença MIT."
        >
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {NPM_PACKAGES.map((p) => (
              <li
                key={p.name}
                className="flex flex-col gap-1 rounded-xl border p-4"
                style={{ borderColor: 'var(--border)' }}
              >
                <a
                  className="inline-flex items-center gap-1.5 font-mono text-[13px] font-semibold hover:underline"
                  href={`https://www.npmjs.com/package/${p.name}`}
                  target="_blank"
                  rel="noopener"
                >
                  {p.name}
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                <span className="text-sm leading-relaxed" style={dim}>
                  {p.description}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </main>

      <Footer />
    </div>
  );
}
