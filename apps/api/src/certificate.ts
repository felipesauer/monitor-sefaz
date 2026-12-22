import { readFileSync } from 'node:fs';
import { createSecureContext } from 'node:tls';
import type { ClientCertificate } from '@monitor-sefaz/core';
import type { AppConfig } from './config.js';

type CertificateConfig = Pick<AppConfig, 'certPath' | 'certPassphrase' | 'statusSource'>;

/** Carrega e valida o certificado A1 sem expor informações sensíveis. */
export function loadCertificate(
  config: CertificateConfig,
  warn: (message: string) => void = console.warn
): ClientCertificate | undefined {
  let certificate: ClientCertificate | undefined;

  if (config.certPath) {
    let pfx: Buffer | undefined;

    // Trata arquivos inexistentes ou ilegíveis.
    try {
      pfx = readFileSync(config.certPath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;

      const reason =
        code === 'ENOENT'
          ? 'arquivo não encontrado'
          : code === 'EACCES' || code === 'EPERM'
            ? 'permissão de leitura negada'
            : 'não foi possível ler o arquivo';

      warn(`Certificado A1 em "${config.certPath}": ${reason}.`);
    }

    // Valida o conteúdo e a senha antes de utilizar o certificado.
    if (pfx) {
      try {
        createSecureContext({
          pfx,
          passphrase: config.certPassphrase,
        });

        certificate = {
          pfx,
          passphrase: config.certPassphrase,
        };
      } catch {
        warn(`Certificado A1 em "${config.certPath}": arquivo inválido ou senha incorreta.`);
      }
    }
  }

  // Apenas a fonte SOAP exige um certificado válido.
  if (config.statusSource === 'soap' && !certificate) {
    throw new Error(
      'STATUS_SOURCE=soap exige um certificado A1 válido. Configure SEFAZ_CERT_PATH e SEFAZ_CERT_PASSPHRASE.'
    );
  }

  return certificate;
}
