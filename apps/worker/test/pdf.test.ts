import { describe, it, expect, vi } from 'vitest';
import { allowedPdfUrl, fetchPdf, PDF_MAX_BYTES } from '../src/pdf.js';
import worker, { type Env } from '../src/index.js';

const CORS = { 'Access-Control-Allow-Origin': '*' };
const NT = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=abc%3D';

function pdfResponse(bytes = '%PDF-1.7 conteúdo', init: ResponseInit = {}): Response {
  const res = new Response(new TextEncoder().encode(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="NT 2026.005 v1.01.pdf"',
    },
    ...init,
  });
  Object.defineProperty(res, 'url', { value: NT });
  return res;
}

describe('allowedPdfUrl', () => {
  it('aceita só os portais das NTs, sem usuário nem porta', () => {
    expect(allowedPdfUrl(NT)?.hostname).toBe('www.nfe.fazenda.gov.br');
    expect(allowedPdfUrl('https://www.cte.fazenda.gov.br/portal/x.aspx')).not.toBeNull();
    expect(allowedPdfUrl('https://dfe-portal.svrs.rs.gov.br/Nfcom/Download?id=1')).not.toBeNull();
    expect(allowedPdfUrl('http://www.nfe.fazenda.gov.br/a')?.protocol).toBe('https:');
    expect(allowedPdfUrl('https://evil.example/a.pdf')).toBeNull();
    expect(allowedPdfUrl('https://www.nfe.fazenda.gov.br.evil.example/a')).toBeNull();
    expect(allowedPdfUrl('https://u:p@www.nfe.fazenda.gov.br/a')).toBeNull();
    expect(allowedPdfUrl('https://www.nfe.fazenda.gov.br:8443/a')).toBeNull();
    expect(allowedPdfUrl('javascript:alert(1)')).toBeNull();
    expect(allowedPdfUrl(null)).toBeNull();
  });
});

describe('fetchPdf', () => {
  it('devolve o PDF para abrir na página, com o nome do arquivo', async () => {
    const fetchImpl = vi.fn(async () => pdfResponse());
    const res = await fetchPdf(NT, CORS, fetchImpl as unknown as typeof fetch);
    expect(res).toBeInstanceOf(Response);
    const ok = res as Response;
    expect(ok.headers.get('Content-Type')).toBe('application/pdf');
    expect(ok.headers.get('Content-Disposition')).toBe('inline; filename="NT 2026.005 v1.01.pdf"');
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(await ok.text()).toBe('%PDF-1.7 conteúdo');
  });

  it('recusa o que não é PDF, endereço de fora e redirecionamento para fora', async () => {
    const html = vi.fn(async () => pdfResponse('<html>erro</html>'));
    expect(await fetchPdf(NT, CORS, html as unknown as typeof fetch)).toEqual({
      status: 415,
      message: 'o endereço não é um PDF',
    });

    const never = vi.fn();
    expect(await fetchPdf('https://evil.example/a.pdf', CORS, never)).toMatchObject({
      status: 400,
    });
    expect(never).not.toHaveBeenCalled();

    const away = vi.fn(async () => {
      const res = pdfResponse();
      Object.defineProperty(res, 'url', { value: 'https://evil.example/a.pdf' });
      return res;
    });
    expect(await fetchPdf(NT, CORS, away as unknown as typeof fetch)).toMatchObject({
      status: 502,
    });
  });

  it('recusa arquivo grande demais e erro do portal', async () => {
    const big = vi.fn(async () =>
      pdfResponse('%PDF', { headers: { 'Content-Length': String(PDF_MAX_BYTES + 1) } })
    );
    expect(await fetchPdf(NT, CORS, big as unknown as typeof fetch)).toMatchObject({
      status: 413,
    });
    const down = vi.fn(async () => new Response('x', { status: 500 }));
    expect(await fetchPdf(NT, CORS, down as unknown as typeof fetch)).toMatchObject({
      status: 502,
    });
  });

  it('quando o https falha antes de responder, tenta o mesmo arquivo por http', async () => {
    const fetchImpl = vi.fn(async (target: string) => {
      if (target.startsWith('https:')) throw new TypeError('certificado não reconhecido');
      return pdfResponse();
    });
    const res = await fetchPdf(NT, CORS, fetchImpl as unknown as typeof fetch);
    expect(res).toBeInstanceOf(Response);
    expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual([NT, NT.replace('https:', 'http:')]);

    const never = vi.fn(async () => {
      throw new TypeError('fora do ar');
    });
    expect(await fetchPdf(NT, CORS, never as unknown as typeof fetch)).toMatchObject({
      status: 502,
      message: 'o portal não respondeu',
    });
    expect(never).toHaveBeenCalledTimes(2);
  });
});

describe('fetchPdf com resposta fora do comum', () => {
  it('nome com % que não é escape: devolve o PDF, sem lançar', async () => {
    const fetchImpl = vi.fn(async () =>
      pdfResponse('%PDF-1.7', {
        headers: { 'Content-Disposition': 'attachment; filename="NT_100%.pdf"' },
      })
    );
    const res = (await fetchPdf(NT, CORS, fetchImpl as unknown as typeof fetch)) as Response;
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toBe('inline; filename="NT_100_.pdf"');
  });

  it('conexão que cai antes do primeiro pedaço: 502', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.error(new Error('conexão encerrada'));
            },
          })
        )
    );
    expect(await fetchPdf(NT, CORS, fetchImpl as unknown as typeof fetch)).toEqual({
      status: 502,
      message: 'o portal não respondeu',
    });
  });
});

describe('rota /pdf', () => {
  it('responde erro em JSON para endereço fora dos portais', async () => {
    const res = await worker.fetch(
      new Request('https://w.example/pdf?url=https%3A%2F%2Fevil.example%2Fa.pdf'),
      {} as Env
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'endereço fora dos portais aceitos' });
  });

  it('só aceita GET', async () => {
    const res = await worker.fetch(
      new Request('https://w.example/pdf', { method: 'POST' }),
      {} as Env
    );
    expect(res.status).toBe(405);
  });
});
