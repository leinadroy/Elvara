import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { CanteenService } from '../canteen/canteen.service.js';
import { JobStatusService } from '../common/job-status.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TransportService } from './transport.service.js';

const JOB = 'canteen-transport';
const INTERVAL_MS = 5 * 60 * 1000;

/** Pemeliharaan kantin dan antar-jemput (PRD R3d E41) tiap 5 menit. Tidak berjalan saat test; e2e memanggil run() langsung. */
@Injectable()
export class R3dJobsService {
  private readonly logger = new Logger(R3dJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobStatusService,
    private readonly canteen: CanteenService,
    private readonly transport: TransportService,
  ) {
    this.jobs.register(JOB, INTERVAL_MS);
  }

  async run(schoolId: string, now = new Date()) {
    const canteen = await this.canteen.sweep(schoolId, now);
    const transport = await this.transport.sweep(schoolId, now);
    return { ...canteen, ...transport };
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
      this.logger.error({ job: JOB, message: 'Pemeliharaan kantin dan antar-jemput gagal', error: (err as Error).message }, (err as Error).stack);
    }
  }
}
