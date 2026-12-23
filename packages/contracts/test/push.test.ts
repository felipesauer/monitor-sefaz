import { describe, expect, it } from 'vitest';
import {
  isAllowedPushEndpoint,
  pushSubscribeRequestSchema,
  pushSubscriptionSchema,
} from '../src/push.js';

/** Chaves no formato que o navegador entrega. */
const keys = {
  p256dh: 'BIVLv_zGt-SU_f9ICqb3tJN2JTgmq0WhAGX9s5_vwwGZ8E_XH57sNK5UhDXgqV77lQ7Pi3X1DFk17zRg8Vtp9Rk',
  auth: 'ypeBEsobvcr6wjGzmiPcTQ',
};

describe('isAllowedPushEndpoint', () => {
  it('aceita os serviços de push dos navegadores', () => {
    for (const url of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
      'https://web.push.apple.com/QGx',
    ]) {
      expect(isAllowedPushEndpoint(url)).toBe(true);
    }
  });

  it('recusa outros hosts, http, porta e usuário', () => {
    for (const url of [
      'https://evil.example/fcm.googleapis.com/',
      'https://fcm.googleapis.com.evil.example/x',
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://user@fcm.googleapis.com/x',
      'https://notfcm.googleapis.com/x',
      'nada',
    ]) {
      expect(isAllowedPushEndpoint(url)).toBe(false);
    }
  });

  it('valida UFs', () => {
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys,
    };
    expect(pushSubscribeRequestSchema.safeParse({ subscription, ufs: ['MT'] }).success).toBe(true);
    expect(pushSubscribeRequestSchema.safeParse({ subscription, ufs: [] }).success).toBe(false);
    expect(pushSubscribeRequestSchema.safeParse({ subscription, ufs: ['ZZ'] }).success).toBe(false);
  });
});

describe('pushSubscriptionSchema', () => {
  const accepts = (partial: Partial<typeof keys>) =>
    pushSubscriptionSchema.safeParse({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      keys: { ...keys, ...partial },
    }).success;
  const base64url = (bytes: number[]) => Buffer.from(bytes).toString('base64url');

  it('aceita um ponto de 65 bytes começando em 0x04 e um auth de 16 bytes', () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ p256dh: base64url([4, ...Array<number>(64).fill(0)]) })).toBe(true);
    expect(accepts({ p256dh: base64url([4, ...Array<number>(64).fill(255)]) })).toBe(true);
    expect(accepts({ auth: base64url(Array<number>(16).fill(255)) })).toBe(true);
  });

  it('recusa chave de outro tamanho, de outro formato ou fora do base64url', () => {
    expect(accepts({ p256dh: 'k' })).toBe(false);
    expect(accepts({ p256dh: base64url([4, ...Array<number>(63).fill(0)]) })).toBe(false);
    expect(accepts({ p256dh: base64url([4, ...Array<number>(65).fill(0)]) })).toBe(false);
    for (const first of [0, 2, 3, 5, 0x44, 0xff]) {
      expect(accepts({ p256dh: base64url([first, ...Array<number>(64).fill(0)]) })).toBe(false);
    }
    expect(accepts({ p256dh: keys.p256dh.replace('_', '/') })).toBe(false);
    expect(accepts({ auth: base64url(Array<number>(15).fill(1)) })).toBe(false);
    expect(accepts({ auth: base64url(Array<number>(17).fill(1)) })).toBe(false);
  });
});
