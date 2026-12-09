import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { JobStatusService } from '../common/job-status.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { FinanceService } from './finance.service.js';

const JOB = 'finance-reminders';
const INTERVAL_MS = 60 * 60 * 1000;

/** Pengingat tagihan (PRD R3c FR-48.3) tiap 60 menit. Tidak berjalan saat test; e2e memanggil run() langsung. */
@Injectable()
export class FinanceJobsService {
  private readonly logger = new Logger(FinanceJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobStatusService,
    private readonly finance: FinanceService,
  ) {
    this.jobs.register(JOB, INTERVAL_MS);
  }

  run(schoolId: string, now = new Date()) {
    return this.finance.sweep(schoolId, now);
  }

  @Interval(JOB, INTERVAL_MS)
  async tick() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      for (const s of await this.prisma.school.findMany({ select: { id: true } })) {
        const r = await this.run(s.id);
        if (r.reminders > 0) this.logger.log({ job: JOB, schoolId: s.id, ...r });
      }
      this.jobs.succeeded(JOB);
    } catch (err) {
      this.jobs.failed(JOB);
      this.logger.error({ job: JOB, message: 'Pengingat tagihan gagal', error: (err as Error).message }, (err as Error).stack);
    }
  }
}
