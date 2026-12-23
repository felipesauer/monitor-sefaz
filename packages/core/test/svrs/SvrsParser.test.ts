import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SvrsParser } from '../../src/svrs/SvrsParser.js';
import { ServiceState } from '../../src/domain/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string =>
  readFileSync(resolve(here, '../fixtures/svrs', name), 'latin1');

describe('SvrsParser', () => {
  it('extrai SEFAZ-RS e SVRS da página de NF-e (duas seções)', () => {
    const rows = new SvrsParser().parse(fixture('nfe-disponibilidade.html'));
    const authorizers = rows.map((r) => r.authorizer).sort();
    expect(authorizers).toEqual(['SEFAZ-RS', 'SVRS']);

    for (const row of rows) {
      expect(row.webServices.length).toBeGreaterThan(0);
      // O snapshot foi capturado com os serviços normais (cStat 1xx/2xx/5xx).
      expect(row.state).toBe(ServiceState.Operational);
      expect(row.cStat).not.toBeNull();
      expect(row.lastCheckTime).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    }
  });

  it('extrai o autorizador único da página de CT-e (sem <h4>)', () => {
    const rows = new SvrsParser().parse(fixture('cte-disponibilidade.html'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.authorizer).toBe('SVRS');
    expect(rows[0]!.webServices.length).toBeGreaterThan(0);
    expect(rows[0]!.cStat).not.toBeNull();
  });

  it('extrai o autorizador único da página de MDF-e', () => {
    const rows = new SvrsParser().parse(fixture('mdfe-disponibilidade.html'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.authorizer).toBe('SVRS');
    expect(rows[0]!.webServices.length).toBeGreaterThan(0);
  });

  it('extrai o autorizador único da página de NF3e, com os 4 WS', () => {
    const rows = new SvrsParser().parse(fixture('nf3e-disponibilidade.html'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.authorizer).toBe('SVRS');
    expect(rows[0]!.webServices.map((w) => w.operation)).toEqual([
      'WS Autorizacao Sincrona',
      'WS Consulta Situacao',
      'WS Eventos',
      'WS Status',
    ]);
  });

  it('extrai o autorizador único da página de NFCom, com os 4 WS', () => {
    const rows = new SvrsParser().parse(fixture('nfcom-disponibilidade.html'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.authorizer).toBe('SVRS');
    expect(rows[0]!.webServices.map((w) => w.operation)).toEqual([
      'WS Autorizacao Sincrona',
      'WS Consulta Situacao',
      'WS Eventos',
      'WS Status',
    ]);
  });

  it('lê as duas seções da página de NFC-e, cujo WS Status traz o sufixo HMLE', () => {
    const rows = new SvrsParser().parse(fixture('nfce-disponibilidade.html'));
    expect(rows.map((r) => r.authorizer)).toEqual(['SEFAZ-RS', 'SVRS']);
    // "WS Status (URL) - HMLE" ainda é o WS Status: o cStat representativo vem dele.
    expect(rows[1]!.webServices.map((w) => w.operation)).toContain('WS Status (URL) - HMLE');
    expect(rows[1]!.cStat).toBe(410);
    // A NFC-e não tem o "WS Consulta Recibo" que a página da NF-e lista.
    expect(rows[0]!.webServices.some((w) => /Recibo/.test(w.operation))).toBe(false);
  });

  it('extrai o autorizador único da página de BP-e, com o cStat do WS Status', () => {
    const rows = new SvrsParser().parse(fixture('bpe-disponibilidade.html'));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.authorizer).toBe('SVRS');
    expect(rows[0]!.webServices.map((w) => w.operation)).toContain('WS Status');
    expect(rows[0]!.state).toBe(ServiceState.Operational);
    expect(rows[0]!.cStat).toBe(239);
  });

  it('um WS do BP-e fora derruba o estado do autorizador inteiro (pior caso vence)', () => {
    // A página do BP-e lista "BPe TA" e "BPe TM" (modalidades) ao lado do WS
    // Status. É a mesma regra dos demais documentos: se qualquer WS cai, o
    // autorizador não está 100%, então as 22 UFs do SVRS ficam Down juntas.
    const rows = fixture('bpe-disponibilidade.html').split('<tr>');
    const tm = rows.findIndex((row) => row.includes('BPe TM'));
    expect(tm).toBeGreaterThan(-1);
    rows[tm] = rows[tm]!.replace('#3c763d', '#a94442');

    const parsed = new SvrsParser().parse(rows.join('<tr>'));
    expect(parsed[0]!.state).toBe(ServiceState.Down);
    // O cStat representativo continua sendo o do WS Status.
    expect(parsed[0]!.cStat).toBe(239);
  });

  it('um serviço caído conta mesmo com outro nome na linha', () => {
    const rows = fixture('nfe-disponibilidade.html').split('<tr>');
    const i = rows.findIndex((row) => row.includes('<b>WS '));
    rows[i] = rows[i]!.replace('<b>WS ', '<b>Serviço ').replace('#3c763d', '#a94442');

    const [first] = new SvrsParser().parse(rows.join('<tr>'));
    expect(first!.webServices.some((w) => w.operation.startsWith('Serviço '))).toBe(true);
    expect(first!.state).toBe(ServiceState.Down);
  });

  it('ícone verde com cStat de serviço paralisado não vale como leitura', () => {
    const html = fixture('nfe-disponibilidade.html').replace(/CStat:\s*\d+/i, 'CStat: 109');
    const [first] = new SvrsParser().parse(html);
    expect(first!.state).toBe(ServiceState.Error);
  });

  it('com a cor do ícone desconhecida, lê o texto ao lado dele', () => {
    const html = fixture('nfe-disponibilidade.html').replaceAll('#3c763d', '#198754');

    const [rs, svrs] = new SvrsParser().parse(html);

    expect(rs!.state).toBe(ServiceState.Operational);
    // No SVRS desta captura, uma linha diz "Erro ao executar a Monitoria" com o
    // ícone verde: sem a cor, o texto não diz se o serviço está no ar.
    const unreadable = svrs!.webServices.filter((w) => w.state === ServiceState.Error);
    expect(unreadable.map((w) => w.operation)).toEqual(['WS Consulta Cadastro(URL)']);
    expect(svrs!.state).toBe(ServiceState.Error);
  });

  it('sem cor nem texto conhecidos, o webservice e o autorizador ficam sem leitura', () => {
    // Uma linha só: as outras seguem no ar, mas não dá para dizer que está tudo
    // bem, nem que está instável.
    const html = fixture('bpe-disponibilidade.html')
      .replace('#3c763d', '#198754')
      .replace('WS com status normal', 'Situação A');

    const [row] = new SvrsParser().parse(html);

    expect(row!.webServices[0]!.state).toBe(ServiceState.Error);
    expect(row!.webServices[1]!.state).toBe(ServiceState.Operational);
    expect(row!.state).toBe(ServiceState.Error);
  });

  it('uma linha ilegível não esconde a queda de outra', () => {
    const html = fixture('bpe-disponibilidade.html')
      .replace('#3c763d', '#198754')
      .replace('WS com status normal', 'Situação A')
      .replace('#3c763d', '#a94442');

    expect(new SvrsParser().parse(html)[0]!.state).toBe(ServiceState.Down);
  });

  it('devolve [] para HTML sem tabela de webservices', () => {
    expect(new SvrsParser().parse('<html><body>nada</body></html>')).toEqual([]);
  });
});
