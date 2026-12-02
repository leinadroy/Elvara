import { describe, expect, it } from 'vitest';
import { formatExpiry, invitationMail } from './invitation-mail.js';

const base = {
  to: 'wali@contoh.test',
  personName: 'Ibu <Sari>',
  schoolName: 'SMP Contoh',
  role: 'GUARDIAN' as const,
  studentName: 'Andi Pratama',
  hasAccount: false,
  url: 'https://elvara.contoh.sch.id/invite/abc?x=1&y=2',
  expiresAt: new Date('2026-12-09T07:30:00Z'),
  timezone: 'Asia/Jakarta',
};

describe('email undangan', () => {
  it('menulis batas berlaku dalam zona waktu sekolah', () => {
    expect(formatExpiry(base.expiresAt, 'Asia/Jakarta')).toBe('9 Desember 2026 pukul 14.30');
  });

  it('menyebut anak untuk undangan wali dan memuat tautan di teks serta HTML', () => {
    const mail = invitationMail(base);
    expect(mail.subject).toBe('Undangan akun orang tua/wali Andi Pratama di Elvara');
    expect(mail.text).toContain('sebagai orang tua/wali Andi Pratama');
    expect(mail.text).toContain(base.url);
    expect(mail.text).toContain('membuat kata sandi');
    expect(mail.html).toContain('href="https://elvara.contoh.sch.id/invite/abc?x=1&amp;y=2"');
  });

  it('meloloskan karakter HTML dari data orang', () => {
    const mail = invitationMail(base);
    expect(mail.html).toContain('Ibu &lt;Sari&gt;');
    expect(mail.html).not.toContain('Ibu <Sari>');
  });

  it('memakai teks akun yang sudah ada dan label peran untuk undangan pegawai', () => {
    const mail = invitationMail({ ...base, role: 'TEACHER', studentName: null, hasAccount: true });
    expect(mail.subject).toBe('Undangan akun Elvara dari SMP Contoh');
    expect(mail.text).toContain('sebagai guru');
    expect(mail.text).toContain('Masuk dengan akun Elvara Anda');
  });
});
