import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../config/env.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export type MailResult =
  | { status: 'SENT'; outboxFile?: string }
  | { status: 'FAILED'; error: string }
  | { status: 'DISABLED' };

/**
 * Pengiriman email.
 * - SMTP_HOST diisi: dikirim lewat SMTP.
 * - Tanpa SMTP di development/test: disimpan sebagai file .eml di STORAGE_DIR/outbox (bisa dibuka di aplikasi email).
 * - Tanpa SMTP di production: tidak dikirim (status DISABLED); pemanggil tetap menampilkan tautan untuk disalin.
 * Kegagalan pengiriman tidak melempar error: pemanggil memutuskan apa yang ditampilkan.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly mode: 'smtp' | 'outbox' | 'off';
  private readonly from: string;
  private readonly outboxDir: string;
  private readonly transporter: Transporter | null;

  constructor(config: ConfigService<Env, true>) {
    this.from = config.get('MAIL_FROM', { infer: true });
    const host = config.get('SMTP_HOST', { infer: true });
    const storage = config.get('STORAGE_DIR', { infer: true });
    this.outboxDir = join(isAbsolute(storage) ? storage : resolve(process.cwd(), storage), 'outbox');
    if (host) {
      this.mode = 'smtp';
      const user = config.get('SMTP_USER', { infer: true });
      this.transporter = nodemailer.createTransport({
        host,
        port: config.get('SMTP_PORT', { infer: true }),
        secure: config.get('SMTP_SECURE', { infer: true }),
        auth: user ? { user, pass: config.get('SMTP_PASS', { infer: true }) ?? '' } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
    } else if (config.get('NODE_ENV', { infer: true }) === 'production') {
      this.mode = 'off';
      this.transporter = null;
    } else {
      this.mode = 'outbox';
      this.transporter = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
    }
  }

  /** Mode yang berlaku, untuk ditampilkan di health/konfigurasi. */
  get transport(): 'smtp' | 'outbox' | 'off' {
    return this.mode;
  }

  async send(message: MailMessage): Promise<MailResult> {
    if (!this.transporter) return { status: 'DISABLED' };
    try {
      const info = await this.transporter.sendMail({ from: this.from, ...message });
      if (this.mode === 'outbox') {
        await mkdir(this.outboxDir, { recursive: true });
        const file = join(this.outboxDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.eml`);
        await writeFile(file, (info as unknown as { message: Buffer }).message);
        this.logger.log(`Email ke ${message.to} disimpan di ${file}`);
        return { status: 'SENT', outboxFile: file };
      }
      return { status: 'SENT' };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Email ke ${message.to} gagal dikirim: ${error}`);
      return { status: 'FAILED', error: error.slice(0, 300) };
    }
  }
}
