import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { JobStatusService } from '../common/job-status.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { EmergencyService } from './emergency.service.js';
import { SafetyReportsService } from './safety-reports.service.js';

const JOB = 'safety-escalations';
/** SOS harus naik dalam 2 menit, jadi job ini lebih sering dari pengingat keamanan (5 menit). */
const INTERVAL_MS = 30 * 1000;

/** Eskalasi keselamatan (PRD R4d FR-38.4, FR-41.3). Tidak berjalan saat test; e2e memanggil run() langsung. */
@Injectable()
export class SafetyJobsService {
  private readonly logger = new Logger(SafetyJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobStatusService,
    private readonly emergencies: EmergencyService,
    private readonly reports: SafetyReportsService,
  ) {
    this.jobs.register(JOB, INTERVAL_MS);
  }

  async run(schoolId: string, now = new Date()) {
    const sos = await this.emergencies.sweep(schoolId, now);
    const reports = await this.reports.sweep(schoolId, now);
    return { ...sos, ...reports };
  }

  @Interval(JOB, INTERVAL_MS)
  async tick() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      for (const s of await this.prisma.school.findMany({ select: { id: true } })) {
        const r = await this.run(s.id);
        if (Object.values(r).some((n) => n > 0)) this.logger.log({ job: JOB, schoolId: s.id, ...r });
      }
      this.jobs.succeeded(JOB);
    } catch (err) {
      this.jobs.failed(JOB);
      this.logger.error({ job: JOB, message: 'Eskalasi keselamatan gagal', error: (err as Error).message }, (err as Error).stack);
    }
  }
}
