import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSecureContext, type SecureContext } from 'node:tls';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCertificate } from '../src/certificate.js';

// O OpenSSL de verdade, com a possibilidade de simular uma resposta dele: o
// repositório não guarda arquivo de certificado, nem de teste.
vi.mock('node:tls', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:tls')>();
  return { ...actual, createSecureContext: vi.fn(actual.createSecureContext) };
});

describe('loadCertificate', () => {
  let directory: string;

  // Cria um diretório temporário para cada teste.
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'monitor-sefaz-cert-'));
  });

  // Remove os arquivos temporários após cada teste.
  afterEach(() => {
    rmSync(directory, {
      recursive: true,
      force: true,
    });
  });

  // Verifica se a fonte padrão funciona sem certificado.
  it('permite iniciar sem certificado na fonte padrão', () => {
    const warn = vi.fn();

    const result = loadCertificate(
      {
        certPath: '',
        certPassphrase: '',
        statusSource: 'hybrid',
      },
      warn
    );

    expect(result).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  // Verifica o tratamento de arquivos inexistentes.
  it('registra um aviso quando o arquivo não existe', () => {
    const warn = vi.fn();
    const certPath = join(directory, 'missing.pfx');

    const result = loadCertificate(
      {
        certPath,
        certPassphrase: 'senha-de-teste',
        statusSource: 'hybrid',
      },
      warn
    );

    expect(result).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(certPath));

    expect(warn.mock.calls.flat().join(' ')).not.toContain('senha-de-teste');
  });

  // Verifica se um certificado inválido não interrompe a fonte padrão.
  it('rejeita um arquivo inválido sem interromper a fonte padrão', () => {
    const warn = vi.fn();
    const certPath = join(directory, 'invalid.pfx');

    writeFileSync(certPath, 'invalid certificate');

    const result = loadCertificate(
      {
        certPath,
        certPassphrase: 'senha-de-teste',
        statusSource: 'hybrid',
      },
      warn
    );

    expect(result).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();

    expect(warn.mock.calls.flat().join(' ')).not.toContain('senha-de-teste');
  });

  // Verifica a obrigatoriedade do certificado para a fonte SOAP.
  it('exige um certificado quando a fonte é SOAP', () => {
    expect(() =>
      loadCertificate(
        {
          certPath: '',
          certPassphrase: '',
          statusSource: 'soap',
        },
        vi.fn()
      )
    ).toThrow('STATUS_SOURCE=soap exige um certificado A1 válido');
  });

  // Impede que a fonte SOAP utilize certificados inválidos.
  it('impede o uso de um certificado inválido na fonte SOAP', () => {
    const certPath = join(directory, 'invalid.pfx');

    writeFileSync(certPath, 'invalid certificate');

    expect(() =>
      loadCertificate(
        {
          certPath,
          certPassphrase: 'senha-de-teste',
          statusSource: 'soap',
        },
        vi.fn()
      )
    ).toThrow('STATUS_SOURCE=soap exige um certificado A1 válido');
  });
});

describe('loadCertificate (motivo da recusa)', () => {
  let directory: string;
  let certPath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'monitor-sefaz-cert-'));
    certPath = join(directory, 'empresa.pfx');
    writeFileSync(certPath, 'conteúdo qualquer');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
    vi.mocked(createSecureContext).mockReset();
  });

  const load = (warn: (message: string) => void) =>
    loadCertificate({ certPath, certPassphrase: 'senha-de-teste', statusSource: 'hybrid' }, warn);

  it('devolve o certificado quando o OpenSSL o aceita', () => {
    vi.mocked(createSecureContext).mockReturnValueOnce({} as SecureContext);
    const warn = vi.fn();

    const result = load(warn);

    expect(result?.passphrase).toBe('senha-de-teste');
    expect(result?.pfx.toString()).toBe('conteúdo qualquer');
    expect(warn).not.toHaveBeenCalled();
  });

  it('diz que a senha está errada', () => {
    vi.mocked(createSecureContext).mockImplementationOnce(() => {
      throw new Error('mac verify failure');
    });
    const warn = vi.fn();

    load(warn);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('senha incorreta'));
  });

  it('aponta o formato PKCS#12 antigo em vez de culpar a senha', () => {
    vi.mocked(createSecureContext).mockImplementationOnce(() => {
      throw Object.assign(new Error('Unsupported PKCS12 PFX data'), {
        code: 'ERR_CRYPTO_UNSUPPORTED_OPERATION',
      });
    });
    const warn = vi.fn();

    load(warn);

    const message = warn.mock.calls.flat().join(' ');
    expect(message).toContain('formato PKCS#12 antigo');
    expect(message).toContain('--openssl-legacy-provider');
    expect(message).not.toContain('senha incorreta');
    expect(message).not.toContain('senha-de-teste');
  });
});
