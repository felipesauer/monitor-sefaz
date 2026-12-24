import { describe, it, expect, vi } from 'vitest';
import { allowedPdfUrl, fetchPdf, PDF_MAX_BYTES } from '../src/pdf.js';
import worker, { type Env } from '../src/index.js';

const CORS = { 'Access-Control-Allow-Origin': '*' };
const NT = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=abc%3D';

function pdfResponse(bytes = '%PDF-1.7 conteúdo', init: ResponseInit = {}): Response {
  return new Response(new TextEncoder().encode(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="NT 2026.005 v1.01.pdf"',
    },
    ...init,
  });
}

const redirectTo = (location: string) =>
  new Response(null, { status: 302, headers: { Location: location } });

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

    // Página do portal que não é arquivo: nem chega a pedir.
    const page = 'https://www.nfe.fazenda.gov.br/portal/principal.aspx';
    expect(await fetchPdf(page, CORS, never)).toMatchObject({ status: 400 });
    expect(never).not.toHaveBeenCalled();

    const away = vi.fn(async () => redirectTo('https://evil.example/a.pdf'));
    expect(await fetchPdf(NT, CORS, away as unknown as typeof fetch)).toMatchObject({
      status: 502,
      message: 'o portal redirecionou para outro endereço',
    });
    expect(away).toHaveBeenCalledOnce(); // o outro endereço nunca é pedido
  });

  it('segue o redirecionamento dentro dos portais, mas não sem fim', async () => {
    const moved = vi
      .fn()
      .mockResolvedValueOnce(redirectTo('/portal/arquivos/nt.pdf'))
      .mockResolvedValueOnce(pdfResponse());
    expect(await fetchPdf(NT, CORS, moved)).toBeInstanceOf(Response);
    expect(moved.mock.calls[1]![0]).toBe('https://www.nfe.fazenda.gov.br/portal/arquivos/nt.pdf');

    const loop = vi.fn(async () => redirectTo(NT));
    expect(await fetchPdf(NT, CORS, loop as unknown as typeof fetch)).toMatchObject({
      status: 502,
    });
    expect(loop).toHaveBeenCalledTimes(4);
  });

  it('portal que não responde: desiste no prazo, sem cortar um arquivo lento', async () => {
    const mute = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          const fail = () => reject(new Error('cancelado'));
          if (init.signal!.aborted) fail();
          else init.signal!.addEventListener('abort', fail);
        })
    );
    expect(await fetchPdf(NT, CORS, mute as unknown as typeof fetch, 20)).toEqual({
      status: 502,
      message: 'o portal não respondeu',
    });

    let signal: AbortSignal | null | undefined;
    const slow = vi.fn(async (_url: string, init: RequestInit) => {
      signal = init.signal;
      return pdfResponse();
    });
    expect(await fetchPdf(NT, CORS, slow as unknown as typeof fetch, 20)).toBeInstanceOf(Response);
    await new Promise((r) => setTimeout(r, 40));
    expect(signal!.aborted).toBe(false);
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
    expect(res.headers.get('Content-Disposition')).toBe(
      `inline; filename="NT_100_.pdf"; filename*=UTF-8''NT_100%25.pdf`
    );
  });

  it('nome com acento: manda a versão sem acento e a certa', async () => {
    const expected = `inline; filename="Nota Tecnica.pdf"; filename*=UTF-8''Nota%20T%C3%A9cnica.pdf`;
    const dispositions = [
      'attachment; filename="Nota Técnica.pdf"',
      "attachment; filename*=UTF-8''Nota%20T%C3%A9cnica.pdf",
    ];
    for (const disposition of dispositions) {
      const fetchImpl = vi.fn(async () =>
        pdfResponse('%PDF-1.7', { headers: { 'Content-Disposition': disposition } })
      );
      const res = (await fetchPdf(NT, CORS, fetchImpl as unknown as typeof fetch)) as Response;
      expect(res.headers.get('Content-Disposition')).toBe(expected);
    }
  });

  it('nome com aspas, barras e quebra de linha: ficam de fora dos dois nomes', async () => {
    const fetchImpl = vi.fn(async () =>
      pdfResponse('%PDF-1.7', {
        headers: {
          'Content-Disposition': "attachment; filename*=UTF-8''NT%20%22um%22%2F%5C%0D%0Adois's.pdf",
        },
      })
    );
    const res = (await fetchPdf(NT, CORS, fetchImpl as unknown as typeof fetch)) as Response;
    expect(res.headers.get('Content-Disposition')).toBe(
      `inline; filename="NT _um_dois_s.pdf"; filename*=UTF-8''NT%20_um_dois%27s.pdf`
    );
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
  it('tem limite por IP', async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const res = await worker.fetch(
      new Request(`https://w.example/pdf?url=${encodeURIComponent(NT)}`, {
        headers: { 'CF-Connecting-IP': '203.0.113.9' },
      }),
      { PDF_LIMITER: { limit } } as unknown as Env
    );
    expect(res.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: '203.0.113.9' });
  });

  it('responde erro em JSON para endereço fora dos portais', async () => {
    const res = await worker.fetch(
      new Request('https://w.example/pdf?url=https%3A%2F%2Fevil.example%2Fa.pdf'),
      {} as Env
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'o endereço não é um arquivo dos portais aceitos' });
  });

  it('só aceita GET', async () => {
    const res = await worker.fetch(
      new Request('https://w.example/pdf', { method: 'POST' }),
      {} as Env
    );
    expect(res.status).toBe(405);
  });
});
