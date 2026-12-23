import { describe, it, expect } from 'vitest';
import { DocumentType, type ServiceStatusDTO } from '@monitor-sefaz/contracts';
import type { LastStateEntry, LastStateFile } from '../src/lastState.js';
import { previousFromLastState, buildTransitionEvents } from '../src/notifyEvents.js';

const AT = '2026-07-10T00:00:00.000Z';

const last = (states: Record<string, LastStateEntry['state']>): LastStateFile => ({
  v: 1,
  services: Object.fromEntries(
    Object.entries(states).map(([id, state]) => [id, { state, at: '2026-07-09T23:55:00.000Z' }])
  ),
});

function svc(id: string, state: ServiceStatusDTO['state']): ServiceStatusDTO {
  const [document, uf] = id.split(':');
  return {
    id,
    document: DocumentType[document as keyof typeof DocumentType],
    uf: uf!,
    authorizer: uf!,
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 0,
    source: 'svrs',
    error: null,
    checkedAt: AT,
  };
}

describe('previousFromLastState', () => {
  it('devolve o último estado conhecido de cada serviço', () => {
    expect(previousFromLastState(last({ 'NFe:SP': 'DOWN' }))).toEqual([
      { id: 'NFe:SP', uf: 'SP', document: DocumentType.NFe, state: 'DOWN', cStat: null },
    ]);
  });

  it('ignora ids malformados', () => {
    expect(
      previousFromLastState(last({ 'lixo-sem-dois-pontos': 'DOWN', 'XXe:SP': 'DOWN' }))
    ).toEqual([]);
  });
});

describe('buildTransitionEvents', () => {
  it('avisa só quem mudou de estado', () => {
    const before = last({ 'NFe:SP': 'OPERATIONAL', 'NFe:RJ': 'OPERATIONAL' });
    const services = [svc('NFe:SP', 'DOWN'), svc('NFe:RJ', 'OPERATIONAL')];
    const events = buildTransitionEvents(before, services, AT);
    expect(events.map((e) => [e.type, e.serviceId])).toEqual([['SERVICE_DOWN', 'NFe:SP']]);
  });

  it('primeira coleta (sem estado anterior) não gera transições', () => {
    expect(buildTransitionEvents(last({}), [svc('NFe:SP', 'DOWN')], AT)).toEqual([]);
  });
});
