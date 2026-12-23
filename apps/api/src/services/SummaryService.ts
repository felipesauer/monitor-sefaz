import {
  summarizeServices,
  type EnvironmentValue,
  type ServiceStatusDTO,
  type SummaryDTO,
} from '@monitor-sefaz/contracts';

/** Calcula o resumo agregado de disponibilidade a partir do snapshot. */
export class SummaryService {
  public build(
    env: EnvironmentValue,
    services: ServiceStatusDTO[],
    generatedAt: string
  ): SummaryDTO {
    return { environment: env, generatedAt, ...summarizeServices(services) };
  }
}
