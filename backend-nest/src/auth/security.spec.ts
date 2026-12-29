import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { requireJwtSecret } from './jwt-secret';
import { RateLimitGuard } from '../common/rate-limit.guard';
import { MailService } from '../mail/mail.service';

describe('Security hardening', () => {
  const originalJwtSecret = process.env.JWT_SECRET;

  afterEach(() => {
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  });

  it('throws at startup when JWT_SECRET is missing or empty', () => {
    delete process.env.JWT_SECRET;
    expect(() => requireJwtSecret()).toThrow(/JWT_SECRET/);

    process.env.JWT_SECRET = '   ';
    expect(() => requireJwtSecret()).toThrow(/JWT_SECRET/);

    process.env.JWT_SECRET = 'super-strong-secret';
    expect(requireJwtSecret()).toBe('super-strong-secret');
  });

  it('enforces rate limits with 429 Too Many Requests and Retry-After', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue({ limit: 2, windowMs: 60_000 }),
    } as unknown as Reflector;
    const guard = new RateLimitGuard(reflector);

    const setHeader = jest.fn();
    const ctx = {
      getHandler: () => function login() {},
      getClass: () => class AuthController {},
      switchToHttp: () => ({
        getRequest: () => ({ ip: '203.0.113.10', headers: {} }),
        getResponse: () => ({ setHeader }),
      }),
    } as unknown as ExecutionContext;

    expect(guard.canActivate(ctx)).toBe(true);
    expect(guard.canActivate(ctx)).toBe(true);

    try {
      guard.canActivate(ctx);
      fail('Expected 429 Too Many Requests');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
    }
  });

  it('escapes HTML in feedback email body', async () => {
    const mailService = new MailService();
    const sendEmailSpy = jest
      .spyOn(mailService, 'sendEmail')
      .mockResolvedValue(true);

    await mailService.sendFeedbackEmail(
      '<script>alert(1)</script>',
      'user@example.com',
      'Bug "XSS" & <img src=x>',
      'Line 1\n<b onmouseover="hack()">Line 2</b>',
    );

    expect(sendEmailSpy).toHaveBeenCalledTimes(1);
    const html = sendEmailSpy.mock.calls[0][2];
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b onmouseover');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Bug &quot;XSS&quot; &amp; &lt;img src=x&gt;');
    expect(html).toContain('Line 1<br>&lt;b onmouseover=&quot;hack()&quot;&gt;Line 2&lt;/b&gt;');
  });
});
