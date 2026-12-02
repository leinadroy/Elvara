import { validateEnv } from './env.js';

describe('validateEnv', () => {
  const DATABASE_URL = 'postgresql://u:p@localhost:5432/db';

  it('applies defaults and coerces PORT', () => {
    expect(validateEnv({ DATABASE_URL, PORT: '4100' })).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4100,
      WEB_ORIGIN: 'http://localhost:3000',
    });
  });

  it('derives APP_URL for email links from WEB_ORIGIN unless set', () => {
    expect(validateEnv({ DATABASE_URL, WEB_ORIGIN: 'https://a.sch.id/, https://b.sch.id' }).APP_URL).toBe('https://a.sch.id');
    expect(validateEnv({ DATABASE_URL, APP_URL: 'https://elvara.sch.id/' }).APP_URL).toBe('https://elvara.sch.id');
    expect(validateEnv({ DATABASE_URL }).SMTP_SECURE).toBe(false);
  });

  it('fails fast when DATABASE_URL is missing', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });
});
