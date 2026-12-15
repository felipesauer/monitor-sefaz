import { ALL_UFS } from '@monitor-sefaz/catalog';
import type { ServiceStateValue } from '@monitor-sefaz/contracts';
import { STATE_META } from '../components/serviceState.js';
import { DOC_LABEL } from './labels.js';
import { DOCUMENTS } from './ufFacts.js';

/** Caminho do quadro embutível, relativo à raiz do site. */
export const EMBED_PATH = 'embed.html';

/** Cores dos estados, as mesmas do tema do site (styles.css). */
const STATE_COLOR: Record<ServiceStateValue, string> = {
  OPERATIONAL: 'oklch(0.68 0.18 152)',
  CONTINGENCY: 'oklch(0.6 0.19 264)',
  SLOWDOWN: 'oklch(0.78 0.16 75)',
  DOWN: 'oklch(0.63 0.23 27)',
  ERROR: 'oklch(0.6 0.02 260)',
};

/**
 * Quadro de status para pôr num iframe, em ERPs e sistemas de nota:
 *   <iframe src="<site>/embed.html?uf=MT" width="320" height="260"></iframe>
 *
 * É uma página sozinha, sem React: lê o `data/status.json` publicado (o mesmo
 * do site), mostra o estado de cada documento da UF e se atualiza a cada 5
 * minutos. `?tema=escuro` troca as cores. Os dados entram na página só como
 * texto (`textContent`), nunca como HTML.
 */
export function renderEmbed(siteUrl: string): string {
  const config = {
    ufs: ALL_UFS,
    documents: DOCUMENTS.map((d) => ({ id: d, label: DOC_LABEL[d] ?? d })),
    states: Object.fromEntries(
      (Object.keys(STATE_META) as ServiceStateValue[]).map((s) => [
        s,
        { label: STATE_META[s].label, color: STATE_COLOR[s] },
      ])
    ),
    siteUrl,
  };
  // `<` escapado: o JSON vai dentro de <script> e não pode fechar a tag.
  const json = JSON.stringify(config).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Status da SEFAZ — Monitor SEFAZ</title>
<style>
  :root { color-scheme: light; --bg: #fff; --text: #1f2430; --dim: #6b7280; --border: #e5e7eb; }
  :root.escuro { color-scheme: dark; --bg: #1b1e26; --text: #e6e8ee; --dim: #9aa1ad; --border: #2e3340; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 12px; font: 14px/1.4 system-ui, sans-serif; background: var(--bg); color: var(--text); }
  h1 { margin: 0 0 8px; font-size: 15px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid var(--border); }
  li:first-child { border-top: 0; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .doc { font-weight: 600; min-width: 56px; }
  .state { margin-left: auto; color: var(--dim); }
  footer { margin-top: 8px; font-size: 12px; color: var(--dim); }
  a { color: inherit; }
</style>
</head>
<body>
<h1 id="titulo">Status da SEFAZ</h1>
<ul id="lista"><li>Carregando…</li></ul>
<footer><span id="hora"></span> · <a id="link" href="${siteUrl}" target="_blank" rel="noopener">Monitor SEFAZ</a></footer>
<script>
(function () {
  var cfg = ${json};
  var params = new URLSearchParams(location.search);
  if (params.get('tema') === 'escuro') document.documentElement.className = 'escuro';
  var uf = (params.get('uf') || '').toUpperCase();
  var lista = document.getElementById('lista');
  function item(text) {
    var li = document.createElement('li');
    li.textContent = text;
    return li;
  }
  if (cfg.ufs.indexOf(uf) < 0) {
    lista.replaceChildren(item('Informe a UF no endereço, por exemplo ?uf=MT.'));
    return;
  }
  document.getElementById('titulo').textContent = 'Status da SEFAZ-' + uf;
  document.getElementById('link').href = cfg.siteUrl + 'sefaz-' + uf.toLowerCase() + '/';
  function render(snapshot) {
    var rows = [];
    cfg.documents.forEach(function (doc) {
      var svc = snapshot.services.find(function (s) { return s.document === doc.id && s.uf === uf; });
      if (!svc) return;
      var meta = cfg.states[svc.state] || cfg.states.ERROR;
      var li = document.createElement('li');
      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = meta.color;
      var name = document.createElement('span');
      name.className = 'doc';
      name.textContent = doc.label;
      var state = document.createElement('span');
      state.className = 'state';
      state.textContent = meta.label;
      li.append(dot, name, state);
      rows.push(li);
    });
    lista.replaceChildren.apply(lista, rows.length ? rows : [item('Sem leitura para esta UF.')]);
    var at = new Date(snapshot.generatedAt);
    document.getElementById('hora').textContent = isNaN(at)
      ? ''
      : 'Atualizado às ' + at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) + ' (Brasília)';
  }
  function load() {
    fetch('data/status.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(render)
      .catch(function () { lista.replaceChildren(item('Não foi possível ler o status agora.')); });
  }
  load();
  setInterval(load, 5 * 60 * 1000);
})();
</script>
</body>
</html>
`;
}
