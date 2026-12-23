import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import type { Notifier } from '@monitor-sefaz/notifier';
import { DailyDigest } from '../../src/services/DailyDigest.js';
import { SummaryService } from '../../src/services/SummaryService.js';
import { RedisDigestState } from '../../src/store/DigestState.js';

const at = (time: string) => new Date(`2026-12-23T${time}:00.000Z`);

const services = (['OPERATIONAL', 'DOWN'] as const).map(
  (state, i) =>
    ({
      id: `NFe:${i}`,
      document: 'NFe',
      uf: 'SP',
      authorizer: 'SP',
      environment: 'production',
      state,
      latencyMs: 10,
    }) as unknown as ServiceStatusDTO
);

describe('DailyDigest', () => {
  let redis: Redis;
  const notify = vi.fn<Notifier['notify']>(async () => ({ sent: 1, failed: 0 }));

  const create = (hour: number | null = 8, enabled = true) =>
    new DailyDigest(
      hour,
      { enabled, notify } as unknown as Notifier,
      new RedisDigestState(redis),
      new SummaryService()
    );

  beforeEach(async () => {
    redis = new RedisMock() as unknown as Redis;
    await redis.flushall();
    notify.mockReset().mockResolvedValue({ sent: 1, failed: 0 });
  });

  it('manda um resumo por dia, a partir da hora configurada', async () => {
    const digest = create();
    expect(await digest.sendIfDue('production', services, at('07:55'))).toBe(false);
    expect(await digest.sendIfDue('production', services, at('08:05'))).toBe(true);
    expect(await digest.sendIfDue('production', services, at('08:10'))).toBe(false);

    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0]![0]).toMatchObject([
      {
        type: 'DAILY_DIGEST',
        payload: {
          total: 2,
          operational: 1,
          failing: 1,
          availability: 50,
          problems: [{ document: 'NFe', authorizer: 'SP', state: 'DOWN', ufs: ['SP'] }],
        },
      },
    ]);
  });

  it('não repete o resumo depois de um reinício no mesmo dia, e manda no dia seguinte', async () => {
    await create().sendIfDue('production', services, at('08:05'));
    const restarted = create();
    expect(await restarted.sendIfDue('production', services, at('09:00'))).toBe(false);
    const tomorrow = new Date('2026-12-24T08:00:00.000Z');
    expect(await restarted.sendIfDue('production', services, tomorrow)).toBe(true);
  });

  it('tenta de novo quando nenhum canal entrega', async () => {
    notify.mockResolvedValueOnce({ sent: 0, failed: 1 });
    const digest = create();
    expect(await digest.sendIfDue('production', services, at('08:05'))).toBe(false);
    expect(await digest.sendIfDue('production', services, at('08:10'))).toBe(true);
  });

  it('conta qual canal não entregou, e por quê', async () => {
    notify.mockResolvedValueOnce({
      sent: 0,
      failed: 1,
      failures: [{ channel: 'discord', reason: 'HTTP 404', status: 404, events: 1 }],
    });
    const onFailure = vi.fn();
    const digest = new DailyDigest(
      8,
      { enabled: true, notify } as unknown as Notifier,
      new RedisDigestState(redis),
      new SummaryService(),
      onFailure
    );
    await digest.sendIfDue('production', services, at('08:05'));
    expect(onFailure.mock.calls).toEqual([['discord: HTTP 404 (1 aviso)']]);
  });

  it('não repete o resumo quando o Redis lê mas recusa a escrita', async () => {
    vi.spyOn(redis, 'set').mockRejectedValue(new Error('OOM command not allowed'));
    const digest = create();
    await expect(digest.sendIfDue('production', services, at('08:05'))).rejects.toThrow('OOM');
    expect(await digest.sendIfDue('production', services, at('08:10'))).toBe(false);
    expect(notify).toHaveBeenCalledOnce();
  });

  it('não manda nada sem hora configurada ou sem canal', async () => {
    await create(null).sendIfDue('production', services, at('08:05'));
    await create(8, false).sendIfDue('production', services, at('08:05'));
    expect(notify).not.toHaveBeenCalled();
  });

  it('duas rodadas simultâneas mandam um resumo só', async () => {
    const digest = create();
    await Promise.all([
      digest.sendIfDue('production', services, at('08:05')),
      digest.sendIfDue('production', services, at('08:05')),
    ]);
    expect(notify).toHaveBeenCalledOnce();
  });
});
