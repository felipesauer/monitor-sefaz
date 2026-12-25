import { DocumentType } from '@monitor-sefaz/catalog';
import type { HistoryPointDTO, ServiceStateValue } from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MapDetail } from '../src/components/MapDetail.js';
import { BrazilMap } from '../src/components/BrazilMap.js';
import { DocTimelineCard, ProblemsCard } from '../src/components/HomeCharts.js';
import { IncidentDayChart, IncidentDayLegend } from '../src/components/IncidentDayChart.js';
import { HourStrip } from '../src/components/Kpi.js';
import { RecentIncidents } from '../src/components/RecentIncidents.js';
import { UfGrid } from '../src/components/UfGrid.js';
import { UfSections } from '../src/components/UfSections.js';
import { UptimeBar } from '../src/components/UptimeBar.js';
import { AuthorizerOperations } from '../src/components/AuthorizerOperations.js';
import { IncidentHoursCard } from '../src/components/IncidentHoursCard.js';
import { StatusBadge } from '../src/components/StatusBadge.js';
import { UfDocCards } from '../src/components/UfDocCards.js';
import { UpdateInfo } from '../src/components/UpdateInfo.js';
import { UptimeMap } from '../src/components/UptimeMap.js';
import { colorOnly, unmarked } from './colorOnly.js';

const end = Date.parse('2026-12-24T12:00:00Z');
const documents = [DocumentType.NFe, DocumentType.CTe];

const point = (minutesAgo: number, state: ServiceStateValue): HistoryPointDTO => ({
  timestamp: new Date(end - minutesAgo * 60_000).toISOString(),
  state,
  cStat: null,
  latencyMs: 200,
});

const service = (document: string, state: ServiceStateValue) =>
  ({
    id: `${document}:MT`,
    document,
    uf: 'MT',
    authorizer: 'MT',
    environment: 'production',
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 300,
    error: null,
    checkedAt: new Date(end).toISOString(),
  }) as never;

const services = [service('NFe', 'OPERATIONAL'), service('CTe', 'DOWN')];
const series = {
  'NFe:MT': [point(60, 'OPERATIONAL'), point(5, 'OPERATIONAL')],
  'CTe:MT': [point(60, 'OPERATIONAL'), point(30, 'DOWN')],
};

describe('Marcadores de cor', () => {
  it.each([
    [
      'mapa e legenda',
      <BrazilMap
        ufStates={[{ uf: 'MT', state: 'DOWN' }]}
        docFilter="ALL"
        onDocFilter={() => {}}
        services={services}
        documents={documents}
      />,
    ],
    ['cartão do mapa', <MapDetail uf="MT" services={services} documents={documents} />],
    ['Por documento', <DocTimelineCard series={series} documents={documents} end={end} />],
    ['Serviços com problema', <ProblemsCard series={series} end={end} />],
    [
      'ocorrências recentes',
      <RecentIncidents
        now={end}
        incidents={[
          {
            document: 'CTe',
            authorizer: 'MT',
            ufs: ['MT'],
            state: 'DOWN',
            start: end - 60_000,
            end: null,
          },
        ]}
      />,
    ],
    ['Todos os estados', <UfGrid services={services} documents={documents} ufs={['MT']} />],
    [
      'serviços por estado',
      <UfSections
        services={services}
        documents={documents}
        ufs={['MT']}
        series={series}
        onSelect={() => {}}
      />,
    ],
    [
      'lista compacta',
      <UfSections
        compact
        services={services}
        documents={documents}
        ufs={['MT']}
        series={series}
        onSelect={() => {}}
      />,
    ],
    [
      'Ocorrências por dia',
      <>
        <IncidentDayLegend />
        <IncidentDayChart
          days={[
            { key: '1', label: '23/12', down: 0, slow: 0 },
            { key: '2', label: '24/12', down: 1, slow: 2 },
          ]}
        />
      </>,
    ],
    ['últimas 24 horas', <HourStrip states={['OPERATIONAL', 'DOWN', null]} label="24 horas" />],
    ['barra de disponibilidade', <UptimeBar points={series['CTe:MT']} period="24h" end={end} />],
    ['escala do mapa de disponibilidade', <UptimeMap rows={[]} floor={96} />],
    [
      'horários das quedas',
      <IncidentHoursCard
        since={end - 86_400_000}
        incidents={[
          {
            document: 'CTe',
            authorizer: 'MT',
            ufs: ['MT'],
            state: 'DOWN',
            start: end - 60_000,
            end,
          },
        ]}
      />,
    ],
    [
      'documentos do estado',
      <UfDocCards
        documents={documents}
        services={services}
        series={series}
        daily={{
          v: 1,
          updatedAt: new Date(end).toISOString(),
          days: { '2026-12-24': { 'NFe:MT': [288, 288], 'CTe:MT': [200, 288] } },
        }}
        onSelect={() => {}}
      />,
    ],
    [
      'operações do autorizador',
      <AuthorizerOperations
        view={{
          primary: {
            document: DocumentType.NFe,
            authorizer: 'SVRS',
            environment: 'production',
            source: 'svrs',
            ufs: ['AC'],
            operations: [{ operation: 'WS Status', state: 'OPERATIONAL', cStat: 107 }],
          },
          contingency: [],
          homologation: null,
        }}
      />,
    ],
    ['selo de estado', <StatusBadge state="DOWN" />],
    ['hora da leitura', <UpdateInfo generatedAt={new Date().toISOString()} />],
  ])('%s: continuam no papel e no alto contraste', (_, element) => {
    const { container } = render(element);
    expect(colorOnly(container).length).toBeGreaterThan(0);
    expect(unmarked(container)).toEqual([]);
  });
});
