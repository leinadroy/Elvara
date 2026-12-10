import { Injectable } from '@nestjs/common';
import {
  ACCESS_DECISION_LABELS,
  ACCESS_OUTCOME_LABELS,
  ACCESS_SOURCE_LABELS,
  ACCESS_SUBJECT_KIND_LABELS,
  EXIT_PERMIT_STATUS_LABELS,
  EXIT_REASON_LABELS,
  INCIDENT_CATEGORIES,
  INCIDENT_CATEGORY_LABELS,
  INCIDENT_LEVEL_LABELS,
  INCIDENT_LEVELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUSES,
  INCIDENT_TRIAGE_TARGET_LABELS,
  VEHICLE_CATEGORIES,
  VEHICLE_CATEGORY_LABELS,
  VEHICLE_TYPE_LABELS,
  VISIT_STATUS_LABELS,
  type ReportFigure,
  type ReportSection,
  type SecurityExportSchema,
  type SecurityReport,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts } from '../common/school-time.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { schoolTz } from '../services/service-helpers.js';
import { incidentLocation } from './incidents.service.js';

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round1 = (n: number | null) => (n === null ? null : Math.round(n * 10) / 10);
const fmtMinutes = (n: number | null) => (n === null ? '—' : n < 120 ? `${Math.round(n)} menit` : `${round1(n / 60)} jam`);

/** Isi sel CSV: kutip bila perlu; nilai yang diawali = + - @ diberi tanda kutip tunggal agar tidak dianggap rumus. */
function cell(v: string | number | null | undefined) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (rows: (string | number | null | undefined)[][]) => '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
const short = (id: string) => id.slice(0, 8).toUpperCase();
const maskPlate = (p: string) => {
  const parts = p.split(' ');
  return parts.length > 1 ? `${parts[0]} ${'*'.repeat(4)}` : '****';
};

/**
 * Laporan dan ekspor keamanan (PRD R4b E33). Setiap angka diberi definisi dan sumber (FR-8.8). Insiden bertanda
 * rujukan keselamatan siswa hanya dihitung per kategori. Ekspor menyamarkan identitas kecuali dipilih dengan alasan.
 */
@Injectable()
export class SecurityReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async period(schoolId: string, from: string, to: string) {
    const tz = await schoolTz(this.prisma, schoolId);
    return { tz, start: atTimeIn(from, '00:00', tz), end: atTimeIn(addDays(to, 1), '00:00', tz) };
  }

  private async building(schoolId: string, buildingId?: string | null) {
    if (!buildingId) return null;
    const b = await this.prisma.building.findFirst({ where: { id: buildingId, schoolId }, select: { id: true, name: true } });
    if (!b) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Gedung tidak ditemukan.'] });
    return b;
  }

  private permitBuilding(buildingId: string): Prisma.StudentExitPermitWhereInput {
    return { OR: [{ exitPost: { room: { buildingId } } }, { release: { post: { room: { buildingId } } } }] };
  }

  async report(auth: AuthContext, q: { from: string; to: string; buildingId?: string }): Promise<SecurityReport> {
    const s = auth.schoolId;
    const building = await this.building(s, q.buildingId);
    const { tz, start, end } = await this.period(s, q.from, q.to);
    const bq = q.buildingId ? `&buildingId=${q.buildingId}` : '';
    const range = `from=${q.from}&to=${q.to}${bq}`;
    const fig = (key: string, label: string, value: number | string | null, definition: string, href: string | null = null): ReportFigure => ({ key, label, value, definition, href });

    // ── Kunjungan tamu
    const visitWhere: Prisma.VisitWhereInput = { schoolId: s, plannedStart: { gte: start, lt: end }, ...(q.buildingId ? { buildingId: q.buildingId } : {}) };
    const visits = await this.prisma.visit.findMany({ where: visitWhere, select: { status: true, plannedStart: true, checkInAt: true, checkOutAt: true } });
    const arrived = visits.filter((v) => v.checkInAt);
    const durations = arrived.filter((v) => v.checkOutAt).map((v) => (v.checkOutAt!.getTime() - v.checkInAt!.getTime()) / 60000);
    const perDay = new Map<string, { arrived: number; noShow: number }>();
    for (const v of visits) {
      const d = localParts(v.plannedStart, tz).date;
      const e = perDay.get(d) ?? { arrived: 0, noShow: 0 };
      if (v.checkInAt) e.arrived++;
      if (v.status === 'NO_SHOW') e.noShow++;
      perDay.set(d, e);
    }
    const visitsSection: ReportSection = {
      key: 'visits',
      title: 'Kunjungan tamu',
      source: 'Kunjungan (tamu terdaftar dan datang langsung) menurut tanggal kunjungan.',
      figures: [
        fig('visits.arrived', 'Tamu datang', arrived.length, 'Kunjungan yang sudah check-in di pos dalam periode.'),
        fig('visits.avg', 'Rata-rata lama kunjungan', fmtMinutes(durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null), 'Rata-rata selisih check-in dan check-out untuk kunjungan yang sudah check-out.'),
        fig('visits.inside', 'Belum check-out', visits.filter((v) => v.status === 'INSIDE').length, 'Kunjungan dalam periode yang masih tercatat di dalam saat laporan dibuat.'),
        fig('visits.noShow', 'Tidak datang', visits.filter((v) => v.status === 'NO_SHOW').length, 'Kunjungan terjadwal yang lewat hari tanpa check-in.'),
        fig('visits.cancelled', 'Dibatalkan', visits.filter((v) => v.status === 'CANCELLED').length, 'Kunjungan yang dibatalkan host atau koordinator.'),
      ],
      table: perDay.size
        ? { caption: 'Tamu per hari', columns: ['Tanggal', 'Datang', 'Tidak datang'], rows: [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, e]) => [d, e.arrived, e.noShow]) }
        : null,
    };

    // ── Izin keluar
    const permitWhere: Prisma.StudentExitPermitWhereInput = { schoolId: s, permitDate: { gte: toDbDate(q.from), lte: toDbDate(q.to) }, ...(q.buildingId ? this.permitBuilding(q.buildingId) : {}) };
    const permits = await this.prisma.studentExitPermit.findMany({ where: permitWhere, select: { status: true, decidedAt: true, reviewNote: true } });
    const pc = (f: (p: (typeof permits)[number]) => boolean) => permits.filter(f).length;
    const permitsSection: ReportSection = {
      key: 'permits',
      title: 'Izin keluar siswa',
      source: 'Izin keluar menurut tanggal izin; dengan filter gedung, menurut pos keluar atau pos pelepasan.',
      figures: [
        fig('permits.total', 'Diajukan', permits.length, 'Semua pengajuan izin keluar dalam periode.'),
        fig('permits.approved', 'Disetujui', pc((p) => !!p.decidedAt && p.status !== 'REJECTED'), 'Izin yang diputuskan setuju (termasuk yang kemudian dilepas atau kedaluwarsa).'),
        fig('permits.rejected', 'Ditolak', pc((p) => p.status === 'REJECTED'), 'Izin yang ditolak penyetuju.', `/exit-permits?status=REJECTED`),
        fig('permits.released', 'Dilepas di pos', pc((p) => p.status === 'RELEASED'), 'Siswa yang dilepas petugas di pos.', `/exit-permits?status=RELEASED`),
        fig('permits.mismatch', 'Penjemput tidak sesuai', pc((p) => !!p.reviewNote), 'Izin yang pernah ditandai penjemput tidak sesuai oleh petugas.'),
        fig('permits.expired', 'Kedaluwarsa', pc((p) => p.status === 'EXPIRED'), 'Izin yang lewat hari tanpa pelepasan.', `/exit-permits?status=EXPIRED`),
      ],
      table: null,
    };

    // ── Kendaraan
    const vvWhere: Prisma.VehicleVisitWhereInput = { schoolId: s, entryAt: { gte: start, lt: end }, ...(q.buildingId ? { buildingId: q.buildingId } : {}) };
    const vvs = await this.prisma.vehicleVisit.findMany({ where: vvWhere, select: { category: true, status: true, notExitedAt: true } });
    const vehiclesSection: ReportSection = {
      key: 'vehicles',
      title: 'Kendaraan tamu dan vendor',
      source: 'Catatan kendaraan masuk di pos menurut waktu masuk. Kendaraan pegawai terdaftar tidak dicatat harian.',
      figures: [
        fig('vehicles.total', 'Kendaraan masuk', vvs.length, 'Semua kendaraan tamu, vendor, dan lainnya yang dicatat masuk.', `/security/reports/vehicles?${range}`),
        ...VEHICLE_CATEGORIES.map((c) => fig(`vehicles.${c}`, `Masuk: ${VEHICLE_CATEGORY_LABELS[c]}`, vvs.filter((v) => v.category === c).length, `Kendaraan kategori ${VEHICLE_CATEGORY_LABELS[c].toLowerCase()} yang dicatat masuk.`, `/security/reports/vehicles?category=${c}&${range}`)),
        fig('vehicles.notExited', 'Masuk antrean belum keluar', vvs.filter((v) => v.notExitedAt).length, 'Kendaraan yang masih di dalam saat pos tutup (akhir tugas jaga terakhir hari itu).'),
        fig('vehicles.inside', 'Masih di dalam', vvs.filter((v) => v.status === 'INSIDE').length, 'Kendaraan dalam periode yang belum dicatat keluar saat laporan dibuat.'),
      ],
      table: null,
    };

    // ── Insiden
    const incWhere: Prisma.SecurityIncidentWhereInput = { schoolId: s, occurredAt: { gte: start, lt: end }, ...(q.buildingId ? { buildingId: q.buildingId } : {}) };
    const incs = await this.prisma.securityIncident.findMany({ where: incWhere, select: { category: true, level: true, status: true, referral: true, createdAt: true, triagedAt: true, triageDueAt: true, resolvedAt: true } });
    const general = incs.filter((i) => !i.referral);
    const referralCount = incs.length - general.length;
    const incHref = (extra: string) => `/security/incidents?${range}${extra}`;
    const incidentsSection: ReportSection = {
      key: 'incidents',
      title: 'Insiden keamanan',
      source: 'Insiden menurut waktu kejadian. Per tingkat dan status tanpa insiden bertanda rujukan keselamatan siswa.',
      figures: [
        fig('incidents.total', 'Insiden', incs.length, 'Semua insiden yang terjadi dalam periode, termasuk bertanda rujukan.', incHref('')),
        ...INCIDENT_LEVELS.map((l) => fig(`incidents.level.${l}`, `Tingkat ${INCIDENT_LEVEL_LABELS[l].toLowerCase()}`, general.filter((i) => i.level === l).length, `Insiden tingkat ${INCIDENT_LEVEL_LABELS[l].toLowerCase()} (tingkat terakhir), tanpa bertanda rujukan.`, incHref(`&level=${l}`))),
        ...INCIDENT_STATUSES.map((st) => fig(`incidents.status.${st}`, INCIDENT_STATUS_LABELS[st], general.filter((i) => i.status === st).length, `Insiden berstatus ${INCIDENT_STATUS_LABELS[st].toLowerCase()} saat laporan dibuat, tanpa bertanda rujukan.`, incHref(`&status=${st}`))),
      ],
      table: {
        caption: 'Insiden per kategori',
        columns: ['Kategori', 'Jumlah', 'Bertanda rujukan'],
        rows: INCIDENT_CATEGORIES.map((c) => [INCIDENT_CATEGORY_LABELS[c], incs.filter((i) => i.category === c).length, incs.filter((i) => i.category === c && i.referral).length]).filter((r) => (r[1] as number) > 0),
      },
    };

    // ── Waktu respons
    const responseRows = INCIDENT_LEVELS.map((l) => {
      const xs = general.filter((i) => i.level === l && i.triagedAt);
      const toTriage = xs.map((i) => (i.triagedAt!.getTime() - i.createdAt.getTime()) / 60000);
      const within = xs.filter((i) => i.triagedAt! <= i.triageDueAt).length;
      const resolved = general.filter((i) => i.level === l && i.resolvedAt).map((i) => (i.resolvedAt!.getTime() - i.createdAt.getTime()) / 60000);
      return [INCIDENT_LEVEL_LABELS[l], INCIDENT_TRIAGE_TARGET_LABELS[l], xs.length, fmtMinutes(median(toTriage)), xs.length ? `${Math.round((within / xs.length) * 100)}%` : '—', fmtMinutes(median(resolved))];
    });
    const triagedAll = general.filter((i) => i.triagedAt);
    const responseSection: ReportSection = {
      key: 'response',
      title: 'Waktu respons insiden',
      source: 'Dihitung dari waktu insiden dilaporkan. Tanpa insiden bertanda rujukan.',
      figures: [
        fig('response.median', 'Median sampai ditriase', fmtMinutes(median(triagedAll.map((i) => (i.triagedAt!.getTime() - i.createdAt.getTime()) / 60000))), 'Nilai tengah selisih waktu dilaporkan dan triase pertama.'),
        fig('response.within', 'Ditriase dalam target', triagedAll.length ? `${Math.round((triagedAll.filter((i) => i.triagedAt! <= i.triageDueAt).length / triagedAll.length) * 100)}%` : '—', 'Persentase insiden yang ditriase sebelum batas target tingkatnya (ADR 0010).'),
        fig('response.overdue', 'Belum ditriase lewat target', general.filter((i) => (i.status === 'REPORTED' || i.status === 'REOPENED') && i.triageDueAt < new Date()).length, 'Insiden dilaporkan/dibuka kembali yang belum ditriase dan sudah lewat target.', incHref('&overdue=1')),
      ],
      table: { caption: 'Per tingkat', columns: ['Tingkat', 'Target', 'Ditriase', 'Median triase', 'Dalam target', 'Median sampai selesai'], rows: responseRows },
    };

    // ── Gerbang dan alarm (R4c, FR-55.3). Alarm uji tidak dihitung.
    const bWhere = q.buildingId ? { buildingId: q.buildingId } : {};
    const [gateEvents, anomalies, alarms] = await Promise.all([
      this.prisma.accessEvent.findMany({ where: { schoolId: s, occurredAt: { gte: start, lt: end }, ...bWhere }, select: { occurredAt: true, decision: true, accessPoint: { select: { code: true } } } }),
      this.prisma.accessAnomaly.count({ where: { schoolId: s, detectedAt: { gte: start, lt: end }, ...bWhere } }),
      this.prisma.securitySignal.findMany({ where: { schoolId: s, isTest: false, receivedAt: { gte: start, lt: end }, ...bWhere }, select: { receivedAt: true, acknowledgedAt: true, outcome: true } }),
    ]);
    const perPoint = new Map<string, number>();
    for (const e of gateEvents) {
      const k = `${localParts(e.occurredAt, tz).date}|${e.accessPoint.code}`;
      perPoint.set(k, (perPoint.get(k) ?? 0) + 1);
    }
    const ackMins = alarms.filter((a) => a.acknowledgedAt).map((a) => (a.acknowledgedAt!.getTime() - a.receivedAt.getTime()) / 60000);
    const gatesSection: ReportSection = {
      key: 'gates',
      title: 'Gerbang dan alarm',
      source: 'Event gerbang (pindai tablet, perangkat, manual) menurut waktu kejadian; anomali menurut waktu terdeteksi; alarm bukan uji menurut waktu diterima.',
      figures: [
        fig('gates.events', 'Event gerbang', gateEvents.length, 'Semua event masuk/keluar di titik akses dalam periode.', '/security/access-log'),
        fig('gates.denied', 'Tidak langsung lolos', gateEvents.filter((e) => e.decision !== 'GRANTED').length, 'Event dengan hasil selain boleh lewat (termasuk yang kemudian diizinkan petugas).'),
        fig('gates.anomalies', 'Anomali', anomalies, 'Anomali gerbang yang terdeteksi dalam periode (ADR 0015).', '/security/access-log#anom'),
        fig('alarms.count', 'Alarm', alarms.length, 'Alarm dari perangkat atau petugas, tanpa alarm uji.', '/security/alarms'),
        fig('alarms.false', 'Alarm palsu', alarms.filter((a) => a.outcome === 'FALSE_ALARM').length, 'Alarm yang ditutup dengan hasil alarm palsu.'),
        fig('alarms.ackMedian', 'Median waktu pengakuan', fmtMinutes(median(ackMins)), 'Nilai tengah selisih alarm diterima dan diakui petugas atau admin.'),
        fig('alarms.within', 'Diakui ≤ 2 menit', alarms.length ? `${Math.round((ackMins.filter((m) => m <= 2).length / alarms.length) * 100)}%` : '—', 'Persentase alarm yang diakui paling lama 2 menit setelah diterima; yang belum diakui dihitung tidak memenuhi.'),
      ],
      table: perPoint.size
        ? { caption: 'Event per titik per hari', columns: ['Tanggal', 'Titik', 'Event'], rows: [...perPoint.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => [...(k.split('|') as [string, string]), n]) }
        : null,
    };

    return {
      from: q.from,
      to: q.to,
      building,
      generatedAt: new Date().toISOString(),
      sections: [visitsSection, permitsSection, vehiclesSection, incidentsSection, responseSection, gatesSection],
      referralNote: referralCount ? `${referralCount} insiden bertanda rujukan keselamatan siswa hanya dihitung per kategori.` : null,
    };
  }

  /** Daftar kendaraan untuk angka laporan (FR-33.4): pembaca laporan, nomor polisi disamarkan. */
  async vehicleHistory(auth: AuthContext, q: { from: string; to: string; buildingId?: string; category?: 'GUEST' | 'VENDOR' | 'OTHER' }) {
    const { tz, start, end } = await this.period(auth.schoolId, q.from, q.to);
    const vs = await this.prisma.vehicleVisit.findMany({
      where: { schoolId: auth.schoolId, entryAt: { gte: start, lt: end }, ...(q.buildingId ? { buildingId: q.buildingId } : {}), ...(q.category ? { category: q.category } : {}) },
      select: { id: true, entryAt: true, exitAt: true, category: true, status: true, notExitedAt: true, vehicle: { select: { plate: true, type: true } }, building: { select: { name: true } }, parkingArea: { select: { name: true } } },
      orderBy: { entryAt: 'desc' },
      take: 500,
    });
    return vs.map((v) => ({
      id: v.id, date: localParts(v.entryAt, tz).date, entryTime: localParts(v.entryAt, tz).time, exitTime: v.exitAt ? localParts(v.exitAt, tz).time : null,
      plate: maskPlate(v.vehicle.plate), type: v.vehicle.type, category: v.category, building: v.building.name, parkingArea: v.parkingArea?.name ?? null, status: v.status, notExited: !!v.notExitedAt,
    }));
  }

  // ───────────── Ekspor CSV (FR-33.5) ─────────────

  async export(auth: AuthContext, input: z.infer<typeof SecurityExportSchema>, meta: RequestMeta) {
    const s = auth.schoolId;
    await this.building(s, input.buildingId);
    const { tz, start, end } = await this.period(s, input.from, input.to);
    const id = input.includeIdentity;
    const dt = (d: Date | null) => (d ? localParts(d, tz) : null);
    let rows: (string | number | null)[][];
    if (input.kind === 'visits') {
      const vs = await this.prisma.visit.findMany({
        where: { schoolId: s, plannedStart: { gte: start, lt: end }, ...(input.buildingId ? { buildingId: input.buildingId } : {}) },
        select: { id: true, plannedStart: true, checkInAt: true, checkOutAt: true, status: true, purpose: true, badgeNo: true, visitor: { select: { id: true, fullName: true, organization: true } }, host: { select: { person: { select: { fullName: true } } } }, building: { select: { name: true } } },
        orderBy: { plannedStart: 'asc' },
      });
      rows = [['Tanggal', 'Jam masuk', 'Jam keluar', 'Tamu', 'Instansi', 'Menemui', 'Gedung', 'Tujuan', 'Status', 'Badge'],
        ...vs.map((v) => [dt(v.plannedStart)!.date, dt(v.checkInAt)?.time ?? '', dt(v.checkOutAt)?.time ?? '', id ? v.visitor.fullName : `Tamu-${short(v.visitor.id)}`, id ? v.visitor.organization : '', v.host.person.fullName, v.building.name, v.purpose, VISIT_STATUS_LABELS[v.status], v.badgeNo])];
    } else if (input.kind === 'exit-permits') {
      const ps = await this.prisma.studentExitPermit.findMany({
        where: { schoolId: s, permitDate: { gte: toDbDate(input.from), lte: toDbDate(input.to) }, ...(input.buildingId ? this.permitBuilding(input.buildingId) : {}) },
        select: { permitDate: true, plannedTime: true, reasonCategory: true, status: true, pickupName: true, pickupGuardian: { select: { person: { select: { fullName: true } } } }, student: { select: { id: true, person: { select: { fullName: true } } } }, release: { select: { releasedAt: true } } },
        orderBy: [{ permitDate: 'asc' }, { plannedTime: 'asc' }],
      });
      rows = [['Tanggal', 'Jam rencana', 'Siswa', 'Alasan', 'Penjemput', 'Status', 'Dilepas'],
        ...ps.map((p) => [fromDbDate(p.permitDate), p.plannedTime, id ? p.student.person.fullName : `Siswa-${short(p.student.id)}`, EXIT_REASON_LABELS[p.reasonCategory], id ? (p.pickupGuardian?.person.fullName ?? p.pickupName ?? '') : '', EXIT_PERMIT_STATUS_LABELS[p.status], dt(p.release?.releasedAt ?? null)?.time ?? ''])];
    } else if (input.kind === 'vehicles') {
      const vs = await this.prisma.vehicleVisit.findMany({
        where: { schoolId: s, entryAt: { gte: start, lt: end }, ...(input.buildingId ? { buildingId: input.buildingId } : {}) },
        select: { entryAt: true, exitAt: true, category: true, driverName: true, status: true, notExitedAt: true, purpose: true, vehicle: { select: { plate: true, type: true } }, building: { select: { name: true } }, parkingArea: { select: { name: true } } },
        orderBy: { entryAt: 'asc' },
      });
      rows = [['Tanggal', 'Jam masuk', 'Jam keluar', 'Nomor polisi', 'Jenis', 'Kategori', 'Pengemudi', 'Gedung', 'Area parkir', 'Keperluan', 'Status', 'Belum keluar saat pos tutup'],
        ...vs.map((v) => [dt(v.entryAt)!.date, dt(v.entryAt)!.time, dt(v.exitAt)?.time ?? '', id ? v.vehicle.plate : maskPlate(v.vehicle.plate), VEHICLE_TYPE_LABELS[v.vehicle.type], VEHICLE_CATEGORY_LABELS[v.category], id ? v.driverName : '', v.building.name, v.parkingArea?.name ?? '', v.purpose, v.status === 'INSIDE' ? 'Di dalam' : 'Keluar', v.notExitedAt ? 'Ya' : ''])];
    } else if (input.kind === 'access-events') {
      const es = await this.prisma.accessEvent.findMany({
        where: { schoolId: s, occurredAt: { gte: start, lt: end }, ...(input.buildingId ? { buildingId: input.buildingId } : {}) },
        select: { occurredAt: true, direction: true, decision: true, reason: true, source: true, subjectKind: true, personId: true, anonymizedAt: true, person: { select: { fullName: true } }, accessPoint: { select: { code: true, name: true, building: { select: { name: true } } } }, review: { select: { outcome: true, note: true } } },
        orderBy: { occurredAt: 'asc' },
      });
      rows = [['Tanggal', 'Jam', 'Gedung', 'Titik', 'Arah', 'Jenis', 'Orang', 'Keputusan', 'Alasan', 'Sumber', 'Keputusan petugas'],
        ...es.map((e) => [dt(e.occurredAt)!.date, dt(e.occurredAt)!.time, e.accessPoint.building.name, `${e.accessPoint.code} ${e.accessPoint.name}`, e.direction === 'IN' ? 'Masuk' : 'Keluar', e.subjectKind ? ACCESS_SUBJECT_KIND_LABELS[e.subjectKind] : '',
          e.anonymizedAt ? 'Dianonimkan' : !e.personId ? '' : id ? (e.person?.fullName ?? '') : `Orang-${short(e.personId)}`,
          ACCESS_DECISION_LABELS[e.decision], e.reason ?? '', ACCESS_SOURCE_LABELS[e.source], e.review ? `${ACCESS_OUTCOME_LABELS[e.review.outcome]}: ${e.review.note}` : ''])];
    } else {
      const is = await this.prisma.securityIncident.findMany({
        where: { schoolId: s, occurredAt: { gte: start, lt: end }, ...(input.buildingId ? { buildingId: input.buildingId } : {}) },
        select: { incidentNo: true, occurredAt: true, category: true, level: true, status: true, referral: true, title: true, createdAt: true, triagedAt: true, resolvedAt: true, locationNote: true, building: { select: { name: true } }, room: { select: { code: true, name: true } } },
        orderBy: { occurredAt: 'asc' },
      });
      rows = [['Nomor', 'Tanggal', 'Jam', 'Kategori', 'Tingkat', 'Status', 'Lokasi', 'Judul', 'Menit sampai ditriase', 'Selesai'],
        ...is.map((i) => i.referral
          ? [i.incidentNo, dt(i.occurredAt)!.date, '', INCIDENT_CATEGORY_LABELS[i.category], '', '', '', 'Bertanda rujukan (dibatasi)', '', '']
          : [i.incidentNo, dt(i.occurredAt)!.date, dt(i.occurredAt)!.time, INCIDENT_CATEGORY_LABELS[i.category], INCIDENT_LEVEL_LABELS[i.level], INCIDENT_STATUS_LABELS[i.status], incidentLocation(i), id ? i.title : '', i.triagedAt ? Math.round((i.triagedAt.getTime() - i.createdAt.getTime()) / 60000) : '', dt(i.resolvedAt)?.date ?? ''])];
    }
    await this.audit.record({
      schoolId: s, actorUserId: auth.userId, action: 'security_report.export', entityType: 'security_report', requestId: meta.requestId,
      metadata: { kind: input.kind, from: input.from, to: input.to, buildingId: input.buildingId ?? null, includeIdentity: id, reason: input.reason, rows: rows.length - 1 },
    });
    return { fileName: `keamanan-${input.kind}-${input.from}_${input.to}${id ? '' : '-disamarkan'}.csv`, content: csv(rows) };
  }
}
