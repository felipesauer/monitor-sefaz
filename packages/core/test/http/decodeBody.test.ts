import { describe, it, expect } from 'vitest';
import { decodePortalBody } from '../../src/http/decodeBody.js';

const bytes = (text: string, encoding: BufferEncoding): ArrayBuffer => {
  const buf = Buffer.from(text, encoding);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
};

describe('decodePortalBody', () => {
  it('decodifica UTF-8 quando o header diz utf-8', () => {
    const body = bytes('Nota Técnica', 'utf8');
    expect(decodePortalBody(body, 'text/html; charset=utf-8')).toBe('Nota Técnica');
    expect(decodePortalBody(body, 'text/html; Charset="UTF-8"')).toBe('Nota Técnica');
  });

  it('decodifica latin-1 quando o header diz iso-8859-1', () => {
    const body = bytes('Nota Técnica', 'latin1');
    expect(decodePortalBody(body, 'text/html; charset=ISO-8859-1')).toBe('Nota Técnica');
  });

  it('cai em latin-1 sem header ou sem charset', () => {
    const body = bytes('Serviço', 'latin1');
    expect(decodePortalBody(body)).toBe('Serviço');
    expect(decodePortalBody(body, 'text/html')).toBe('Serviço');
  });
});
