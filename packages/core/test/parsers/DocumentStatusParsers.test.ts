import { describe, it, expect } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  BPeStatusParser,
  NFComStatusParser,
  NF3eStatusParser,
  CTeStatusParser,
  DCeStatusParser,
  MDFeStatusParser,
} from '../../src/parsers/DocumentStatusParsers.js';
import { loadFixture } from '../helpers/fixtures.js';

describe('DocumentStatusParsers', () => {
  it('CTeStatusParser extrai cStat do nó retConsStatServCTe', () => {
    const result = new CTeStatusParser().parse(loadFixture('cte-107.xml'));
    expect(result.cStat).toBe(107);
    expect(result.xMotivo).toBe('Servico em Operacao');
  });

  it('DCeStatusParser extrai cStat do nó retConsStatServDCe', () => {
    const result = new DCeStatusParser().parse(loadFixture('dce-107.xml'));
    expect(result.cStat).toBe(107);
    expect(result.xMotivo).toBe('Servico em Operacao');
  });

  it('MDFeStatusParser extrai cStat do nó retConsStatServMDFe', () => {
    const result = new MDFeStatusParser().parse(loadFixture('mdfe-109.xml'));
    expect(result.cStat).toBe(109);
  });

  it('BPeStatusParser extrai cStat do nó retConsStatServBPe', () => {
    const result = new BPeStatusParser().parse(loadFixture('bpe-107.xml'));
    expect(result.cStat).toBe(107);
    expect(result.xMotivo).toBe('Servico em Operacao');
  });

  it('NFComStatusParser extrai cStat do nó retConsStatServNFCom', () => {
    const result = new NFComStatusParser().parse(loadFixture('nfcom-107.xml'));
    expect(result.cStat).toBe(107);
    expect(result.xMotivo).toBe('Servico em Operacao');
    expect(new NFComStatusParser().document).toBe(DocumentType.NFCom);
  });

  it('NF3eStatusParser extrai cStat do nó retConsStatServNF3e', () => {
    const result = new NF3eStatusParser().parse(loadFixture('nf3e-107.xml'));
    expect(result.cStat).toBe(107);
    expect(new NF3eStatusParser().document).toBe(DocumentType.NF3e);
  });

  it('cada parser expõe o tipo de documento correto', () => {
    expect(new CTeStatusParser().document).toBe(DocumentType.CTe);
    expect(new MDFeStatusParser().document).toBe(DocumentType.MDFe);
    expect(new DCeStatusParser().document).toBe(DocumentType.DCe);
    expect(new BPeStatusParser().document).toBe(DocumentType.BPe);
  });
});
