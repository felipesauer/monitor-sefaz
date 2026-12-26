import { ALL_UFS } from '@monitor-sefaz/catalog';
import type { NfseStatus, ServiceStateValue } from '@monitor-sefaz/contracts';
import { STATE_META } from '../components/serviceState.js';
import { DOC_LABEL } from './labels.js';
import { NFSE_LABEL, NFSE_STATE, NFSE_UNREAD_LABEL } from './nfse.js';
import { NFSE, pagePath } from './pages.js';
import { STALE_AFTER_MS } from './time.js';
import { DOCUMENTS } from './ufFacts.js';

/** Caminho do quadro embutível, relativo à raiz do site. */
export const EMBED_PATH = 'embed.html';

/** Altura que mostra os oito documentos, a hora e o aviso de leitura velha sem cortar. */
export const EMBED_HEIGHT = 390;

/** A altura para `rows` linhas, também com lugar para o aviso de leitura velha. */
export function embedHeight(rows: number): number {
  return EMBED_HEIGHT - (DOCUMENTS.length - rows) * 30;
}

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
 *   <iframe src="<site>/embed.html?uf=MT" width="320" height="390"></iframe>
 *
 * É uma página sozinha, sem React: lê o `data/status.json` publicado (o mesmo
 * do site), mostra o estado de cada documento da UF e se atualiza a cada 5
 * minutos. `&doc=nfe,cte` deixa só os documentos pedidos, `?doc=nfse` mostra a NFS-e Nacional (as
 * APIs de produção do `data/nfse.json`), e `&tema=escuro` troca as cores. Uma leitura com mais de 30 minutos sai
 * com aviso, a data e as bolinhas apagadas: dentro de um ERP, ninguém confere a hora.
 * Os dados entram na página só como texto (`textContent`), nunca como HTML.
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
    nfse: Object.fromEntries(
      (Object.keys(NFSE_LABEL) as NfseStatus[]).map((s) => [
        s,
        { label: NFSE_LABEL[s], color: STATE_COLOR[NFSE_STATE[s]] },
      ])
    ),
    unread: { label: NFSE_UNREAD_LABEL, color: STATE_COLOR.ERROR },
    nfsePath: pagePath(NFSE),
    staleAfterMs: STALE_AFTER_MS,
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
<title>Status da SEFAZ | Monitor SEFAZ</title>
<style>
  :root { color-scheme: light; --bg: #fff; --text: #1f2430; --dim: #6b7280; --border: #e5e7eb; --warn-bg: #fef3c7; --warn: #78350f; }
  :root.escuro { color-scheme: dark; --bg: #1b1e26; --text: #e6e8ee; --dim: #9aa1ad; --border: #2e3340; --warn-bg: #3b2a0a; --warn: #fcd34d; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 12px; font: 14px/1.4 system-ui, sans-serif; background: var(--bg); color: var(--text); }
  h1 { margin: 0 0 8px; font-size: 15px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid var(--border); }
  li:first-child { border-top: 0; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .doc { font-weight: 600; min-width: 56px; }
  .state { margin-left: auto; color: var(--dim); }
  #aviso { margin: 0 0 6px; padding: 6px 8px; border-radius: 6px; font-size: 12px; background: var(--warn-bg); color: var(--warn); }
  .velho .dot { opacity: 0.35; }
  footer { margin-top: 8px; font-size: 12px; color: var(--dim); }
  a { color: inherit; }
</style>
</head>
<body>
<main aria-labelledby="titulo">
<h1 id="titulo">Status da SEFAZ</h1>
<p id="aviso" role="status" hidden></p>
<ul id="lista"><li>Carregando…</li></ul>
<footer><span id="hora"></span> · <a id="link" href="${siteUrl}" target="_blank" rel="noopener">Monitor SEFAZ</a></footer>
</main>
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
  // Os documentos do endereço (?doc=nfe,cte), em qualquer caixa e com ou sem hífen.
  function sigla(text) { return text.replace(/-/g, '').trim().toLowerCase(); }
  var pedidos = (params.get('doc') || '').split(',').filter(function (d) { return sigla(d); });
  // A NFS-e Nacional é uma só para o país: vale sem a UF, e sozinha.
  var nfse = pedidos.some(function (d) { return sigla(d) === 'nfse'; });
  if (nfse && pedidos.length > 1) {
    lista.replaceChildren(item('A NFS-e Nacional tem um quadro só dela: use ?doc=nfse.'));
    return;
  }
  if (!nfse && cfg.ufs.indexOf(uf) < 0) {
    lista.replaceChildren(item('Informe a UF no endereço, por exemplo ?uf=MT.'));
    return;
  }
  var errado = nfse ? undefined : pedidos.filter(function (d) {
    return !cfg.documents.some(function (doc) { return sigla(doc.id) === sigla(d); });
  })[0];
  if (errado !== undefined) {
    lista.replaceChildren(
      item('Documento desconhecido: ' + errado.trim() + '. Use, por exemplo, ?uf=' + uf + '&doc=nfe,cte.')
    );
    return;
  }
  var documentos = cfg.documents.filter(function (doc) {
    return !pedidos.length || pedidos.some(function (d) { return sigla(d) === sigla(doc.id); });
  });
  document.getElementById('titulo').textContent = nfse ? 'NFS-e Nacional' : 'Status da SEFAZ-' + uf;
  document.getElementById('link').href =
    cfg.siteUrl + (nfse ? cfg.nfsePath : 'sefaz-' + uf.toLowerCase() + '/');
  var last = null;
  var fuso = 'America/Sao_Paulo';
  function dia(at) {
    return at.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: fuso });
  }
  // A data só aparece quando a leitura não é de hoje; sem ela, a hora engana.
  function quando(at) {
    var hora = at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: fuso });
    return (dia(at) === dia(new Date()) ? 'às ' : 'em ' + dia(at) + ' às ') + hora;
  }
  function linha(rotulo, meta) {
    var li = document.createElement('li');
    var dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.background = meta.color;
    var name = document.createElement('span');
    name.className = 'doc';
    name.textContent = rotulo;
    var state = document.createElement('span');
    state.className = 'state';
    state.textContent = meta.label;
    li.append(dot, name, state);
    return li;
  }
  // Só a produção: a produção restrita é o ambiente de testes.
  function linhasNfse(file) {
    return file.services
      .filter(function (s) { return s.environment === 'producao'; })
      .map(function (s) {
        return linha(s.name.replace(/\\s*\\(.*\\)$/, ''), s.unread ? cfg.unread : cfg.nfse[s.status] || cfg.unread);
      });
  }
  function linhasSefaz(snapshot) {
    var rows = [];
    documentos.forEach(function (doc) {
      var svc = snapshot.services.find(function (s) { return s.document === doc.id && s.uf === uf; });
      // Quem pediu o documento pelo nome precisa saber que ele ficou sem leitura.
      if (!svc && !pedidos.length) return;
      rows.push(linha(doc.label, svc ? cfg.states[svc.state] || cfg.states.ERROR : cfg.unread));
    });
    return rows;
  }
  function render(file) {
    last = file;
    var rows = nfse ? linhasNfse(file) : linhasSefaz(file);
    var vazio = nfse ? 'Sem leitura da NFS-e Nacional.' : 'Sem leitura para esta UF.';
    lista.replaceChildren.apply(lista, rows.length ? rows : [item(vazio)]);
    var at = new Date(nfse ? file.measuredAt : file.generatedAt);
    document.getElementById('hora').textContent = isNaN(at)
      ? ''
      : 'Atualizado ' + quando(at) + ' (Brasília)';
    var velho = isNaN(at) || Date.now() - at >= cfg.staleAfterMs;
    var aviso = document.getElementById('aviso');
    aviso.hidden = !velho;
    aviso.textContent = velho ? 'Dados desatualizados: o status pode ter mudado.' : '';
    lista.className = velho ? 'velho' : '';
  }
  function load() {
    fetch(nfse ? 'data/nfse.json' : 'data/status.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(render)
      .catch(function () {
        // Uma atualização que falha não apaga a lista: ela fica, com a idade conferida.
        if (last) render(last);
        else lista.replaceChildren(item('Não foi possível ler o status agora.'));
      });
  }
  load();
  setInterval(load, 5 * 60 * 1000);
})();
</script>
</body>
</html>
`;
}
