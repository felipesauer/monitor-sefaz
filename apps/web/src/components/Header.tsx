import { useState } from 'react';
import { Activity, Moon, Pause, Play, RefreshCw, Search, Sun, X } from 'lucide-react';
import { AlertsMenu } from './AlertsMenu.js';
import { GitHubStarButton } from './GitHubStarButton.js';
import { SiteNav, type SiteTab } from './SiteNav.js';
import { UfSearch } from './UfSearch.js';

/** Modos de layout do painel (espelha o monitorsefaz). */
interface HeaderProps {
  onToggleTheme: () => void;
  /** Hora da leitura: a faixa do topo de cada página já mostra, o cabeçalho não. */
  generatedAt?: string;
  /** Rótulo da atualização automática (o botão de pausa diz o mesmo no título). */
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
  paused,
  onTogglePause,
  onRefresh,
  homeHref,
  currentTab,
}: HeaderProps) {
  const Title = homeHref ? 'p' : 'h1';
  // No celular a busca não cabe na linha da marca: um botão abre uma linha só
  // para ela, logo abaixo, já com o cursor.
  const [searchOpen, setSearchOpen] = useState(false);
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
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 xl:flex-nowrap xl:gap-6">
        {homeHref ? (
          <a href={homeHref} className="flex min-w-0 shrink-0 items-center gap-3">
            {brand}
          </a>
        ) : (
          <div className="flex min-w-0 shrink-0 items-center gap-3">{brand}</div>
        )}

        {/* A partir de 1280px as abas ficam na mesma linha da marca; abaixo disso a
            linha quebra e elas descem para baixo de tudo (order-last). Com seis abas,
            em 1024 a linha única passava da tela. */}
        {searchOpen && (
          <div id="busca-celular" className="order-last w-full md:hidden">
            <UfSearch autoFocus />
          </div>
        )}

        <SiteNav
          current={currentTab}
          className="order-last -mx-1 w-[calc(100%+0.5rem)] xl:order-none xl:mx-0 xl:mr-auto xl:w-auto"
        />

        <div className="flex shrink-0 items-center gap-2">
          {/* Entre md e xl as abas descem para a linha de baixo e sobra espaço;
              em xl elas dividem a linha com tudo e a busca sai para dar lugar ao
              Receber alertas. */}
          <UfSearch className="hidden w-56 md:block xl:hidden" />
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-[10px] border transition-colors hover:opacity-80 md:hidden"
            style={{ background: 'var(--surface)' }}
            aria-expanded={searchOpen}
            aria-controls="busca-celular"
            aria-label={searchOpen ? 'Fechar a busca' : 'Buscar estado'}
          >
            {searchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>
          {/* No celular a estrela sai: o rodapé já leva ao código. O texto "Star no
              GitHub" só aparece entre lg e xl, onde sobra espaço; nas outras larguras
              ela fica com o ícone e o número, e o lugar vai para o Receber alertas. */}
          <span className="hidden sm:contents">
            <GitHubStarButton />
          </span>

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
          {/* O botão de destaque do protótipo: liga os avisos de qualquer estado
              sem precisar abrir a página dele. */}
          <AlertsMenu />
        </div>
      </div>
    </header>
  );
}
