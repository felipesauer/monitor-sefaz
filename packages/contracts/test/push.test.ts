import { describe, expect, it } from 'vitest';
import { isAllowedPushEndpoint, pushSubscribeRequestSchema } from '../src/push.js';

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
      keys: { p256dh: 'k', auth: 'a' },
    };
    expect(pushSubscribeRequestSchema.safeParse({ subscription, ufs: ['MT'] }).success).toBe(true);
    expect(pushSubscribeRequestSchema.safeParse({ subscription, ufs: [] }).success).toBe(false);
    expect(pushSubscribeRequestSchema.safeParse({ subscription, ufs: ['ZZ'] }).success).toBe(false);
  });
});
