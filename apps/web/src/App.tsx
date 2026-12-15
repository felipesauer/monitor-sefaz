import { pageId, type Page } from './lib/pages.js';
import type { PageView } from './pageViews.js';

export function App({ page, View }: { page: Page; View: PageView }) {
  // O data-page vai no HTML pré-renderizado: é como o cliente sabe qual
  // página hidratar sem depender do formato da URL.
  return (
    <div data-page={pageId(page)}>
      <View page={page} />
    </div>
  );
}
