import { describe, it, expect } from 'vitest';
import { Environment } from '@monitor-sefaz/catalog';
import { CTeStatusEnvelopeBuilder } from '../../src/envelopes/CTeStatusEnvelopeBuilder.js';
import { MDFeStatusEnvelopeBuilder } from '../../src/envelopes/MDFeStatusEnvelopeBuilder.js';
import { DCeStatusEnvelopeBuilder } from '../../src/envelopes/DCeStatusEnvelopeBuilder.js';
import { BPeStatusEnvelopeBuilder } from '../../src/envelopes/BPeStatusEnvelopeBuilder.js';
import { NFComStatusEnvelopeBuilder } from '../../src/envelopes/NFComStatusEnvelopeBuilder.js';
import { NF3eStatusEnvelopeBuilder } from '../../src/envelopes/NF3eStatusEnvelopeBuilder.js';

describe('Document envelopes', () => {
  it('CT-e usa namespace cte, versão 4.00, consStatServCTe com cUF e nenhum cabeçalho', () => {
    const xml = new CTeStatusEnvelopeBuilder().build({
      cUF: 43,
      environment: Environment.Production,
    });
    expect(xml).toContain('http://www.portalfiscal.inf.br/cte/wsdl/CTeStatusServicoV4');
    // A ordem e o nome dos campos são os do schema consStatServCTe_v4.00.xsd.
    expect(xml.replace(/>\s+</g, '><')).toContain(
      '<consStatServCTe versao="4.00" xmlns="http://www.portalfiscal.inf.br/cte">' +
        '<tpAmb>1</tpAmb><cUF>43</cUF><xServ>STATUS</xServ></consStatServCTe>'
    );
    expect(xml).not.toContain('Header');
  });

  it('MDF-e usa namespace mdfe, versão 3.00 e consStatServMDFe', () => {
    const xml = new MDFeStatusEnvelopeBuilder().build({
      cUF: 90,
      environment: Environment.Homologation,
    });
    expect(xml).toContain('http://www.portalfiscal.inf.br/mdfe');
    expect(xml).toContain('consStatServMDFe versao="3.00"');
    expect(xml).toContain('<tpAmb>2</tpAmb>');
  });

  it('DC-e usa namespace dce, versão 1.00 e consStatServDCe', () => {
    const xml = new DCeStatusEnvelopeBuilder().build({
      cUF: 90,
      environment: Environment.Production,
    });
    expect(xml.replace(/>\s+</g, '><')).toContain(
      '<consStatServDCe versao="1.00" xmlns="http://www.portalfiscal.inf.br/dce">' +
        '<tpAmb>1</tpAmb><cUF>90</cUF><xServ>STATUS</xServ></consStatServDCe>'
    );
  });

  it('BP-e usa namespace bpe, versão 1.00 e consStatServBPe', () => {
    const xml = new BPeStatusEnvelopeBuilder().build({
      cUF: 31,
      environment: Environment.Production,
    });
    expect(xml).toContain('http://www.portalfiscal.inf.br/bpe/wsdl/BPeStatusServico');
    expect(xml).toContain(
      'consStatServBPe versao="1.00" xmlns="http://www.portalfiscal.inf.br/bpe"'
    );
    expect(xml).toContain('<cUF>31</cUF>');
    expect(xml).toContain('<tpAmb>1</tpAmb>');
    expect(xml).toContain('<xServ>STATUS</xServ>');
  });

  it('NFCom usa namespace nfcom, versão 1.00, consStatServNFCom e nenhum cabeçalho', () => {
    const xml = new NFComStatusEnvelopeBuilder().build({
      cUF: 31,
      environment: Environment.Homologation,
    });
    expect(xml).toContain(
      '<nfcomDadosMsg xmlns="http://www.portalfiscal.inf.br/nfcom/wsdl/NFComStatusServico">'
    );
    expect(xml).toContain(
      'consStatServNFCom versao="1.00" xmlns="http://www.portalfiscal.inf.br/nfcom"'
    );
    expect(xml).toContain('<tpAmb>2</tpAmb>');
    expect(xml).toContain('<xServ>STATUS</xServ>');
    // O schema oficial (TConsStatServ) não tem cUF, e o WSDL não tem cabeçalho.
    expect(xml).not.toContain('<cUF>');
    expect(xml).not.toContain('Header');
  });

  it('NF3e usa namespace nf3e, versão 1.00, consStatServNF3e e nenhum cabeçalho', () => {
    const xml = new NF3eStatusEnvelopeBuilder().build({
      cUF: 41,
      environment: Environment.Production,
    });
    expect(xml).toContain(
      '<nf3eDadosMsg xmlns="http://www.portalfiscal.inf.br/nf3e/wsdl/NF3eStatusServico">'
    );
    expect(xml).toContain(
      'consStatServNF3e versao="1.00" xmlns="http://www.portalfiscal.inf.br/nf3e"'
    );
    expect(xml).toContain('<tpAmb>1</tpAmb>');
    expect(xml).toContain('<xServ>STATUS</xServ>');
    expect(xml).not.toContain('<cUF>');
    expect(xml).not.toContain('Header');
  });
});
