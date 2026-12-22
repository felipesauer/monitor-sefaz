import { readFileSync } from 'node:fs';
import { createSecureContext } from 'node:tls';
import type { ClientCertificate } from '@monitor-sefaz/core';
import type { AppConfig } from './config.js';

type CertificateConfig = Pick<AppConfig, 'certPath' | 'certPassphrase' | 'statusSource'>;

/**
 * Por que o OpenSSL recusou o PFX. Só a causa: a mensagem do erro não vai para o
 * log, e a senha nunca entra no texto.
 */
function invalidReason(error: unknown): string {
  const { code, message } = error as NodeJS.ErrnoException;
  if (code === 'ERR_CRYPTO_UNSUPPORTED_OPERATION' || /unsupported pkcs12/i.test(message ?? '')) {
    return (
      'formato PKCS#12 antigo, que o Node não lê por padrão. Reexporte o certificado num ' +
      'formato atual ou rode com NODE_OPTIONS=--openssl-legacy-provider'
    );
  }
  if (/mac verify failure/i.test(message ?? '')) return 'senha incorreta';
  return 'o arquivo não é um certificado PFX válido';
}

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
      } catch (error) {
        warn(`Certificado A1 em "${config.certPath}": ${invalidReason(error)}.`);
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
