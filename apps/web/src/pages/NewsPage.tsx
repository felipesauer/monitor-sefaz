import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Newspaper } from 'lucide-react';
import { useNews } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { Header } from '../components/Header.js';
import { Footer } from '../components/Footer.js';
import { NewsList } from '../components/NewsList.js';
import { HOME, pageHref } from '../lib/pages.js';
import { formatNewsDate } from '../lib/news.js';

const dim = { color: 'var(--text-dim)' };

/**
 * Aba de notícias: o feed que o GitHub Actions monta de hora em hora com o que
 * sai nos portais da NF-e e do CT-e (Notas Técnicas, Informes Técnicos, Ajustes
 * SINIEF) e nas notícias da Receita Federal que tratam de documentos fiscais.
 * O site só lê o news.json publicado; não busca nada nas fontes.
 */
export function NewsPage() {
  const { toggle } = useTheme();
  const queryClient = useQueryClient();
  const [paused, setPaused] = useState(false);
  const news = useNews();
  const items = news.data?.items ?? [];
  const updatedAt = news.data && Date.parse(news.data.updatedAt) > 0 ? news.data.updatedAt : null;

  return (
    <div style={{ minHeight: '100vh' }}>
      <Header
        homeHref={pageHref(HOME)}
        currentTab="news"
        onToggleTheme={toggle}
        refreshLabel={paused ? 'Atualização pausada' : 'Atualização automática'}
        paused={paused}
        onTogglePause={() => setPaused((v) => !v)}
        onRefresh={() => void queryClient.invalidateQueries()}
      />

      <main className="mx-auto flex max-w-4xl flex-col gap-5 px-4 py-6">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold leading-tight">Notícias da SEFAZ e dos DF-e</h1>
          <p className="text-sm leading-relaxed" style={dim}>
            Notas Técnicas, Informes Técnicos, Ajustes SINIEF e notícias da Receita Federal sobre
            NF-e, NFC-e, CT-e, MDF-e e os outros documentos fiscais eletrônicos, reunidos
            automaticamente de hora em hora a partir das fontes públicas oficiais.
          </p>
        </div>

        <section
          className="rounded-xl border p-4 sm:p-5"
          style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
        >
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
            <Newspaper className="h-4 w-4" style={{ color: 'var(--link)' }} />
            Publicações recentes
          </h2>
          {news.isLoading && (
            <p className="text-sm" style={dim} aria-busy="true">
              Carregando as publicações…
            </p>
          )}
          {news.data &&
            (items.length > 0 ? (
              <NewsList items={items} />
            ) : (
              <p className="text-sm" style={dim}>
                O feed ainda não tem publicações. Ele é montado pela coleta e aparece aqui depois da
                primeira rodada.
              </p>
            ))}
          {updatedAt && (
            <p className="mt-4 text-xs" style={dim}>
              Feed atualizado em {formatNewsDate(updatedAt)}. Os links levam às fontes oficiais.
            </p>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
