import { Injectable } from '@nestjs/common';
import { SAFETY_CATEGORIES, SAFETY_TRIAGE_FAST_MINUTES, type SafetyAggregate } from '@smart-school/contracts';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { validationFailed } from '../common/api-exception.filter.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { schoolTz } from '../services/service-helpers.js';
import { mask, median } from './safety-helpers.js';

/**
 * Ringkasan agregat keselamatan (FR-41.8) untuk kepala sekolah dan konselor. Tanpa isi laporan; angka 1–4
 * ditampilkan "< 5". SOS latihan tidak dihitung.
 */
@Injectable()
export class SafetyAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async aggregate(auth: AuthContext, q: { from?: string; to?: string }, meta: RequestMeta, now = new Date()): Promise<SafetyAggregate> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const to = q.to ?? todayIn(tz, now);
    const from = q.from ?? `${addDays(to, -365).slice(0, 7)}-01`;
    if (from > to) throw validationFailed('Tanggal awal setelah tanggal akhir.', { from: ['Periksa rentang tanggal.'] });
    const start = atTimeIn(from, '00:00', tz);
    const end = atTimeIn(addDays(to, 1), '00:00', tz);
    const s = auth.schoolId;
    const range = { gte: start, lt: end };
    const [reports, cases, sos, visits, counseling] = await Promise.all([
      this.prisma.safetyReport.findMany({ where: { schoolId: s, createdAt: range }, select: { category: true, status: true, createdAt: true, triagedAt: true, dangerNow: true, triageDueAt: true } }),
      this.prisma.safetyCase.findMany({ where: { schoolId: s, openedAt: range }, select: { status: true } }),
      this.prisma.emergencyRequest.findMany({ where: { schoolId: s, drill: false, createdAt: range }, select: { createdAt: true, acknowledgedAt: true, escalatedAt: true } }),
      this.prisma.healthVisit.findMany({ where: { schoolId: s, arrivedAt: range }, select: { outcome: true } }),
      this.prisma.counselingRequest.findMany({ where: { schoolId: s, createdAt: range }, select: { status: true } }),
    ]);
    const month = (d: Date) => localParts(d, tz).date.slice(0, 7);
    const months = new Map<string, number>();
    for (const r of reports) months.set(month(r.createdAt), (months.get(month(r.createdAt)) ?? 0) + 1);
    const triaged = reports.filter((r) => r.triagedAt);
    const triageMinutes = triaged.map((r) => (r.triagedAt!.getTime() - r.createdAt.getTime()) / 60000);
    const inTarget = triaged.filter((r) => r.triagedAt! <= r.triageDueAt).length;
    const acked = sos.filter((r) => r.acknowledgedAt);
    await this.audit.record({ schoolId: s, actorUserId: auth.userId, action: 'safety_analytics.view', entityType: 'safety_analytics', entityId: s, requestId: meta.requestId, metadata: { from, to } });
    return {
      from, to, generatedAt: now.toISOString(),
      reports: {
        total: mask(reports.length),
        byCategory: SAFETY_CATEGORIES.map((category) => ({ category, count: mask(reports.filter((r) => r.category === category).length) })),
        byMonth: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([m, count]) => ({ month: m, count: mask(count) })),
        outOfScope: mask(reports.filter((r) => r.status === 'OUT_OF_SCOPE').length),
      },
      cases: {
        open: mask(cases.filter((c) => c.status !== 'CLOSED').length),
        closed: mask(cases.filter((c) => c.status === 'CLOSED').length),
        medianTriageMinutes: triaged.length >= 5 ? median(triageMinutes.map(Math.round)) : null,
        // Persentase hanya bila cukup data agar tidak menunjuk laporan tertentu.
        triagedInTarget: triaged.length >= 5 ? Math.round((inTarget / triaged.length) * 100) : null,
      },
      sos: { total: mask(sos.length), medianAckSeconds: acked.length >= 5 ? median(acked.map((r) => Math.round((r.acknowledgedAt!.getTime() - r.createdAt.getTime()) / 1000))) : null, unacknowledgedEscalations: mask(sos.filter((r) => r.escalatedAt).length) },
      health: { visits: mask(visits.length), sentHome: mask(visits.filter((v) => v.outcome === 'SENT_HOME').length), referred: mask(visits.filter((v) => v.outcome === 'REFERRED').length) },
      counseling: { requests: mask(counseling.length), done: mask(counseling.filter((c) => c.status === 'DONE').length) },
    };
  }

  /** Angka beranda kepala sekolah (FR-41.7): laporan lewat target dan SOS belum diakui, angka saja. */
  async managementCounts(schoolId: string, now = new Date()) {
    const [overdueReports, unackedSos] = await Promise.all([
      this.prisma.safetyReport.count({ where: { schoolId, status: 'RECEIVED', triageDueAt: { lt: now } } }),
      this.prisma.emergencyRequest.count({ where: { schoolId, status: 'SENT' } }),
    ]);
    return { overdueReports, unackedSos, fastTargetMinutes: SAFETY_TRIAGE_FAST_MINUTES };
  }
}
