import { ROLE_LABELS, type RoleKey } from '@smart-school/contracts';
import type { MailMessage } from '../mail/mail.service.js';

export interface InvitationMailInput {
  to: string;
  personName: string;
  schoolName: string;
  role: RoleKey;
  studentName: string | null;
  hasAccount: boolean;
  url: string;
  expiresAt: Date;
  timezone: string;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Tanggal dan jam berlaku dalam zona waktu sekolah, mis. "9 Desember 2026 pukul 14.30". */
export function formatExpiry(date: Date, timezone: string): string {
  const day = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: timezone }).format(date);
  const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(date);
  return `${day} pukul ${time}`;
}

/** Email undangan akun. Teks polos selalu disertakan agar tetap terbaca di aplikasi email sederhana. */
export function invitationMail(input: InvitationMailInput): MailMessage {
  const guardian = input.role === 'GUARDIAN' && input.studentName;
  const roleText = guardian ? `orang tua/wali ${input.studentName}` : ROLE_LABELS[input.role].toLowerCase();
  const subject = guardian
    ? `Undangan akun orang tua/wali ${input.studentName} di Elvara`
    : `Undangan akun Elvara dari ${input.schoolName}`;
  const action = input.hasAccount
    ? 'Masuk dengan akun Elvara Anda, lalu buka tautan berikut untuk menerima undangan:'
    : 'Buka tautan berikut untuk membuat kata sandi dan mengaktifkan akun:';
  const expiry = formatExpiry(input.expiresAt, input.timezone);

  const text = [
    `Yth. ${input.personName},`,
    '',
    `${input.schoolName} mengundang Anda memakai Elvara sebagai ${roleText}.`,
    '',
    action,
    input.url,
    '',
    `Tautan berlaku sampai ${expiry} dan hanya untuk Anda; jangan teruskan ke orang lain.`,
    'Bila Anda tidak merasa terkait dengan sekolah ini, abaikan email ini.',
    '',
    'Salam,',
    input.schoolName,
  ].join('\n');

  const e = {
    person: escape(input.personName),
    school: escape(input.schoolName),
    role: escape(roleText),
    url: escape(input.url),
    action: escape(action),
    expiry: escape(expiry),
  };
  const html = `<!doctype html>
<html lang="id"><body style="margin:0;padding:24px;background:#f6f4f5;font-family:Segoe UI,Arial,sans-serif;color:#252a2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e0e2;border-radius:12px">
<tr><td style="background:#7c1025;color:#ffffff;padding:18px 24px;border-radius:12px 12px 0 0;font-size:18px;font-weight:700">Elvara · ${e.school}</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.6">
<p style="margin:0 0 12px">Yth. ${e.person},</p>
<p style="margin:0 0 12px">${e.school} mengundang Anda memakai Elvara sebagai <b>${e.role}</b>.</p>
<p style="margin:0 0 16px">${e.action}</p>
<p style="margin:0 0 20px"><a href="${e.url}" style="display:inline-block;background:#7c1025;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:8px">Buka undangan</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#5f6972">Bila tombol tidak berfungsi, salin alamat ini ke browser:<br><span style="word-break:break-all">${e.url}</span></p>
<p style="margin:0 0 12px;font-size:13px;color:#5f6972">Tautan berlaku sampai ${e.expiry} dan hanya untuk Anda; jangan teruskan ke orang lain. Bila Anda tidak merasa terkait dengan sekolah ini, abaikan email ini.</p>
<p style="margin:16px 0 0">Salam,<br>${e.school}</p>
</td></tr></table></body></html>`;

  return { to: input.to, subject, text, html };
}
