import type { EnvironmentValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';

/**
 * Fonte de status: produz o snapshot de serviços de um ambiente.
 *
 * Abstrai DE ONDE vêm os dados: consulta SOAP direta (rica, exige rede/cert) ou
 * scraping da página oficial de disponibilidade (pública, sem certificado). O
 * scheduler depende desta interface (DIP), não da implementação concreta.
 */
export interface StatusSource {
  readonly name: string;
  /**
   * Quantos serviços a fonte costuma cobrir no ambiente, a base do piso de cobertura;
   * 0 quando ela não atende o ambiente.
   */
  expectedServices(env: EnvironmentValue): number;
  collect(env: EnvironmentValue): Promise<ServiceStatusDTO[]>;
}
