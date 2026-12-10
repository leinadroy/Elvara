import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ACCESS_ANOMALY_KIND_LABELS,
  ACCESS_DECISION_LABELS,
  ACCESS_QR_PREFIX,
  DEVICE_ONLINE_MINUTES,
  DUPLICATE_SCAN_SECONDS,
  type AccessAnomalyRow,
  type AccessDecision,
  type AccessDeviceView,
  type AccessEventRow,
  type AccessPointOption,
  type AccessPointView,
  type AccessSubjectKind,
  type AccessSummary,
  type CardHolderRow,
  type DeviceEventResult,
  type DeviceSecretView,
  type IssueCardsResult,
  type MyAccessCard,
  type OccupancyView,
  type PersonPick,
  type PrintableCard,
  type ScanDirection,
  type ScanResult,
} from '@smart-school/contracts';
import type {
  AccessDecisionSchema,
  AccessDeviceSchema,
  AccessLogQuerySchema,
  AccessPointSchema,
  AccessPointUpdateSchema,
  AnomalyQuerySchema,
  CardQuerySchema,
  DeviceEventSchema,
  DeviceHeartbeatSchema,
  IssueCardsSchema,
  ManualAccessSchema,
  ScanSchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { validOn } from '../academics/classes.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { base32Encode, openSecret, sealSecret } from '../auth/totp.js';
import { isSchoolDay } from '../canteen/canteen.service.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, atTimeIn, localParts, todayIn } from '../common/school-time.js';
import { NotificationsService } from '../communications/notifications.service.js';
import type { Env } from '../config/env.js';
import type { AccessDirection, AccessEventSource, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type Db, isUniqueViolation, schoolTz, USER_NAME_SELECT, userName } from '../services/service-helpers.js';
import { postName, SecurityDutyService } from './security-duty.service.js';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
/** Token kartu: huruf besar dan angka base32 saja (awalan QR, spasi, dan tanda hubung dibuang). */
export const normalizeCardCode = (raw: string) => {
  const v = raw.trim().toUpperCase();
  const body = v.startsWith(ACCESS_QR_PREFIX) ? v.slice(ACCESS_QR_PREFIX.length) : v;
  return body.replace(/[^A-Z2-7]/g, '');
};
const groupCode = (token: string) => token.match(/.{1,4}/g)!.join('-');
const ONLINE_MS = DEVICE_ONLINE_MINUTES * 60_000;
const LATE_SYNC_MS = 15 * 60_000;
const CLOCK_SKEW_SEC = 120;
const DENIAL_WINDOW_MS = 10 * 60_000;
const RETENTION_DAYS = 365;

const POINT_INCLUDE = {
  building: { select: { id: true, name: true } },
  post: { select: { id: true, room: { select: { name: true, floor: { select: { building: { select: { name: true } } } } } } } },
} as const;

type Subject = { personId: string; name: string; kind: AccessSubjectKind; unit: string | null; number: string | null; active: boolean; studentId: string | null };
type PointRow = { id: string; schoolId: string; buildingId: string; code: string; name: string; direction: AccessDirection; opensAt: string; closesAt: string; postId: string | null; isActive: boolean };

/**
 * Gerbang dan kartu akses R4c-1 (PRD R4c E49–E52, E55; ADR 0015). Koordinator (`access:manage`) mengatur titik,
 * perangkat, dan kartu. Petugas memindai di titik yang ditautkan ke pos tempat ia sedang bertugas. Pembaca log
 * (`access-log:read`) melihat semua titik.
 */
@Injectable()
export class AccessService {
  private readonly appSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly duty: SecurityDutyService,
    config: ConfigService<Env, true>,
  ) {
    this.appSecret = config.get('APP_SECRET', { infer: true });
  }

  // ───────────── Cakupan ─────────────

  private seesAll(auth: AuthContext) {
    return auth.permissions.has('access:manage') || auth.permissions.has('access-log:read') || auth.permissions.has('security:coordinate');
  }

  /** Titik yang boleh dipindai pengguna sekarang: semua (koordinator) atau titik pos tempat ia sedang bertugas. */
  private async scanPointIds(auth: AuthContext): Promise<string[] | null> {
    if (auth.permissions.has('security:coordinate')) return null;
    if (!auth.permissions.has('security:operate')) return [];
    const d = await this.duty.myDuty(auth);
    if (!d.activePostIds.length) return [];
    const rows = await this.prisma.accessPoint.findMany({ where: { schoolId: auth.schoolId, postId: { in: d.activePostIds } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  /** Titik yang lognya boleh dibaca: semua, atau titik pos tempat petugas bertugas hari ini. */
  private async readPointIds(auth: AuthContext): Promise<string[] | null> {
    if (this.seesAll(auth)) return null;
    if (!auth.permissions.has('security:operate')) return [];
    const d = await this.duty.myDuty(auth);
    const postIds = [...new Set(d.posts.map((p) => p.id))];
    if (!postIds.length) return [];
    const rows = await this.prisma.accessPoint.findMany({ where: { schoolId: auth.schoolId, postId: { in: postIds } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  private async scanPoint(auth: AuthContext, id: string): Promise<PointRow> {
    const ids = await this.scanPointIds(auth);
    const p = await this.prisma.accessPoint.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!p || (ids && !ids.includes(id))) throw new NotFoundException('Titik akses tidak ditemukan.');
    if (!p.isActive) throw conflict('Titik akses tidak aktif.', { accessPointId: ['Titik akses tidak aktif.'] });
    return p;
  }

  // ───────────── Titik akses dan perangkat (E49) ─────────────

  private deviceView(d: { id: string; accessPointId: string; name: string; kind: AccessDeviceView['kind']; deviceRef: string | null; isActive: boolean; lastSeenAt: Date | null; clockSkewSec: number | null; secretRotatedAt: Date }, now: Date): AccessDeviceView {
    return {
      id: d.id,
      accessPointId: d.accessPointId,
      name: d.name,
      kind: d.kind,
      deviceRef: d.deviceRef,
      isActive: d.isActive,
      online: d.isActive && !!d.lastSeenAt && now.getTime() - d.lastSeenAt.getTime() < ONLINE_MS,
      lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
      clockSkewSec: d.clockSkewSec,
      secretRotatedAt: d.secretRotatedAt.toISOString(),
    };
  }

  async points(auth: AuthContext, now = new Date()): Promise<AccessPointView[]> {
    const ids = await this.readPointIds(auth);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz, now);
    const start = atTimeIn(today, '00:00', tz);
    const rows = await this.prisma.accessPoint.findMany({
      where: { schoolId: auth.schoolId, ...(ids ? { id: { in: ids } } : {}) },
      include: { ...POINT_INCLUDE, devices: { orderBy: { createdAt: 'asc' } }, _count: { select: { events: { where: { occurredAt: { gte: start } } } } } },
      orderBy: [{ isActive: 'desc' }, { code: 'asc' }],
    });
    return rows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      building: p.building,
      direction: p.direction,
      opensAt: p.opensAt,
      closesAt: p.closesAt,
      post: p.post ? { id: p.post.id, name: postName(p.post.room) } : null,
      isActive: p.isActive,
      version: p.version,
      devices: p.devices.map((d) => this.deviceView(d, now)),
      eventsToday: p._count.events,
    }));
  }

  private async checkPost(schoolId: string, buildingId: string, postId: string | null) {
    if (!postId) return;
    const post = await this.prisma.securityPost.findFirst({ where: { id: postId, schoolId }, select: { room: { select: { buildingId: true } } } });
    if (!post) throw validationFailed('Pos jaga tidak ditemukan.', { postId: ['Pos jaga tidak ditemukan.'] });
    if (post.room.buildingId !== buildingId) throw validationFailed('Pos jaga harus di gedung yang sama.', { postId: ['Pilih pos di gedung yang sama.'] });
  }

  async createPoint(auth: AuthContext, input: z.infer<typeof AccessPointSchema>, meta: RequestMeta) {
    const b = await this.prisma.building.findFirst({ where: { id: input.buildingId, schoolId: auth.schoolId }, select: { id: true } });
    if (!b) throw validationFailed('Gedung tidak ditemukan.', { buildingId: ['Gedung tidak ditemukan.'] });
    await this.checkPost(auth.schoolId, input.buildingId, input.postId);
    try {
      const p = await this.prisma.accessPoint.create({ data: { schoolId: auth.schoolId, ...input } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_point.create', entityType: 'access_point', entityId: p.id, requestId: meta.requestId, metadata: { code: p.code } });
      return { id: p.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Kode titik akses sudah dipakai.', { code: ['Kode sudah dipakai.'] });
      throw err;
    }
  }

  async updatePoint(auth: AuthContext, id: string, input: z.infer<typeof AccessPointUpdateSchema>, meta: RequestMeta) {
    const p = await this.prisma.accessPoint.findFirst({ where: { id, schoolId: auth.schoolId }, select: { buildingId: true } });
    if (!p) throw new NotFoundException('Titik akses tidak ditemukan.');
    await this.checkPost(auth.schoolId, p.buildingId, input.postId);
    const { version, ...data } = input;
    const n = await this.prisma.accessPoint.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 } } });
    if (!n.count) throw conflict('Titik akses sudah diubah orang lain. Muat ulang halaman.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_point.update', entityType: 'access_point', entityId: id, requestId: meta.requestId, metadata: data });
  }

  private newDeviceKey() {
    return randomBytes(32).toString('base64url');
  }

  async createDevice(auth: AuthContext, input: z.infer<typeof AccessDeviceSchema>, meta: RequestMeta): Promise<DeviceSecretView> {
    const p = await this.prisma.accessPoint.findFirst({ where: { id: input.accessPointId, schoolId: auth.schoolId }, select: { id: true } });
    if (!p) throw validationFailed('Titik akses tidak ditemukan.', { accessPointId: ['Titik akses tidak ditemukan.'] });
    const key = this.newDeviceKey();
    const d = await this.prisma.accessDevice.create({ data: { schoolId: auth.schoolId, ...input, secretHash: sha256(key) } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_device.create', entityType: 'access_device', entityId: d.id, requestId: meta.requestId, metadata: { accessPointId: p.id, name: d.name } });
    return { deviceId: d.id, key };
  }

  async rotateDeviceKey(auth: AuthContext, id: string, meta: RequestMeta): Promise<DeviceSecretView> {
    const key = this.newDeviceKey();
    const n = await this.prisma.accessDevice.updateMany({ where: { id, schoolId: auth.schoolId }, data: { secretHash: sha256(key), secretRotatedAt: new Date() } });
    if (!n.count) throw new NotFoundException('Perangkat tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_device.rotate_key', entityType: 'access_device', entityId: id, requestId: meta.requestId });
    return { deviceId: id, key };
  }

  async setDeviceActive(auth: AuthContext, id: string, isActive: boolean, meta: RequestMeta) {
    const n = await this.prisma.accessDevice.updateMany({ where: { id, schoolId: auth.schoolId }, data: { isActive } });
    if (!n.count) throw new NotFoundException('Perangkat tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_device.status', entityType: 'access_device', entityId: id, requestId: meta.requestId, metadata: { isActive } });
  }

  /** Autentikasi API perangkat: header X-Device-Id dan X-Device-Key. */
  async deviceFromHeaders(deviceId: string | undefined, key: string | undefined) {
    if (!deviceId || !key || !/^[0-9a-f-]{36}$/i.test(deviceId)) throw new UnauthorizedException('Kunci perangkat tidak valid.');
    const d = await this.prisma.accessDevice.findUnique({ where: { id: deviceId }, include: { accessPoint: true } });
    const given = Buffer.from(sha256(key), 'hex');
    const stored = Buffer.from(d?.secretHash ?? sha256('x'), 'hex');
    if (!d || !timingSafeEqual(given, stored)) throw new UnauthorizedException('Kunci perangkat tidak valid.');
    if (!d.isActive || !d.accessPoint.isActive) throw new ForbiddenException('Perangkat atau titik akses tidak aktif.');
    return d;
  }

  async deviceHeartbeat(device: { id: string; schoolId: string }, input: z.infer<typeof DeviceHeartbeatSchema>, now = new Date()) {
    const skew = Math.round((Date.parse(input.deviceTime) - now.getTime()) / 1000);
    await this.prisma.accessDevice.update({ where: { id: device.id }, data: { lastSeenAt: now, clockSkewSec: skew } });
    if (Math.abs(skew) > CLOCK_SKEW_SEC) {
      const d = await this.prisma.accessDevice.findUniqueOrThrow({ where: { id: device.id }, select: { name: true, accessPoint: { select: { id: true, buildingId: true } } } });
      const tz = await schoolTz(this.prisma, device.schoolId);
      await this.anomaly(device.schoolId, { kind: 'CLOCK_SKEW', accessPointId: d.accessPoint.id, buildingId: d.accessPoint.buildingId, deviceId: device.id, detail: `Jam ${d.name} selisih ${skew} detik dari server.`, dedupeKey: `cs:${device.id}:${todayIn(tz, now)}` });
    }
    return { ok: true, serverTime: now.toISOString(), clockSkewSec: skew };
  }

  async deviceEvent(device: { id: string; schoolId: string; accessPoint: PointRow }, input: z.infer<typeof DeviceEventSchema>, now = new Date()): Promise<DeviceEventResult> {
    const existing = await this.prisma.accessEvent.findUnique({ where: { deviceId_externalEventId: { deviceId: device.id, externalEventId: input.externalEventId } }, select: { id: true, decision: true } });
    if (existing) return { eventId: existing.id, decision: existing.decision, label: ACCESS_DECISION_LABELS[existing.decision], duplicate: true };
    await this.prisma.accessDevice.update({ where: { id: device.id }, data: { lastSeenAt: now } });
    const occurredAt = new Date(input.occurredAt);
    try {
      const ev = await this.record({
        point: device.accessPoint,
        direction: input.direction,
        code: input.token ?? null,
        occurredAt,
        receivedAt: now,
        source: 'DEVICE',
        deviceId: device.id,
        externalEventId: input.externalEventId,
        recordedById: null,
      });
      return { eventId: ev.eventId, decision: ev.decision, label: ev.label, duplicate: false };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const again = await this.prisma.accessEvent.findUniqueOrThrow({ where: { deviceId_externalEventId: { deviceId: device.id, externalEventId: input.externalEventId } }, select: { id: true, decision: true } });
      return { eventId: again.id, decision: again.decision, label: ACCESS_DECISION_LABELS[again.decision], duplicate: true };
    }
  }

  // ───────────── Subjek (siswa/pegawai) ─────────────

  /** Data tampilan pemilik kartu: rombel (siswa) atau jabatan (pegawai) pada tanggal itu. */
  private async subjects(db: Db, schoolId: string, personIds: string[], date: string): Promise<Map<string, Subject>> {
    const out = new Map<string, Subject>();
    if (!personIds.length) return out;
    const [people, students, employees] = await Promise.all([
      db.person.findMany({ where: { id: { in: personIds }, schoolId }, select: { id: true, fullName: true } }),
      db.student.findMany({
        where: { personId: { in: personIds }, schoolId },
        select: { id: true, personId: true, nis: true, status: true, enrollments: { where: validOn(date), select: { classGroup: { select: { code: true } } }, take: 1 } },
      }),
      db.employee.findMany({ where: { personId: { in: personIds }, schoolId }, select: { personId: true, employeeNumber: true, position: true, status: true } }),
    ]);
    const names = new Map(people.map((p) => [p.id, p.fullName]));
    for (const e of employees) out.set(e.personId, { personId: e.personId, name: names.get(e.personId) ?? '', kind: 'EMPLOYEE', unit: e.position, number: e.employeeNumber, active: e.status === 'ACTIVE', studentId: null });
    for (const s of students) {
      const prev = out.get(s.personId);
      // Siswa aktif didahulukan; pegawai aktif tetap pegawai bila status siswanya sudah tidak aktif.
      if (prev && prev.active && s.status !== 'ACTIVE') continue;
      out.set(s.personId, { personId: s.personId, name: names.get(s.personId) ?? '', kind: 'STUDENT', unit: s.enrollments[0]?.classGroup.code ?? null, number: s.nis, active: s.status === 'ACTIVE', studentId: s.id });
    }
    return out;
  }

  // ───────────── Kartu akses (E50) ─────────────

  private newToken() {
    return base32Encode(randomBytes(16));
  }

  private printable(c: { id: string; tokenSealed: string; createdAt: Date }, s: Subject | undefined): PrintableCard {
    const token = openSecret(c.tokenSealed, this.appSecret);
    return { id: c.id, name: s?.name ?? '', kind: s?.kind ?? 'STUDENT', unit: s?.unit ?? null, number: s?.number ?? null, code: groupCode(token), qr: `${ACCESS_QR_PREFIX}${token}`, issuedAt: c.createdAt.toISOString() };
  }

  async cardHolders(auth: AuthContext, q: z.infer<typeof CardQuerySchema>, now = new Date()) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz, now);
    const cardFilter: Prisma.PersonWhereInput =
      q.status === 'ACTIVE' ? { credentials: { some: { status: 'ACTIVE' } } }
      : q.status === 'NONE' ? { credentials: { none: { status: 'ACTIVE' } } }
      : q.status ? { credentials: { none: { status: 'ACTIVE' }, some: { status: q.status } } }
      : {};
    const nameFilter: Prisma.PersonWhereInput = q.q ? { fullName: { contains: q.q, mode: 'insensitive' } } : {};
    let where: Prisma.PersonWhereInput;
    if (q.kind === 'STUDENT') {
      where = { schoolId: auth.schoolId, ...nameFilter, ...cardFilter, student: { status: 'ACTIVE', ...(q.classGroupId ? { enrollments: { some: { classGroupId: q.classGroupId, ...validOn(today) } } } : {}) } };
    } else {
      where = { schoolId: auth.schoolId, ...nameFilter, ...cardFilter, employee: { status: 'ACTIVE' } };
    }
    const [total, rows] = await Promise.all([
      this.prisma.person.count({ where }),
      this.prisma.person.findMany({
        where,
        select: { id: true, credentials: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true, createdAt: true, revokeReason: true, tokenSealed: true } } },
        orderBy: { fullName: 'asc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    const subj = await this.subjects(this.prisma, auth.schoolId, rows.map((r) => r.id), today);
    const items: CardHolderRow[] = rows.map((r) => {
      const s = subj.get(r.id);
      const c = r.credentials[0];
      return {
        personId: r.id,
        name: s?.name ?? '',
        kind: q.kind,
        unit: s?.unit ?? null,
        card: c ? { id: c.id, status: c.status, issuedAt: c.createdAt.toISOString(), revokeReason: c.revokeReason, code: openSecret(c.tokenSealed, this.appSecret).slice(-4) } : null,
      };
    });
    return { items, page: q.page, pageSize: q.pageSize, total };
  }

  async issueCards(auth: AuthContext, input: z.infer<typeof IssueCardsSchema>, meta: RequestMeta, now = new Date()): Promise<IssueCardsResult> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz, now);
    let personIds: string[];
    if (input.target === 'CLASS') {
      const cg = await this.prisma.classGroup.findFirst({ where: { id: input.classGroupId!, schoolId: auth.schoolId }, select: { id: true } });
      if (!cg) throw validationFailed('Rombel tidak ditemukan.', { classGroupId: ['Rombel tidak ditemukan.'] });
      const rows = await this.prisma.enrollment.findMany({ where: { classGroupId: cg.id, ...validOn(today), student: { status: 'ACTIVE' } }, select: { student: { select: { personId: true } } } });
      personIds = rows.map((r) => r.student.personId);
    } else if (input.target === 'ALL_EMPLOYEES') {
      personIds = (await this.prisma.employee.findMany({ where: { schoolId: auth.schoolId, status: 'ACTIVE' }, select: { personId: true } })).map((e) => e.personId);
    } else {
      const subj = await this.subjects(this.prisma, auth.schoolId, input.personIds, today);
      const bad = input.personIds.filter((id) => !subj.get(id)?.active);
      if (bad.length) throw validationFailed('Kartu hanya untuk siswa dan pegawai aktif.', { personIds: ['Ada orang yang bukan siswa/pegawai aktif.'] });
      personIds = input.personIds;
    }
    personIds = [...new Set(personIds)];
    const result: IssueCardsResult = { issued: 0, reissued: 0, skipped: 0 };
    for (const personId of personIds) {
      await this.prisma.$transaction(async (tx) => {
        const active = await tx.credential.findFirst({ where: { personId, status: 'ACTIVE' }, select: { id: true } });
        if (active && !input.reissue) {
          result.skipped++;
          return;
        }
        if (active) await tx.credential.update({ where: { id: active.id }, data: { status: 'REVOKED', revokedAt: now, revokedById: auth.userId, revokeReason: 'Diganti kartu baru' } });
        const token = this.newToken();
        await tx.credential.create({ data: { schoolId: auth.schoolId, personId, tokenHash: sha256(token), tokenSealed: sealSecret(token, this.appSecret), issuedById: auth.userId } });
        if (active) result.reissued++;
        else result.issued++;
      });
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_card.issue', entityType: 'credential', requestId: meta.requestId, metadata: { target: input.target, classGroupId: input.classGroupId, people: personIds.length, ...result } });
    return result;
  }

  async revokeCard(auth: AuthContext, id: string, reason: string, meta: RequestMeta) {
    const n = await this.prisma.credential.updateMany({ where: { id, schoolId: auth.schoolId, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: new Date(), revokedById: auth.userId, revokeReason: reason } });
    if (!n.count) {
      const c = await this.prisma.credential.findFirst({ where: { id, schoolId: auth.schoolId }, select: { id: true } });
      if (!c) throw new NotFoundException('Kartu tidak ditemukan.');
      throw conflict('Kartu ini sudah tidak aktif.');
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_card.revoke', entityType: 'credential', entityId: id, requestId: meta.requestId, metadata: { reason } });
  }

  /** Kartu aktif untuk dicetak (FR-50.5). Pembukaan tercatat di audit karena berisi kode kartu. */
  async printCards(auth: AuthContext, q: { classGroupId?: string; kind?: AccessSubjectKind; personId?: string }, meta: RequestMeta, now = new Date()): Promise<PrintableCard[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz, now);
    const where: Prisma.CredentialWhereInput = { schoolId: auth.schoolId, status: 'ACTIVE' };
    if (q.personId) where.personId = q.personId;
    else if (q.classGroupId) where.person = { student: { status: 'ACTIVE', enrollments: { some: { classGroupId: q.classGroupId, ...validOn(today) } } } };
    else if (q.kind === 'EMPLOYEE') where.person = { employee: { status: 'ACTIVE' } };
    else throw validationFailed('Pilih rombel, pegawai, atau satu orang.');
    const rows = await this.prisma.credential.findMany({ where, select: { id: true, personId: true, tokenSealed: true, createdAt: true }, take: 500 });
    const subj = await this.subjects(this.prisma, auth.schoolId, rows.map((r) => r.personId), today);
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_card.print', entityType: 'credential', requestId: meta.requestId, metadata: { ...q, cards: rows.length } });
    return rows.map((r) => this.printable(r, subj.get(r.personId))).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  async myCard(auth: AuthContext, now = new Date()): Promise<MyAccessCard> {
    if (!auth.personId) return { card: null, previous: null, eligible: false };
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const subj = (await this.subjects(this.prisma, auth.schoolId, [auth.personId], todayIn(tz, now))).get(auth.personId);
    const rows = await this.prisma.credential.findMany({ where: { personId: auth.personId, schoolId: auth.schoolId }, orderBy: { createdAt: 'desc' }, take: 2 });
    const active = rows.find((r) => r.status === 'ACTIVE');
    const prev = rows.find((r) => r.status !== 'ACTIVE');
    return {
      card: active ? { ...this.printable(active, subj), status: active.status } : null,
      previous: prev && !active ? { status: prev.status, revokedAt: prev.revokedAt?.toISOString() ?? null, revokeReason: prev.revokeReason } : null,
      eligible: !!subj?.active,
    };
  }

  async reportLost(auth: AuthContext, meta: RequestMeta) {
    if (!auth.personId) throw new NotFoundException('Kartu tidak ditemukan.');
    const c = await this.prisma.credential.findFirst({ where: { personId: auth.personId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true, person: { select: { fullName: true } } } });
    if (!c) throw conflict('Anda tidak punya kartu aktif.');
    await this.prisma.credential.update({ where: { id: c.id }, data: { status: 'LOST', revokedAt: new Date(), revokedById: auth.userId, revokeReason: 'Dilaporkan hilang oleh pemilik' } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_card.lost', entityType: 'credential', entityId: c.id, requestId: meta.requestId });
    const admins = await this.duty.coordinators(this.prisma, auth.schoolId);
    await this.notifications.emit(null, { schoolId: auth.schoolId, sourceEventId: `access_card.lost:${c.id}`, eventType: 'access_card.lost' },
      admins.map((recipientId) => ({ recipientId, title: `Kartu akses hilang: ${c.person.fullName}`, body: 'Kartu sudah dicabut otomatis. Terbitkan kartu pengganti di menu Kartu akses.', link: '/security/access-cards' })));
  }

  // ───────────── Pemindaian dan event (E51) ─────────────

  async scanOptions(auth: AuthContext): Promise<AccessPointOption[]> {
    const ids = await this.scanPointIds(auth);
    const rows = await this.prisma.accessPoint.findMany({ where: { schoolId: auth.schoolId, isActive: true, ...(ids ? { id: { in: ids } } : {}) }, include: { building: { select: { id: true, name: true } } }, orderBy: { code: 'asc' } });
    return rows.map((p) => ({ id: p.id, name: p.name, code: p.code, direction: p.direction, building: p.building, opensAt: p.opensAt, closesAt: p.closesAt }));
  }

  /** Jam pelajaran pertama–terakhir (HH:MM), untuk aturan siswa keluar pada jam sekolah. */
  private async lessonHours(db: Db, schoolId: string) {
    const r = await db.lessonPeriod.aggregate({ where: { schoolId }, _min: { startTime: true }, _max: { endTime: true } });
    return r._min.startTime && r._max.endTime ? { start: r._min.startTime, end: r._max.endTime } : null;
  }

  /** Menilai satu kartu di satu titik (ADR 0015, urutan pemeriksaan). */
  private async evaluate(point: PointRow, direction: ScanDirection, code: string | null, at: Date) {
    const tz = await schoolTz(this.prisma, point.schoolId);
    const { date, time } = localParts(at, tz);
    const token = code ? normalizeCardCode(code) : '';
    const cred = token ? await this.prisma.credential.findFirst({ where: { tokenHash: sha256(token), schoolId: point.schoolId }, select: { id: true, personId: true, status: true, validTo: true } }) : null;
    const base = { credentialId: cred?.id ?? null, personId: cred?.personId ?? null, credStatus: cred?.status ?? null, subject: null as Subject | null, permit: null as { id: string; status: string; plannedTime: string } | null };
    if (!cred) return { ...base, decision: 'UNKNOWN' as AccessDecision, reason: code ? 'Kartu tidak terdaftar.' : 'Tanpa kartu.' };
    const subject = (await this.subjects(this.prisma, point.schoolId, [cred.personId], date)).get(cred.personId) ?? null;
    const withS = { ...base, subject };
    if (cred.status !== 'ACTIVE') return { ...withS, decision: 'REVOKED' as AccessDecision, reason: cred.status === 'LOST' ? 'Kartu dilaporkan hilang.' : 'Kartu sudah dicabut.' };
    if (cred.validTo && cred.validTo < at) return { ...withS, decision: 'EXPIRED' as AccessDecision, reason: 'Masa berlaku kartu habis.' };
    if (!subject?.active) return { ...withS, decision: 'REVOKED' as AccessDecision, reason: 'Pemilik kartu tidak aktif.' };
    if (time < point.opensAt || time >= point.closesAt) return { ...withS, decision: 'OUT_OF_HOURS' as AccessDecision, reason: `Titik ini buka ${point.opensAt}–${point.closesAt}.` };
    if (subject.kind === 'STUDENT' && direction === 'OUT' && subject.studentId) {
      const permit = await this.prisma.studentExitPermit.findFirst({
        where: { studentId: subject.studentId, permitDate: toDbDate(date), status: { in: ['APPROVED', 'RELEASED'] } },
        select: { id: true, status: true, plannedTime: true },
        orderBy: { createdAt: 'desc' },
      });
      if (permit?.status === 'RELEASED') return { ...withS, permit, decision: 'GRANTED' as AccessDecision, reason: 'Sudah dilepas dengan izin keluar.' };
      const hours = await this.lessonHours(this.prisma, point.schoolId);
      const inSchoolHours = !!hours && time >= hours.start && time < hours.end && (await isSchoolDay(this.prisma, point.schoolId, date));
      if (permit) return { ...withS, permit, decision: 'CHECK' as AccessDecision, reason: 'Ada izin keluar yang disetujui. Lepas siswa lewat menu Izin keluar.' };
      if (inSchoolHours) return { ...withS, decision: 'CHECK' as AccessDecision, reason: 'Tidak ada izin keluar pada jam sekolah.' };
    }
    return { ...withS, decision: 'GRANTED' as AccessDecision, reason: null };
  }

  /** Menyimpan satu event (tablet atau perangkat) lalu memeriksa anomali. */
  private async record(input: {
    point: PointRow;
    direction: ScanDirection;
    code: string | null;
    occurredAt: Date;
    receivedAt: Date;
    source: AccessEventSource;
    deviceId: string | null;
    externalEventId: string | null;
    recordedById: string | null;
  }) {
    const r = await this.evaluate(input.point, input.direction, input.code, input.occurredAt);
    const ev = await this.prisma.accessEvent.create({
      data: {
        schoolId: input.point.schoolId,
        accessPointId: input.point.id,
        buildingId: input.point.buildingId,
        deviceId: input.deviceId,
        externalEventId: input.externalEventId,
        credentialId: r.credentialId,
        personId: r.personId,
        subjectKind: r.subject?.kind ?? null,
        direction: input.direction,
        decision: r.decision,
        reason: r.reason,
        source: input.source,
        permitId: r.permit?.id ?? null,
        occurredAt: input.occurredAt,
        receivedAt: input.receivedAt,
        recordedById: input.recordedById,
      },
    });
    await this.detect(input.point, ev, r.credStatus, r.subject);
    return { eventId: ev.id, decision: r.decision, label: ACCESS_DECISION_LABELS[r.decision], reason: r.reason, subject: r.subject, permit: r.permit, occurredAt: ev.occurredAt };
  }

  async scan(auth: AuthContext, input: z.infer<typeof ScanSchema>, now = new Date()): Promise<ScanResult> {
    const point = await this.scanPoint(auth, input.accessPointId);
    this.checkDirection(point, input.direction);
    const token = normalizeCardCode(input.code);
    if (token.length < 4) throw validationFailed('Kode kartu tidak terbaca.', { code: ['Kode kartu tidak terbaca.'] });
    // Pindai ganda: kartu sama, titik dan arah sama, dalam 30 detik → event yang sudah ada.
    const cred = await this.prisma.credential.findFirst({ where: { tokenHash: sha256(token), schoolId: auth.schoolId }, select: { id: true } });
    if (cred) {
      const dup = await this.prisma.accessEvent.findFirst({
        where: { credentialId: cred.id, accessPointId: point.id, direction: input.direction, source: 'TABLET', occurredAt: { gte: new Date(now.getTime() - DUPLICATE_SCAN_SECONDS * 1000) } },
        orderBy: { occurredAt: 'desc' },
        select: { id: true },
      });
      if (dup) return { ...(await this.eventResult(auth, dup.id)), duplicate: true };
    }
    const ev = await this.record({ point, direction: input.direction, code: input.code, occurredAt: now, receivedAt: now, source: 'TABLET', deviceId: null, externalEventId: null, recordedById: auth.userId });
    return {
      eventId: ev.eventId,
      decision: ev.decision,
      label: ev.label,
      reason: ev.reason,
      duplicate: false,
      direction: input.direction,
      occurredAt: ev.occurredAt.toISOString(),
      person: ev.subject ? { name: ev.subject.name, kind: ev.subject.kind, unit: ev.subject.unit } : null,
      permit: ev.permit,
      review: null,
    };
  }

  private checkDirection(point: PointRow, direction: ScanDirection) {
    if (point.direction !== 'BOTH' && point.direction !== direction) {
      throw validationFailed(`Titik ini hanya untuk ${point.direction === 'IN' ? 'masuk' : 'keluar'}.`, { direction: ['Arah tidak sesuai titik akses.'] });
    }
  }

  private async eventResult(auth: AuthContext, id: string): Promise<ScanResult> {
    const e = await this.prisma.accessEvent.findFirstOrThrow({
      where: { id, schoolId: auth.schoolId },
      include: { review: true, permit: { select: { id: true, status: true, plannedTime: true } } },
    });
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const s = e.personId ? (await this.subjects(this.prisma, auth.schoolId, [e.personId], localParts(e.occurredAt, tz).date)).get(e.personId) : undefined;
    return {
      eventId: e.id,
      decision: e.decision,
      label: ACCESS_DECISION_LABELS[e.decision],
      reason: e.reason,
      duplicate: false,
      direction: e.direction as ScanDirection,
      occurredAt: e.occurredAt.toISOString(),
      person: s ? { name: s.name, kind: s.kind, unit: s.unit } : null,
      permit: e.permit,
      review: e.review ? { outcome: e.review.outcome, note: e.review.note } : null,
    };
  }

  async decide(auth: AuthContext, eventId: string, input: z.infer<typeof AccessDecisionSchema>, meta: RequestMeta) {
    const e = await this.prisma.accessEvent.findFirst({ where: { id: eventId, schoolId: auth.schoolId }, select: { id: true, accessPointId: true, decision: true, review: { select: { id: true } } } });
    const ids = e ? await this.scanPointIds(auth) : null;
    if (!e || (ids && !ids.includes(e.accessPointId))) throw new NotFoundException('Event tidak ditemukan.');
    if (e.decision === 'GRANTED') throw conflict('Event ini sudah boleh lewat; tidak perlu keputusan petugas.');
    if (e.review) throw conflict('Keputusan petugas untuk event ini sudah dicatat.');
    try {
      await this.prisma.accessEventDecision.create({ data: { eventId, outcome: input.outcome, note: input.note, decidedById: auth.userId } });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Keputusan petugas untuk event ini sudah dicatat.');
      throw err;
    }
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_event.decision', entityType: 'access_event', entityId: eventId, requestId: meta.requestId, metadata: { outcome: input.outcome } });
    return this.eventResult(auth, eventId);
  }

  async manual(auth: AuthContext, input: z.infer<typeof ManualAccessSchema>, meta: RequestMeta, now = new Date()) {
    const point = await this.scanPoint(auth, input.accessPointId);
    this.checkDirection(point, input.direction);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const s = (await this.subjects(this.prisma, auth.schoolId, [input.personId], todayIn(tz, now))).get(input.personId);
    if (!s?.active) throw validationFailed('Pilih siswa atau pegawai aktif.', { personId: ['Pilih siswa atau pegawai aktif.'] });
    const ev = await this.prisma.accessEvent.create({
      data: {
        schoolId: auth.schoolId,
        accessPointId: point.id,
        buildingId: point.buildingId,
        personId: s.personId,
        subjectKind: s.kind,
        direction: input.direction,
        decision: 'GRANTED',
        reason: `Manual: ${input.reason}`,
        source: 'MANUAL',
        occurredAt: now,
        receivedAt: now,
        recordedById: auth.userId,
      },
    });
    await this.detect(point, ev, null, s);
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_event.manual', entityType: 'access_event', entityId: ev.id, requestId: meta.requestId, metadata: { accessPointId: point.id, direction: input.direction } });
    return { id: ev.id };
  }

  /** Pencarian orang untuk catat manual: siswa dan pegawai aktif. */
  async personOptions(auth: AuthContext, q: string, now = new Date()): Promise<PersonPick[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const rows = await this.prisma.person.findMany({
      where: { schoolId: auth.schoolId, fullName: { contains: q, mode: 'insensitive' }, OR: [{ student: { status: 'ACTIVE' } }, { employee: { status: 'ACTIVE' } }] },
      select: { id: true },
      orderBy: { fullName: 'asc' },
      take: 10,
    });
    const subj = await this.subjects(this.prisma, auth.schoolId, rows.map((r) => r.id), todayIn(tz, now));
    return rows.map((r) => subj.get(r.id)).filter((s): s is Subject => !!s && s.active).map((s) => ({ personId: s.personId, name: s.name, kind: s.kind, unit: s.unit }));
  }

  // ───────────── Anomali (E52) ─────────────

  private async anomaly(schoolId: string, a: { kind: AccessAnomalyRow['kind']; accessPointId?: string | null; buildingId?: string | null; deviceId?: string | null; eventId?: string | null; detail: string; dedupeKey: string }) {
    await this.prisma.accessAnomaly.createMany({ data: [{ schoolId, ...a }], skipDuplicates: true });
  }

  private async detect(point: PointRow, ev: { id: string; personId: string | null; credentialId: string | null; decision: AccessDecision; direction: AccessDirection; occurredAt: Date; receivedAt: Date }, credStatus: string | null, subject: Subject | null) {
    const s = point.schoolId;
    const who = subject?.name ?? 'Kartu tidak dikenal';
    const where = { accessPointId: point.id, buildingId: point.buildingId, eventId: ev.id };
    if (ev.receivedAt.getTime() - ev.occurredAt.getTime() > LATE_SYNC_MS) {
      const mins = Math.round((ev.receivedAt.getTime() - ev.occurredAt.getTime()) / 60_000);
      await this.anomaly(s, { kind: 'LATE_SYNC', ...where, detail: `Event ${point.code} diterima ${mins} menit setelah kejadian.`, dedupeKey: `ls:${ev.id}` });
    }
    if (credStatus === 'LOST' || credStatus === 'REVOKED') {
      await this.anomaly(s, { kind: 'REVOKED_USED', ...where, detail: `Kartu ${credStatus === 'LOST' ? 'hilang' : 'dicabut'} milik ${who} dipakai di ${point.code}.`, dedupeKey: `ru:${ev.id}` });
    }
    if (ev.decision !== 'GRANTED' && ev.credentialId) {
      const since = new Date(ev.occurredAt.getTime() - DENIAL_WINDOW_MS);
      const n = await this.prisma.accessEvent.count({ where: { credentialId: ev.credentialId, decision: { not: 'GRANTED' }, occurredAt: { gte: since, lte: ev.occurredAt } } });
      if (n >= 3) {
        const bucket = Math.floor(ev.occurredAt.getTime() / DENIAL_WINDOW_MS);
        await this.anomaly(s, { kind: 'REPEATED_DENIAL', ...where, detail: `Kartu ${who} tidak lolos ${n} kali dalam 10 menit (terakhir di ${point.code}).`, dedupeKey: `rd:${ev.credentialId}:${bucket}` });
      }
    }
    if (ev.direction === 'OUT' && ev.decision === 'GRANTED' && ev.personId) {
      const tz = await schoolTz(this.prisma, s);
      const date = localParts(ev.occurredAt, tz).date;
      const start = atTimeIn(date, '00:00', tz);
      const entered = await this.prisma.accessEvent.findFirst({
        where: { personId: ev.personId, schoolId: s, direction: 'IN', occurredAt: { gte: start, lt: ev.occurredAt }, OR: [{ decision: 'GRANTED' }, { review: { outcome: 'ALLOWED' } }] },
        select: { id: true },
      });
      if (!entered) await this.anomaly(s, { kind: 'EXIT_WITHOUT_ENTRY', ...where, detail: `${who} keluar di ${point.code} tanpa catatan masuk hari ini.`, dedupeKey: `ewe:${ev.personId}:${date}` });
    }
  }

  async anomalies(auth: AuthContext, q: z.infer<typeof AnomalyQuerySchema>) {
    const ids = await this.readPointIds(auth);
    const where: Prisma.AccessAnomalyWhereInput = {
      schoolId: auth.schoolId,
      resolvedAt: q.status === 'OPEN' ? null : { not: null },
      ...(ids ? { accessPointId: { in: ids } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.accessAnomaly.count({ where }),
      this.prisma.accessAnomaly.findMany({ where, orderBy: { detectedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const [points, devices, buildings, users] = await Promise.all([
      this.prisma.accessPoint.findMany({ where: { id: { in: rows.map((r) => r.accessPointId).filter((x): x is string => !!x) } }, select: { id: true, code: true, name: true } }),
      this.prisma.accessDevice.findMany({ where: { id: { in: rows.map((r) => r.deviceId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
      this.prisma.building.findMany({ where: { id: { in: rows.map((r) => r.buildingId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.resolvedById).filter((x): x is string => !!x) } }, select: USER_NAME_SELECT }),
    ]);
    const pm = new Map(points.map((p) => [p.id, p]));
    const dm = new Map(devices.map((d) => [d.id, d.name]));
    const bm = new Map(buildings.map((b) => [b.id, b.name]));
    const um = new Map(users.map((u) => [u.id, userName(u)]));
    const items: AccessAnomalyRow[] = rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      detail: r.detail,
      detectedAt: r.detectedAt.toISOString(),
      accessPoint: r.accessPointId ? (pm.get(r.accessPointId) ?? null) : null,
      building: r.buildingId ? (bm.get(r.buildingId) ?? null) : null,
      device: r.deviceId ? (dm.get(r.deviceId) ?? null) : null,
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
      resolvedBy: r.resolvedById ? (um.get(r.resolvedById) ?? null) : null,
      resolveNote: r.resolveNote,
    }));
    return { items, page: q.page, pageSize: q.pageSize, total };
  }

  async resolveAnomaly(auth: AuthContext, id: string, note: string, meta: RequestMeta) {
    const a = await this.prisma.accessAnomaly.findFirst({ where: { id, schoolId: auth.schoolId }, select: { accessPointId: true, resolvedAt: true, kind: true } });
    const ids = a ? await this.readPointIds(auth) : null;
    if (!a || (ids && (!a.accessPointId || !ids.includes(a.accessPointId)))) throw new NotFoundException('Anomali tidak ditemukan.');
    if (a.resolvedAt) throw conflict('Anomali ini sudah ditandai selesai.');
    await this.prisma.accessAnomaly.update({ where: { id }, data: { resolvedAt: new Date(), resolvedById: auth.userId, resolveNote: note } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'access_anomaly.resolve', entityType: 'access_anomaly', entityId: id, requestId: meta.requestId, metadata: { kind: a.kind, label: ACCESS_ANOMALY_KIND_LABELS[a.kind] } });
  }

  // ───────────── Log gerbang dan perkiraan di dalam kampus (E52) ─────────────

  async events(auth: AuthContext, q: z.infer<typeof AccessLogQuerySchema>, now = new Date()) {
    const ids = await this.readPointIds(auth);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const date = q.date ?? todayIn(tz, now);
    const where: Prisma.AccessEventWhereInput = {
      schoolId: auth.schoolId,
      occurredAt: { gte: atTimeIn(date, '00:00', tz), lt: atTimeIn(addDays(date, 1), '00:00', tz) },
      ...(q.buildingId ? { buildingId: q.buildingId } : {}),
      ...(q.direction ? { direction: q.direction } : {}),
      ...(q.decision ? { decision: q.decision } : {}),
      ...(q.source ? { source: q.source } : {}),
      ...(q.q ? { person: { fullName: { contains: q.q, mode: 'insensitive' } } } : {}),
    };
    if (ids && q.accessPointId && !ids.includes(q.accessPointId)) return { items: [], page: q.page, pageSize: q.pageSize, total: 0, date };
    if (q.accessPointId) where.accessPointId = q.accessPointId;
    else if (ids) where.accessPointId = { in: ids };
    const [total, rows] = await Promise.all([
      this.prisma.accessEvent.count({ where }),
      this.prisma.accessEvent.findMany({
        where,
        include: { accessPoint: { select: { id: true, code: true, name: true, building: { select: { name: true } } } }, review: true },
        orderBy: { occurredAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    const subj = await this.subjects(this.prisma, auth.schoolId, [...new Set(rows.map((r) => r.personId).filter((x): x is string => !!x))], date);
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.review?.decidedById).filter((x): x is string => !!x) } }, select: USER_NAME_SELECT });
    const um = new Map(users.map((u) => [u.id, userName(u)]));
    const items: AccessEventRow[] = rows.map((r) => {
      const s = r.personId ? subj.get(r.personId) : undefined;
      return {
        id: r.id,
        occurredAt: r.occurredAt.toISOString(),
        receivedAt: r.receivedAt.toISOString(),
        accessPoint: { id: r.accessPoint.id, code: r.accessPoint.code, name: r.accessPoint.name },
        building: r.accessPoint.building.name,
        direction: r.direction as ScanDirection,
        decision: r.decision,
        reason: r.reason,
        source: r.source,
        person: s ? { name: s.name, kind: s.kind, unit: s.unit } : null,
        anonymized: !!r.anonymizedAt,
        review: r.review ? { outcome: r.review.outcome, note: r.review.note, by: um.get(r.review.decidedById) ?? '', at: r.review.decidedAt.toISOString() } : null,
      };
    });
    return { items, page: q.page, pageSize: q.pageSize, total, date };
  }

  async occupancy(auth: AuthContext, now = new Date()): Promise<OccupancyView> {
    const ids = await this.readPointIds(auth);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const date = todayIn(tz, now);
    const start = atTimeIn(date, '00:00', tz);
    const pointWhere: Prisma.AccessPointWhereInput = { schoolId: auth.schoolId, ...(ids ? { id: { in: ids } } : {}) };
    const points = await this.prisma.accessPoint.findMany({ where: pointWhere, select: { id: true, buildingId: true, isActive: true, postId: true, devices: { where: { isActive: true }, select: { lastSeenAt: true } } } });
    const buildingIds = [...new Set(points.map((p) => p.buildingId))];
    const [buildings, events] = await Promise.all([
      this.prisma.building.findMany({ where: { id: { in: buildingIds } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.accessEvent.findMany({
        where: { schoolId: auth.schoolId, buildingId: { in: buildingIds }, occurredAt: { gte: start, lte: now }, personId: { not: null }, OR: [{ decision: 'GRANTED' }, { review: { outcome: 'ALLOWED' } }] },
        select: { buildingId: true, personId: true, subjectKind: true, direction: true, occurredAt: true },
        orderBy: { occurredAt: 'asc' },
      }),
    ]);
    const last = new Map<string, { dir: string; kind: string | null }>();
    const lastAt = new Map<string, Date>();
    for (const e of events) {
      last.set(`${e.buildingId}|${e.personId}`, { dir: e.direction, kind: e.subjectKind });
      lastAt.set(e.buildingId, e.occurredAt);
    }
    return {
      date,
      generatedAt: now.toISOString(),
      buildings: buildings.map((b) => {
        const inside = [...last.entries()].filter(([k, v]) => k.startsWith(`${b.id}|`) && v.dir === 'IN');
        const bp = points.filter((p) => p.buildingId === b.id && p.isActive);
        return {
          id: b.id,
          name: b.name,
          students: inside.filter(([, v]) => v.kind === 'STUDENT').length,
          employees: inside.filter(([, v]) => v.kind === 'EMPLOYEE').length,
          lastEventAt: lastAt.get(b.id)?.toISOString() ?? null,
          offlineDevices: bp.flatMap((p) => p.devices).filter((d) => !d.lastSeenAt || now.getTime() - d.lastSeenAt.getTime() >= ONLINE_MS).length,
          pointsWithoutReader: bp.filter((p) => !p.devices.length && !p.postId).length,
        };
      }),
    };
  }

  async summary(auth: AuthContext, now = new Date()): Promise<AccessSummary> {
    const ids = await this.readPointIds(auth);
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const start = atTimeIn(todayIn(tz, now), '00:00', tz);
    const pointFilter = ids ? { accessPointId: { in: ids } } : {};
    const [openAnomalies, devices, eventsToday, deniedToday] = await Promise.all([
      this.prisma.accessAnomaly.count({ where: { schoolId: auth.schoolId, resolvedAt: null, ...pointFilter } }),
      this.prisma.accessDevice.findMany({ where: { schoolId: auth.schoolId, isActive: true, accessPoint: { isActive: true }, ...pointFilter }, select: { lastSeenAt: true } }),
      this.prisma.accessEvent.count({ where: { schoolId: auth.schoolId, occurredAt: { gte: start }, ...pointFilter } }),
      this.prisma.accessEvent.count({ where: { schoolId: auth.schoolId, occurredAt: { gte: start }, decision: { not: 'GRANTED' }, ...pointFilter } }),
    ]);
    const offlineDevices = devices.filter((d) => !d.lastSeenAt || now.getTime() - d.lastSeenAt.getTime() >= ONLINE_MS).length;
    return { openAnomalies, offlineDevices, eventsToday, deniedToday };
  }

  // ───────────── Job: pencabutan otomatis dan retensi ─────────────

  async sweep(schoolId: string, now = new Date()) {
    const inactive = await this.prisma.credential.findMany({
      where: { schoolId, status: 'ACTIVE', person: { NOT: { OR: [{ student: { status: 'ACTIVE' } }, { employee: { status: 'ACTIVE' } }] } } },
      select: { id: true },
    });
    if (inactive.length) {
      await this.prisma.credential.updateMany({ where: { id: { in: inactive.map((c) => c.id) }, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: now, revokeReason: 'Pemilik tidak aktif' } });
    }
    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
    const anonymized = await this.prisma.accessEvent.updateMany({ where: { schoolId, anonymizedAt: null, occurredAt: { lt: cutoff } }, data: { personId: null, credentialId: null, anonymizedAt: now } });
    return { cardsRevokedInactive: inactive.length, accessEventsAnonymized: anonymized.count };
  }
}
