import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCertificate } from '../src/certificate.js';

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
