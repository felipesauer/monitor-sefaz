import { Activity, Moon, Pause, Play, RefreshCw, Sun } from 'lucide-react';
import { GitHubStarButton } from './GitHubStarButton.js';
import { SiteNav, type SiteTab } from './SiteNav.js';

/** Modos de layout do painel (espelha o monitorsefaz). */
interface HeaderProps {
  onToggleTheme: () => void;
  /** Modos de layout do painel. As páginas por UF não têm: sem eles, o seletor some. */
  generatedAt?: string;
  refreshLabel: string;
  paused: boolean;
  onTogglePause: () => void;
  onRefresh: () => void;
  /**
   * Nas páginas internas, a marca vira link para o painel e deixa o <h1> para
   * o assunto da página.
   */
  homeHref?: string;
  /** Aba do site em que a página está (nenhuma nas páginas por UF). */
  currentTab?: SiteTab;
}

/** Cabeçalho: marca, modos de layout, atualização e controles. */
export function Header({
  onToggleTheme,
  generatedAt,
  refreshLabel,
  paused,
  onTogglePause,
  onRefresh,
  homeHref,
  currentTab,
}: HeaderProps) {
  const Title = homeHref ? 'p' : 'h1';
  const brand = (
    <>
      {/* Quadrado escuro com o pulso verde: a marca nova (rodada 9). Fica escuro
          também no tema escuro, com uma borda para não sumir no fundo. */}
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border"
        style={{ background: 'var(--hero-bg)', borderColor: 'var(--hero-surface)' }}
      >
        <Activity className="h-[18px] w-[18px]" style={{ color: 'var(--brand-pulse)' }} />
      </div>
      <Title className="whitespace-nowrap font-display text-[17px] font-bold leading-tight sm:text-lg">
        Monitor SEFAZ
      </Title>
    </>
  );

  return (
    <header
      className="sticky top-0 z-20 border-b backdrop-blur"
      style={{ background: 'color-mix(in srgb, var(--surface) 88%, transparent)' }}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 lg:flex-nowrap lg:gap-6">
        {homeHref ? (
          <a href={homeHref} className="flex min-w-0 items-center gap-3">
            {brand}
          </a>
        ) : (
          <div className="flex min-w-0 items-center gap-3">{brand}</div>
        )}

        {/* No desktop as abas ficam na mesma linha da marca; no celular a linha
            quebra e elas descem para baixo de tudo (order-last). */}
        <SiteNav
          current={currentTab}
          className="order-last -mx-1 w-[calc(100%+0.5rem)] lg:order-none lg:mx-0 lg:mr-auto lg:w-auto"
        />

        <div className="flex shrink-0 items-center gap-2">
          {/* atualização */}
          <div className="hidden text-right text-xs xl:block" style={{ color: 'var(--text-dim)' }}>
            {generatedAt && (
              <div>
                Atualizado:{' '}
                <span className="font-medium">
                  {new Date(generatedAt).toLocaleTimeString('pt-BR')}
                </span>
              </div>
            )}
            <div className="text-[11px]">{refreshLabel}</div>
          </div>

          <GitHubStarButton />

          {/* controles */}
          <button
            type="button"
            onClick={onRefresh}
            className="hidden h-9 w-9 items-center justify-center rounded-[10px] border sm:flex transition-colors hover:opacity-80"
            style={{ background: 'var(--surface)' }}
            title="Atualizar agora"
            aria-label="Atualizar agora"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            className="hidden h-9 w-9 items-center justify-center rounded-[10px] border sm:flex transition-colors hover:opacity-80"
            style={{ background: 'var(--surface)' }}
            title={paused ? 'Retomar atualização' : 'Pausar atualização'}
            aria-label={paused ? 'Retomar' : 'Pausar'}
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] border transition-colors hover:opacity-80"
            style={{ background: 'var(--surface)' }}
            title="Alternar tema"
            aria-label="Alternar tema"
          >
            {/* O ícone segue a classe `dark` do <html> via CSS, não o estado do
                React: assim ele já sai certo no HTML pré-renderizado. */}
            <Sun className="hidden h-4 w-4 dark:block" />
            <Moon className="h-4 w-4 dark:hidden" />
          </button>
        </div>
      </div>
    </header>
  );
}
