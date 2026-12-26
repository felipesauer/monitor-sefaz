import { useId, useState } from 'react';
import { Bus, Check, FileText, Globe, Hash, MapPin, Receipt, type LucideIcon } from 'lucide-react';
import { ALERT_THEMES, chosenFeeds, findByPush, type AlertTheme } from '../lib/alerts.js';
import { joinList } from '../lib/list.js';
import { useHydrated } from '../hooks/useHydrated.js';
import { CodeBlock } from './CodeBlock.js';
import { PushToggle } from './PushToggle.js';
import { collectedFileHref } from '../lib/selfHost.js';

const ICON: Record<AlertTheme['id'], LucideIcon> = {
  uf: MapPin,
  bpe: Bus,
  nfse: Receipt,
  nt: FileText,
};

const SLACK_HELP = 'https://slack.com/help/articles/218688467-Add-RSS-feeds-to-Slack';

const dim = { color: 'var(--text-dim)' };

const choiceStyle = (active: boolean) =>
  active
    ? {
        background: 'color-mix(in srgb, var(--accent) 8%, var(--surface))',
        borderColor: 'var(--link)',
        color: 'var(--text)',
      }
    : { background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' };

const choiceClass =
  'border transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--link)]';

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2.5">
      <p id={id} className="flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden="true"
          className="flex h-5 w-5 items-center justify-center rounded-full font-mono text-[11px] font-bold"
          style={{ background: 'var(--tab-active-bg)', color: 'var(--tab-active-text)' }}
        >
          {n}
        </span>
        {title}
      </p>
      {children}
    </div>
  );
}

function CheckMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border"
      style={
        on
          ? { background: 'var(--accent)', borderColor: 'transparent', color: '#fff' }
          : { background: 'var(--surface)', borderColor: 'var(--text-dim)' }
      }
    >
      {on && <Check className="h-3.5 w-3.5" />}
    </span>
  );
}

type Channel = 'slack' | 'browser';

interface Props {
  /** O tema aberto de início. */
  readonly theme?: AlertTheme['id'];
  /** Chaves de aviso já ligadas neste navegador: abre no tema da primeira. */
  readonly active?: readonly string[];
  /** Todos os assuntos do tema já marcados. */
  readonly preselect?: boolean;
}

/**
 * Escolher o que receber em três passos à vista: o tema, os assuntos dele e por
 * onde chega. No Slack, cada assunto é um RSS que o app oficial de RSS assina no
 * canal, sem cadastro e sem guardar nada aqui. No navegador, é o Web Push.
 */
export function AlertPicker({ theme: initial = 'uf', active = [], preselect = false }: Props) {
  const hydrated = useHydrated();
  const on = active.map(findByPush).find((found) => found !== null);
  const [themeId, setThemeId] = useState<AlertTheme['id']>(on?.theme.id ?? initial);
  const theme = ALERT_THEMES.find((t) => t.id === themeId)!;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() =>
    on
      ? new Set(
          active.flatMap((topic) => {
            const found = findByPush(topic);
            return found?.theme.id === on.theme.id ? [found.subject.id] : [];
          })
        )
      : new Set(preselect ? theme.subjects.map((s) => s.id) : [])
  );
  const [channel, setChannel] = useState<Channel>(on ? 'browser' : 'slack');

  const pickTheme = (next: AlertTheme) => {
    setThemeId(next.id);
    // Um tema de um assunto só não tem o que escolher no passo 2.
    setChosen(new Set(next.subjects.length === 1 ? [next.subjects[0]!.id] : []));
  };
  const toggle = (id: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const picked = theme.subjects.filter((s) => chosen.has(s.id));
  const withoutPush = picked.filter((s) => !s.push);
  const all = picked.length === theme.subjects.length;
  const feedUrl = (path: string) => {
    const href = collectedFileHref(path);
    return hydrated ? new URL(href, window.location.origin).href : href;
  };

  return (
    <div className="flex flex-col gap-5">
      <Step n={1} title="Escolha o tema">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ALERT_THEMES.map((t) => {
            const Icon = ICON[t.id];
            const selected = t.id === themeId;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={selected}
                onClick={() => pickTheme(t)}
                className={`${choiceClass} flex flex-col gap-1 rounded-xl p-3 text-left`}
                style={choiceStyle(selected)}
              >
                <Icon
                  className="h-5 w-5"
                  style={{ color: selected ? 'var(--link)' : 'var(--text-dim)' }}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold leading-tight">{t.label}</span>
                <span className="text-xs leading-tight" style={dim}>
                  {t.hint}
                </span>
              </button>
            );
          })}
        </div>
      </Step>

      <Step n={2} title={theme.id === 'uf' ? 'Escolha os estados' : 'Escolha os assuntos'}>
        {theme.id === 'uf' ? (
          <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-9">
            {theme.subjects.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={chosen.has(s.id)}
                // Começa pela sigla, o texto do botão: quem usa a voz diz o que lê na tela.
                aria-label={`${s.id}, ${s.label}`}
                title={s.label}
                onClick={() => toggle(s.id)}
                className={`${choiceClass} h-9 rounded-lg text-center font-mono text-[13px] font-semibold`}
                style={
                  chosen.has(s.id)
                    ? { background: 'var(--accent)', borderColor: 'transparent', color: '#fff' }
                    : choiceStyle(false)
                }
              >
                {s.id}
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {theme.subjects.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={chosen.has(s.id)}
                onClick={() => toggle(s.id)}
                className={`${choiceClass} flex items-start gap-2.5 rounded-xl p-3 text-left`}
                style={choiceStyle(chosen.has(s.id))}
              >
                <CheckMark on={chosen.has(s.id)} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-semibold leading-tight">{s.label}</span>
                  <span className="text-xs leading-snug" style={dim}>
                    {s.hint}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        {theme.subjects.length > 1 && theme.id !== 'uf' && (
          <button
            type="button"
            onClick={() => setChosen(new Set(all ? [] : theme.subjects.map((s) => s.id)))}
            className="min-h-8 self-start text-xs font-semibold hover:underline"
            style={{ color: 'var(--link)' }}
          >
            {all ? 'Desmarcar todos' : 'Marcar todos'}
          </button>
        )}
      </Step>

      <Step n={3} title="Escolha onde receber">
        <div
          className="grid grid-cols-2 gap-1 rounded-xl p-1"
          style={{ background: 'var(--surface-2)' }}
        >
          {(
            [
              ['slack', 'No Slack', Hash],
              ['browser', 'Neste navegador', Globe],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={channel === id}
              onClick={() => setChannel(id)}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold"
              style={
                channel === id
                  ? { background: 'var(--surface)', boxShadow: 'var(--shadow)' }
                  : { color: 'var(--text-dim)' }
              }
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {picked.length === 0 ? (
          <p className="text-sm" style={dim}>
            {theme.id === 'uf' ? 'Marque ao menos um estado' : 'Marque ao menos um assunto'} no
            passo 2.
          </p>
        ) : channel === 'slack' ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm" style={dim}>
              {chosenFeeds(theme, chosen).length === 1
                ? 'Cole este comando no canal do Slack que vai receber os avisos:'
                : 'Cole cada comando, um por vez, no canal do Slack que vai receber os avisos:'}
            </p>
            {chosenFeeds(theme, chosen).map((s) => (
              <CodeBlock
                key={s.id}
                label={`Comando do Slack: ${s.label}`}
                code={`/feed subscribe ${feedUrl(s.feed)}`}
              />
            ))}
            <p className="text-xs leading-relaxed" style={dim}>
              Funciona em todos os planos, com o app RSS do Slack instalado no workspace.{' '}
              <a
                href={SLACK_HELP}
                target="_blank"
                rel="noreferrer"
                className="font-semibold hover:underline"
                style={{ color: 'var(--link)' }}
              >
                Como instalar o app RSS
              </a>
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {picked.map((s) => s.push && <PushToggle key={s.push.topic} {...s.push} />)}
            {withoutPush.length > 0 && (
              <p className="text-sm" style={dim}>
                {joinList(withoutPush.map((s) => s.label))}: só no Slack, por enquanto.
              </p>
            )}
          </div>
        )}
      </Step>
    </div>
  );
}
