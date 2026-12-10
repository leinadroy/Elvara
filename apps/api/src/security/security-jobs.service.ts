import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { JobStatusService } from '../common/job-status.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AccessService } from './access.service.js';
import { AlarmsService } from './alarms.service.js';
import { ExitPermitsService } from './exit-permits.service.js';
import { IncidentsService } from './incidents.service.js';
import { SecurityDutyService } from './security-duty.service.js';
import { VehiclesService } from './vehicles.service.js';
import { VisitsService } from './visits.service.js';

const JOB = 'security-reminders';
const INTERVAL_MS = 5 * 60 * 1000;
const ALARM_JOB = 'security-alarm-escalation';
/** Eskalasi alarm 2 menit (ADR 0016) butuh pengecekan lebih sering dari pengingat 5 menit. */
const ALARM_INTERVAL_MS = 30 * 1000;

/** Pengingat keamanan (PRD R4a E29, R4b E34) tiap 5 menit. Tidak berjalan saat test; e2e memanggil run() langsung. */
@Injectable()
export class SecurityJobsService {
  private readonly logger = new Logger(SecurityJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobStatusService,
    private readonly visits: VisitsService,
    private readonly permits: ExitPermitsService,
    private readonly duty: SecurityDutyService,
    private readonly incidents: IncidentsService,
    private readonly vehicles: VehiclesService,
    private readonly access: AccessService,
    private readonly alarms: AlarmsService,
  ) {
    this.jobs.register(JOB, INTERVAL_MS);
    this.jobs.register(ALARM_JOB, ALARM_INTERVAL_MS);
  }

  async run(schoolId: string, now = new Date()) {
    const visits = await this.visits.sweep(schoolId, now);
    const permits = await this.permits.sweep(schoolId, now);
    const unstaffed = await this.duty.unstaffedPosts(schoolId, now);
    const incidents = await this.incidents.sweep(schoolId, now);
    const vehicles = await this.vehicles.sweep(schoolId, now);
    const access = await this.access.sweep(schoolId, now);
    return { ...visits, expiredPermits: permits.expired, guardNotices: permits.notified, unstaffed, ...incidents, ...vehicles, ...access };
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
      this.logger.error({ job: JOB, message: 'Pengingat keamanan gagal', error: (err as Error).message }, (err as Error).stack);
    }
  }

  /** Alarm belum diakui 2 menit → kepala sekolah (R4c-2). Juga dipanggil e2e lewat escalateAlarms(). */
  async escalateAlarms(schoolId: string, now = new Date()) {
    return this.alarms.escalate(schoolId, now);
  }

  @Interval(ALARM_JOB, ALARM_INTERVAL_MS)
  async alarmTick() {
    if (process.env.NODE_ENV === 'test') return;
    try {
      for (const s of await this.prisma.school.findMany({ select: { id: true } })) {
        const n = await this.escalateAlarms(s.id);
        if (n) this.logger.log({ job: ALARM_JOB, schoolId: s.id, escalated: n });
      }
      this.jobs.succeeded(ALARM_JOB);
    } catch (err) {
      this.jobs.failed(ALARM_JOB);
      this.logger.error({ job: ALARM_JOB, message: 'Eskalasi alarm gagal', error: (err as Error).message }, (err as Error).stack);
    }
  }
}
