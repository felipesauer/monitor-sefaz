import { CheckCircle2, AlertTriangle, XCircle, CircleDashed } from 'lucide-react';
import type { ServiceStatusDTO, SummaryDTO } from '@monitor-sefaz/contracts';
import { isUp } from '@monitor-sefaz/contracts/lite';
import { DOC_LABEL, formatLatency, formatPercent } from '../lib/labels.js';
import { stateTextColor } from './serviceState.js';

interface GlobalBannerProps {
  /** Ausente enquanto o resumo carrega: o banner ocupa o lugar com o mesmo tamanho. */
  summary?: SummaryDTO;
  /** Snapshot atual — usado para listar quais serviços estão com problema. */
  services?: ServiceStatusDTO[];
}

/** Banner com a "saúde geral" do sistema, no topo da status page. */
export function GlobalBanner({ summary, services = [] }: GlobalBannerProps) {
  if (!summary) return <LoadingBanner />;
  const allOk = summary.failing === 0;
  const majority = summary.availability >= 80;

  const { color, title, Icon } = allOk
    ? { color: 'var(--ok)', title: 'Todos os serviços operacionais', Icon: CheckCircle2 }
    : majority
      ? {
          color: 'var(--slow)',
          title: 'Operação parcial — alguns serviços com problema',
          Icon: AlertTriangle,
        }
      : { color: 'var(--down)', title: 'Instabilidade generalizada', Icon: XCircle };

  // Lista resumida dos afetados agora (didático, como o monitorsefaz). Usa o
  // mesmo isUp do summary.failing: contingência está "no ar", não é afetado —
  // senão o banner diria "Todos operacionais" e listaria a UF como com problema.
  const affected = services
    .filter((s) => !isUp(s.state))
    .map((s) => `${DOC_LABEL[s.document] ?? s.document}/${s.uf}`);
  const affectedLabel =
    affected.length > 0
      ? affected.slice(0, 8).join(', ') + (affected.length > 8 ? ` +${affected.length - 8}` : '')
      : null;

  return (
    <div
      className="flex items-start gap-3 rounded-xl border p-4"
      role="status"
      style={{
        background: `color-mix(in srgb, ${color} 8%, var(--surface))`,
        borderColor: `color-mix(in srgb, ${color} 40%, var(--border))`,
      }}
    >
      <Icon className="mt-0.5 h-6 w-6 shrink-0" style={{ color }} />
      <div className="min-w-0">
        <strong className="block text-sm font-semibold">{title}</strong>
        <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
          {summary.operational} de {summary.total} serviços no ar ·{' '}
          {formatPercent(summary.availability)} de disponibilidade
          {summary.avgLatencyMs != null && summary.avgLatencyMs > 0 && (
            <>
              {' '}
              · tempo médio de acesso {formatLatency(summary.avgLatencyMs).value}{' '}
              {formatLatency(summary.avgLatencyMs).unit}
            </>
          )}
        </span>
        {affectedLabel && (
          <p className="mt-1 text-xs" style={{ color: 'var(--text-dim)' }}>
            Com problema agora:{' '}
            <span style={{ color: stateTextColor(color) }}>{affectedLabel}</span>. O histórico é
            amostrado periodicamente — instabilidades curtas podem não constar nos gráficos.
          </p>
        )}
      </div>
    </div>
  );
}

/** O banner antes do resumo chegar, com a mesma altura do de "tudo no ar". */
export function LoadingBanner({ title = 'Carregando…' }: { title?: string }) {
  return (
    <div
      className="flex items-start gap-3 rounded-xl border p-4"
      aria-busy="true"
      style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      <CircleDashed className="mt-0.5 h-6 w-6 shrink-0" style={{ color: 'var(--text-dim)' }} />
      <div className="min-w-0">
        <strong className="block text-sm font-semibold">{title}</strong>
        <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
          Lendo o status ao vivo das fontes públicas da SEFAZ
        </span>
      </div>
    </div>
  );
}
