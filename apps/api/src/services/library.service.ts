import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  BookCopySchema,
  BorrowerKind,
  BorrowerOption,
  CatalogItemDetail,
  CatalogItemSchema,
  CatalogItemView,
  CatalogPage,
  CheckoutSchema,
  LibraryPolicySchema,
  LibraryPolicyView,
  LoanFilter,
  LoanView,
  MyLibrary,
  ReservationStatus,
  ReservationView,
  ReturnLoanSchema,
  SettleFineSchema,
  UpdateCopySchema,
} from '@smart-school/contracts';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { conflict, validationFailed } from '../common/api-exception.filter.js';
import { fromDbDate, longDate, toDbDate } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { addDays, localParts, todayIn } from '../common/school-time.js';
import type { Prisma } from '../generated/prisma/client.js';
import { NotificationsService } from '../communications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { digitalView, visibleAudiences } from './digital-library.service.js';
import { daysBetween, type Db, isUniqueViolation, schoolTz } from './service-helpers.js';

/** Kebijakan awal bila sekolah belum mengatur (ADR 0007). */
export const DEFAULT_LIBRARY_POLICY: Record<BorrowerKind, Omit<LibraryPolicyView, 'borrowerKind'>> = {
  STUDENT: { maxLoans: 3, loanDays: 7, maxRenewals: 1, finePerDay: 500 },
  EMPLOYEE: { maxLoans: 5, loanDays: 14, maxRenewals: 1, finePerDay: 0 },
};

const PAGE_SIZE = 20;
/** Lama eksemplar disimpan untuk reservasi yang siap diambil (hari). */
export const HOLD_DAYS = 3;
/** Batas reservasi aktif per peminjam. */
export const MAX_RESERVATIONS = 3;

const RESERVATION_INCLUDE = {
  catalogItem: { select: { id: true, title: true } },
  borrower: { select: { id: true, fullName: true, student: { select: { nis: true } }, employee: { select: { employeeNumber: true } } } },
  copy: { select: { id: true, barcode: true } },
} satisfies Prisma.ReservationRequestInclude;
type ReservationRow = Prisma.ReservationRequestGetPayload<{ include: typeof RESERVATION_INCLUDE }>;

const LOAN_INCLUDE = {
  copy: { select: { id: true, barcode: true, catalogItem: { select: { id: true, title: true } } } },
  borrower: { select: { id: true, fullName: true, student: { select: { nis: true } }, employee: { select: { employeeNumber: true } } } },
  fine: true,
} satisfies Prisma.LoanInclude;
type LoanRow = Prisma.LoanGetPayload<{ include: typeof LOAN_INCLUDE }>;

/**
 * Perpustakaan (PRD R3 E21, ADR 0007): katalog, eksemplar, sirkulasi, denda.
 * Satu pinjaman aktif per eksemplar dijaga indeks unik parsial; kuota peminjam dijaga kunci baris orang.
 */
@Injectable()
export class LibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private isManager(auth: AuthContext) {
    return auth.permissions.has('library:manage');
  }

  // ───────────── Reservasi (antrean per judul) ─────────────

  private reservationView(r: ReservationRow, position: number | null): ReservationView {
    return {
      id: r.id,
      item: { id: r.catalogItem.id, title: r.catalogItem.title },
      borrower: {
        personId: r.borrower.id, fullName: r.borrower.fullName, kind: r.borrowerKind,
        identifier: r.borrowerKind === 'STUDENT' ? (r.borrower.student?.nis ?? '') : (r.borrower.employee?.employeeNumber ?? ''),
      },
      status: r.status as ReservationStatus,
      queuedAt: r.queuedAt.toISOString(),
      position,
      copy: r.copy,
      holdUntil: r.holdUntil ? fromDbDate(r.holdUntil) : null,
    };
  }

  /** Urutan antrean reservasi menunggu per judul. */
  private async positions(itemIds: string[]) {
    const waiting = await this.prisma.reservationRequest.findMany({ where: { catalogItemId: { in: itemIds }, status: 'WAITING' }, orderBy: { queuedAt: 'asc' }, select: { id: true, catalogItemId: true } });
    const pos = new Map<string, number>();
    const count = new Map<string, number>();
    for (const w of waiting) {
      const n = (count.get(w.catalogItemId) ?? 0) + 1;
      count.set(w.catalogItemId, n);
      pos.set(w.id, n);
    }
    return pos;
  }

  /** Menyimpan eksemplar yang baru tersedia untuk antrean terdepan judul itu. Mengembalikan true bila ada yang menerima. */
  private async assignNext(db: Db, schoolId: string, catalogItemId: string, copyId: string, today: string) {
    const next = await db.reservationRequest.findFirst({
      where: { catalogItemId, status: 'WAITING' },
      orderBy: { queuedAt: 'asc' },
      include: { catalogItem: { select: { title: true } }, borrower: { select: { user: { select: { id: true } } } } },
    });
    if (!next) return false;
    const holdUntil = addDays(today, HOLD_DAYS);
    await db.reservationRequest.update({ where: { id: next.id }, data: { status: 'READY', copyId, readyAt: new Date(), holdUntil: toDbDate(holdUntil) } });
    const uid = next.borrower.user?.id;
    if (uid) {
      await this.notifications.emit(db, { schoolId, sourceEventId: `library.reservation_ready:${next.id}:${copyId}`, eventType: 'library.reservation_ready' }, [
        { recipientId: uid, title: 'Buku pesanan siap diambil', body: `"${next.catalogItem.title}" disimpan untuk Anda sampai ${longDate(holdUntil)}.`, link: '/library/my' },
      ]);
    }
    return true;
  }

  /** Reservasi siap diambil yang lewat batas menjadi kedaluwarsa; eksemplarnya diberikan ke antrean berikutnya. Aman diulang. */
  async processHolds(schoolId: string) {
    const today = todayIn(await schoolTz(this.prisma, schoolId));
    const due = await this.prisma.reservationRequest.findMany({ where: { schoolId, status: 'READY', holdUntil: { lt: toDbDate(today) } }, select: { id: true, catalogItemId: true, copyId: true } });
    for (const r of due) {
      await this.prisma.$transaction(async (tx) => {
        const n = await tx.reservationRequest.updateMany({ where: { id: r.id, status: 'READY' }, data: { status: 'EXPIRED', closedAt: new Date() } });
        if (n.count && r.copyId) await this.assignNext(tx, schoolId, r.catalogItemId, r.copyId, today);
      });
    }
    return due.length;
  }

  async reserve(auth: AuthContext, itemId: string, borrowerPersonId: string | undefined, meta: RequestMeta) {
    if (borrowerPersonId && !this.isManager(auth)) throw new ForbiddenException('Hanya pustakawan yang memesankan untuk orang lain.');
    const personId = borrowerPersonId ?? auth.personId;
    if (!personId) throw new ForbiddenException('Akun ini tidak terhubung ke data siswa/pegawai.');
    const b = await this.borrowerOf(this.prisma, auth.schoolId, personId);
    if (!b) throw validationFailed('Reservasi hanya untuk siswa atau pegawai aktif.');
    const item = await this.prisma.catalogItem.findFirst({ where: { id: itemId, schoolId: auth.schoolId, status: 'ACTIVE' }, select: { id: true } });
    if (!item) throw new NotFoundException('Judul tidak ditemukan.');
    await this.processHolds(auth.schoolId);
    const counts = (await this.withCounts([{ ...(await this.prisma.catalogItem.findUniqueOrThrow({ where: { id: itemId }, select: { id: true, title: true, author: true, publisher: true, publishedYear: true, isbn: true, category: true, status: true } })) }]))[0]!;
    if (!counts.copies) throw validationFailed('Judul ini belum punya eksemplar.');
    if (counts.available > 0) throw validationFailed('Masih ada eksemplar tersedia; pinjam langsung di meja perpustakaan.');
    if (await this.prisma.loan.findFirst({ where: { borrowerPersonId: personId, returnedAt: null, copy: { catalogItemId: itemId } }, select: { id: true } })) throw validationFailed('Peminjam sedang meminjam judul ini.');
    const active = await this.prisma.reservationRequest.count({ where: { borrowerPersonId: personId, status: { in: ['WAITING', 'READY'] } } });
    if (active >= MAX_RESERVATIONS) throw validationFailed(`Batas reservasi aktif ${MAX_RESERVATIONS} judul sudah tercapai.`);
    try {
      const r = await this.prisma.reservationRequest.create({ data: { schoolId: auth.schoolId, catalogItemId: itemId, borrowerPersonId: personId, borrowerKind: b.kind } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.reserve', entityType: 'reservation', entityId: r.id, requestId: meta.requestId, metadata: { itemId, borrowerPersonId: personId } });
      return { id: r.id, position: (await this.positions([itemId])).get(r.id) ?? null };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Sudah ada reservasi aktif untuk judul ini.');
      throw err;
    }
  }

  async cancelReservation(auth: AuthContext, id: string, meta: RequestMeta) {
    const r = await this.prisma.reservationRequest.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!r || (r.borrowerPersonId !== auth.personId && !this.isManager(auth))) throw new NotFoundException('Reservasi tidak ditemukan.');
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.reservationRequest.updateMany({ where: { id, status: { in: ['WAITING', 'READY'] } }, data: { status: 'CANCELLED', closedAt: new Date() } });
      if (!n.count) throw conflict('Reservasi sudah tidak aktif.');
      if (r.status === 'READY' && r.copyId) await this.assignNext(tx, auth.schoolId, r.catalogItemId, r.copyId, today);
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.reservation_cancel', entityType: 'reservation', entityId: id, requestId: meta.requestId }, tx);
    });
  }

  /** Reservasi aktif semua peminjam (pustakawan). */
  async reservations(auth: AuthContext): Promise<ReservationView[]> {
    await this.processHolds(auth.schoolId);
    const rows = await this.prisma.reservationRequest.findMany({ where: { schoolId: auth.schoolId, status: { in: ['WAITING', 'READY'] } }, include: RESERVATION_INCLUDE, orderBy: [{ status: 'desc' }, { queuedAt: 'asc' }] });
    const pos = await this.positions([...new Set(rows.map((r) => r.catalogItemId))]);
    return rows.map((r) => this.reservationView(r, pos.get(r.id) ?? null));
  }

  // ───────────── Kebijakan (FR-21.2) ─────────────

  private async policyFor(db: Db, schoolId: string, kind: BorrowerKind): Promise<LibraryPolicyView> {
    const row = await db.libraryPolicy.findUnique({ where: { schoolId_borrowerKind: { schoolId, borrowerKind: kind } } });
    return row
      ? { borrowerKind: kind, maxLoans: row.maxLoans, loanDays: row.loanDays, maxRenewals: row.maxRenewals, finePerDay: row.finePerDay }
      : { borrowerKind: kind, ...DEFAULT_LIBRARY_POLICY[kind] };
  }

  async policies(auth: AuthContext): Promise<LibraryPolicyView[]> {
    return Promise.all((['STUDENT', 'EMPLOYEE'] as const).map((k) => this.policyFor(this.prisma, auth.schoolId, k)));
  }

  async savePolicy(auth: AuthContext, input: z.infer<typeof LibraryPolicySchema>, meta: RequestMeta) {
    const { borrowerKind, ...values } = input;
    await this.prisma.libraryPolicy.upsert({
      where: { schoolId_borrowerKind: { schoolId: auth.schoolId, borrowerKind } },
      create: { schoolId: auth.schoolId, borrowerKind, ...values, updatedById: auth.userId },
      update: { ...values, updatedById: auth.userId },
    });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.policy_update', entityType: 'library_policy', requestId: meta.requestId, metadata: input });
  }

  // ───────────── Katalog dan eksemplar (FR-21.1, FR-21.6) ─────────────

  private async withCounts(items: { id: string; title: string; author: string | null; publisher: string | null; publishedYear: number | null; isbn: string | null; category: string | null; status: 'ACTIVE' | 'WITHDRAWN' }[]): Promise<CatalogItemView[]> {
    const copies = await this.prisma.bookCopy.findMany({
      where: { catalogItemId: { in: items.map((i) => i.id) }, status: 'AVAILABLE', condition: { not: 'LOST' } },
      select: { catalogItemId: true, loans: { where: { returnedAt: null }, select: { id: true }, take: 1 }, holds: { where: { status: 'READY' }, select: { id: true }, take: 1 } },
    });
    return items.map((i) => {
      const mine = copies.filter((c) => c.catalogItemId === i.id);
      return { ...i, copies: mine.length, available: mine.filter((c) => !c.loans.length && !c.holds.length).length };
    });
  }

  async catalog(auth: AuthContext, q: { q?: string; page: number }): Promise<CatalogPage> {
    const where: Prisma.CatalogItemWhereInput = {
      schoolId: auth.schoolId,
      ...(this.isManager(auth) ? {} : { status: 'ACTIVE' }),
      ...(q.q
        ? { OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { author: { contains: q.q, mode: 'insensitive' } }, { isbn: { contains: q.q.replace(/[\s-]/g, '') } }, { category: { contains: q.q, mode: 'insensitive' } }] }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.catalogItem.count({ where }),
      this.prisma.catalogItem.findMany({
        where,
        orderBy: [{ title: 'asc' }],
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: { id: true, title: true, author: true, publisher: true, publishedYear: true, isbn: true, category: true, status: true },
      }),
    ]);
    return { items: await this.withCounts(rows), page: q.page, total, pageSize: PAGE_SIZE };
  }

  async item(auth: AuthContext, id: string): Promise<CatalogItemDetail> {
    const row = await this.prisma.catalogItem.findFirst({
      where: { id, schoolId: auth.schoolId, ...(this.isManager(auth) ? {} : { status: 'ACTIVE' }) },
      select: { id: true, title: true, author: true, publisher: true, publishedYear: true, isbn: true, category: true, status: true },
    });
    if (!row) throw new NotFoundException('Judul tidak ditemukan.');
    const manager = this.isManager(auth);
    const copies = await this.prisma.bookCopy.findMany({
      where: { catalogItemId: id, ...(manager ? {} : { status: 'AVAILABLE' }) },
      orderBy: { barcode: 'asc' },
      include: {
        loans: { where: { returnedAt: null }, select: { id: true, dueOn: true, borrower: { select: { fullName: true } } }, take: 1 },
        holds: { where: { status: 'READY' }, select: { holdUntil: true, borrower: { select: { fullName: true } } }, take: 1 },
      },
    });
    const sameIsbn = row.isbn
      ? await this.prisma.catalogItem.findMany({ where: { schoolId: auth.schoolId, isbn: row.isbn, id: { not: id } }, select: { id: true, title: true } })
      : [];
    const itemView = (await this.withCounts([row]))[0]!;
    const [queue, mineRow, borrower, digital] = await Promise.all([
      this.prisma.reservationRequest.count({ where: { catalogItemId: id, status: 'WAITING' } }),
      auth.personId ? this.prisma.reservationRequest.findFirst({ where: { catalogItemId: id, borrowerPersonId: auth.personId, status: { in: ['WAITING', 'READY'] } }, include: RESERVATION_INCLUDE }) : Promise.resolve(null),
      auth.personId ? this.borrowerOf(this.prisma, auth.schoolId, auth.personId) : Promise.resolve(null),
      this.prisma.digitalResource.findMany({
        where: { catalogItemId: id, schoolId: auth.schoolId, ...(manager ? {} : { isActive: true, audience: { in: visibleAudiences(auth) } }) },
        include: { catalogItem: { select: { id: true, title: true } } },
        orderBy: { title: 'asc' },
      }),
    ]);
    const borrowing = auth.personId ? await this.prisma.loan.count({ where: { borrowerPersonId: auth.personId, returnedAt: null, copy: { catalogItemId: id } } }) : 0;
    const pos = mineRow ? await this.positions([id]) : new Map<string, number>();
    return {
      item: itemView,
      copies: copies.map((c) => {
        const loan = c.loans[0];
        const hold = c.holds[0];
        return {
          id: c.id, barcode: c.barcode, location: c.location, condition: c.condition, status: c.status,
          onLoan: loan && manager ? { loanId: loan.id, borrower: loan.borrower.fullName, dueOn: fromDbDate(loan.dueOn) } : null,
          heldFor: hold?.holdUntil ? { name: manager ? hold.borrower.fullName : null, until: fromDbDate(hold.holdUntil) } : null,
          lendable: c.status === 'AVAILABLE' && c.condition !== 'LOST' && !loan && !hold,
        };
      }),
      sameIsbn,
      queue,
      myReservation: mineRow ? this.reservationView(mineRow, pos.get(mineRow.id) ?? null) : null,
      canReserve: !!borrower && !mineRow && !borrowing && row.status === 'ACTIVE' && itemView.copies > 0 && itemView.available === 0,
      digital: digital.map(digitalView),
    };
  }

  async createItem(auth: AuthContext, input: z.infer<typeof CatalogItemSchema>, meta: RequestMeta) {
    const row = await this.prisma.catalogItem.create({ data: { schoolId: auth.schoolId, ...input, createdById: auth.userId } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.item_create', entityType: 'catalog_item', entityId: row.id, requestId: meta.requestId, metadata: { title: input.title, isbn: input.isbn } });
    const dup = input.isbn ? await this.prisma.catalogItem.count({ where: { schoolId: auth.schoolId, isbn: input.isbn, id: { not: row.id } } }) : 0;
    return { id: row.id, duplicateIsbn: dup > 0 };
  }

  async updateItem(auth: AuthContext, id: string, input: z.infer<typeof CatalogItemSchema>, meta: RequestMeta) {
    const n = await this.prisma.catalogItem.updateMany({ where: { id, schoolId: auth.schoolId }, data: input });
    if (!n.count) throw new NotFoundException('Judul tidak ditemukan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.item_update', entityType: 'catalog_item', entityId: id, requestId: meta.requestId, metadata: input });
  }

  /** Menarik/mengaktifkan judul. Judul tidak dihapus karena riwayat pinjam harus tetap ada. */
  async setItemStatus(auth: AuthContext, id: string, status: 'ACTIVE' | 'WITHDRAWN', meta: RequestMeta) {
    const item = await this.prisma.catalogItem.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!item) throw new NotFoundException('Judul tidak ditemukan.');
    if (status === 'WITHDRAWN' && (await this.prisma.loan.count({ where: { copy: { catalogItemId: id }, returnedAt: null } }))) throw conflict('Masih ada eksemplar yang dipinjam.');
    await this.prisma.catalogItem.update({ where: { id }, data: { status } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.item_status', entityType: 'catalog_item', entityId: id, requestId: meta.requestId, metadata: { status } });
  }

  async addCopy(auth: AuthContext, itemId: string, input: z.infer<typeof BookCopySchema>, meta: RequestMeta) {
    if (!(await this.prisma.catalogItem.findFirst({ where: { id: itemId, schoolId: auth.schoolId } }))) throw new NotFoundException('Judul tidak ditemukan.');
    try {
      const row = await this.prisma.bookCopy.create({ data: { schoolId: auth.schoolId, catalogItemId: itemId, barcode: input.barcode, location: input.location } });
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.copy_create', entityType: 'book_copy', entityId: row.id, requestId: meta.requestId, metadata: input });
      return { id: row.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Barcode sudah dipakai eksemplar lain.', { barcode: ['Barcode sudah ada.'] });
      throw err;
    }
  }

  async updateCopy(auth: AuthContext, copyId: string, input: z.infer<typeof UpdateCopySchema>, meta: RequestMeta) {
    const copy = await this.prisma.bookCopy.findFirst({ where: { id: copyId, schoolId: auth.schoolId }, include: { loans: { where: { returnedAt: null }, select: { id: true } } } });
    if (!copy) throw new NotFoundException('Eksemplar tidak ditemukan.');
    if (input.status === 'WITHDRAWN' && copy.loans.length) throw conflict('Eksemplar sedang dipinjam. Kembalikan dulu.');
    await this.prisma.bookCopy.update({ where: { id: copyId }, data: { condition: input.condition, status: input.status, location: input.location === undefined ? undefined : input.location } });
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.copy_update', entityType: 'book_copy', entityId: copyId, requestId: meta.requestId, metadata: input });
  }

  // ───────────── Peminjam (FR-21.3) ─────────────

  private async borrowerOf(db: Db, schoolId: string, personId: string) {
    const p = await db.person.findFirst({
      where: { id: personId, schoolId },
      select: { id: true, fullName: true, student: { select: { nis: true, status: true } }, employee: { select: { employeeNumber: true, status: true } } },
    });
    if (!p) return null;
    if (p.student?.status === 'ACTIVE') return { person: p, kind: 'STUDENT' as const, identifier: p.student.nis };
    if (p.employee?.status === 'ACTIVE') return { person: p, kind: 'EMPLOYEE' as const, identifier: p.employee.employeeNumber };
    return null;
  }

  async borrowers(auth: AuthContext, q: string): Promise<BorrowerOption[]> {
    const name = { fullName: { contains: q, mode: 'insensitive' as const } };
    const [students, employees] = await Promise.all([
      this.prisma.student.findMany({
        where: { schoolId: auth.schoolId, status: 'ACTIVE', OR: [{ person: name }, { nis: { contains: q } }] },
        select: { nis: true, person: { select: { id: true, fullName: true } } },
        take: 10,
        orderBy: { person: { fullName: 'asc' } },
      }),
      this.prisma.employee.findMany({
        where: { schoolId: auth.schoolId, status: 'ACTIVE', OR: [{ person: name }, { employeeNumber: { contains: q, mode: 'insensitive' } }] },
        select: { employeeNumber: true, person: { select: { id: true, fullName: true } } },
        take: 10,
        orderBy: { person: { fullName: 'asc' } },
      }),
    ]);
    const all = [
      ...students.map((s) => ({ personId: s.person.id, fullName: s.person.fullName, kind: 'STUDENT' as const, identifier: s.nis })),
      ...employees.map((e) => ({ personId: e.person.id, fullName: e.person.fullName, kind: 'EMPLOYEE' as const, identifier: e.employeeNumber })),
    ];
    const counts = await this.prisma.loan.groupBy({ by: ['borrowerPersonId'], where: { borrowerPersonId: { in: all.map((a) => a.personId) }, returnedAt: null }, _count: { _all: true } });
    const policies = Object.fromEntries((await this.policies(auth)).map((p) => [p.borrowerKind, p]));
    return all.map((a) => ({ ...a, activeLoans: counts.find((c) => c.borrowerPersonId === a.personId)?._count._all ?? 0, maxLoans: policies[a.kind]!.maxLoans }));
  }

  // ───────────── Sirkulasi (FR-21.3–21.5) ─────────────

  private loanView(r: LoanRow, today: string, tz: string): LoanView {
    const due = fromDbDate(r.dueOn);
    const end = r.returnedAt ? localParts(r.returnedAt, tz).date : today;
    return {
      id: r.id,
      copy: { id: r.copy.id, barcode: r.copy.barcode },
      item: { id: r.copy.catalogItem.id, title: r.copy.catalogItem.title },
      borrower: {
        personId: r.borrower.id, fullName: r.borrower.fullName, kind: r.borrowerKind,
        identifier: r.borrowerKind === 'STUDENT' ? (r.borrower.student?.nis ?? '') : (r.borrower.employee?.employeeNumber ?? ''),
      },
      borrowedAt: r.borrowedAt.toISOString(),
      dueOn: due,
      renewals: r.renewals,
      maxRenewals: r.maxRenewalsSnapshot,
      returnedAt: r.returnedAt?.toISOString() ?? null,
      returnCondition: r.returnCondition,
      overdueDays: r.fine ? r.fine.lateDays : Math.max(0, daysBetween(due, end)),
      fine: r.fine ? { id: r.fine.id, lateDays: r.fine.lateDays, amount: r.fine.amount, status: r.fine.status, note: r.fine.note } : null,
    };
  }

  async checkout(auth: AuthContext, input: z.infer<typeof CheckoutSchema>, meta: RequestMeta) {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    await this.processHolds(auth.schoolId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const copy = await tx.bookCopy.findFirst({ where: { schoolId: auth.schoolId, barcode: input.barcode }, include: { catalogItem: { select: { title: true, status: true } } } });
        if (!copy) throw validationFailed('Barcode tidak dikenal.', { barcode: ['Eksemplar tidak ditemukan.'] });
        await tx.$queryRaw`SELECT id FROM book_copy WHERE id = ${copy.id}::uuid FOR UPDATE`;
        if (copy.status !== 'AVAILABLE' || copy.condition === 'LOST' || copy.catalogItem.status !== 'ACTIVE') throw validationFailed('Eksemplar ini tidak dapat dipinjam (ditarik atau hilang).', { barcode: ['Tidak dapat dipinjam.'] });
        if (await tx.loan.findFirst({ where: { copyId: copy.id, returnedAt: null }, select: { id: true } })) throw conflict('Eksemplar sedang dipinjam. Kembalikan dulu.', { barcode: ['Sedang dipinjam.'] });
        const b = await this.borrowerOf(tx, auth.schoolId, input.borrowerPersonId);
        if (!b) throw validationFailed('Peminjam harus siswa atau pegawai aktif.', { borrowerPersonId: ['Peminjam tidak aktif.'] });
        const hold = await tx.reservationRequest.findFirst({ where: { copyId: copy.id, status: 'READY' }, include: { borrower: { select: { fullName: true } } } });
        if (hold && hold.borrowerPersonId !== b.person.id) throw conflict(`Eksemplar ini disimpan untuk reservasi ${hold.borrower.fullName} sampai ${hold.holdUntil ? longDate(hold.holdUntil) : '-'}.`, { barcode: ['Disimpan untuk reservasi.'] });
        await tx.$queryRaw`SELECT id FROM person WHERE id = ${b.person.id}::uuid FOR UPDATE`;
        const policy = await this.policyFor(tx, auth.schoolId, b.kind);
        const active = await tx.loan.count({ where: { borrowerPersonId: b.person.id, returnedAt: null } });
        if (active >= policy.maxLoans) throw validationFailed(`Kuota pinjam habis: ${active} dari ${policy.maxLoans} buku.`, { borrowerPersonId: ['Kuota habis.'] });
        const loan = await tx.loan.create({
          data: {
            schoolId: auth.schoolId, copyId: copy.id, borrowerPersonId: b.person.id, borrowerKind: b.kind, dueOn: toDbDate(addDays(today, policy.loanDays)),
            loanDaysSnapshot: policy.loanDays, maxRenewalsSnapshot: policy.maxRenewals, finePerDaySnapshot: policy.finePerDay, lentById: auth.userId,
          },
        });
        // Reservasi peminjam untuk judul ini terpenuhi; eksemplar lain yang sempat disimpan untuknya diberikan ke antrean berikutnya.
        const own = await tx.reservationRequest.findFirst({ where: { catalogItemId: copy.catalogItemId, borrowerPersonId: b.person.id, status: { in: ['WAITING', 'READY'] } } });
        if (own) {
          await tx.reservationRequest.update({ where: { id: own.id }, data: { status: 'FULFILLED', closedAt: new Date(), loanId: loan.id } });
          if (own.status === 'READY' && own.copyId && own.copyId !== copy.id) await this.assignNext(tx, auth.schoolId, copy.catalogItemId, own.copyId, today);
        }
        await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.checkout', entityType: 'loan', entityId: loan.id, requestId: meta.requestId, metadata: { barcode: input.barcode, borrowerPersonId: b.person.id } }, tx);
        return { id: loan.id, dueOn: fromDbDate(loan.dueOn), title: copy.catalogItem.title, borrower: b.person.fullName };
      }, { timeout: 20000 });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict('Eksemplar sedang dipinjam. Kembalikan dulu.', { barcode: ['Sedang dipinjam.'] });
      throw err;
    }
  }

  private async activeLoan(auth: AuthContext, id: string) {
    const loan = await this.prisma.loan.findFirst({ where: { id, schoolId: auth.schoolId } });
    if (!loan) throw new NotFoundException('Pinjaman tidak ditemukan.');
    if (loan.returnedAt) throw conflict('Pinjaman sudah dikembalikan.');
    return loan;
  }

  async renew(auth: AuthContext, id: string, meta: RequestMeta) {
    const loan = await this.activeLoan(auth, id);
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    if (fromDbDate(loan.dueOn) < today) throw validationFailed('Pinjaman sudah terlambat; kembalikan dulu.');
    if (loan.renewals >= loan.maxRenewalsSnapshot) throw validationFailed(`Batas perpanjangan (${loan.maxRenewalsSnapshot} kali) sudah tercapai.`);
    const copy = await this.prisma.bookCopy.findUniqueOrThrow({ where: { id: loan.copyId }, select: { catalogItemId: true } });
    if (await this.prisma.reservationRequest.count({ where: { catalogItemId: copy.catalogItemId, status: 'WAITING' } })) throw validationFailed('Ada antrean reservasi untuk judul ini; pinjaman tidak dapat diperpanjang.');
    const dueOn = toDbDate(addDays(today, loan.loanDaysSnapshot));
    const n = await this.prisma.loan.updateMany({ where: { id, returnedAt: null, renewals: loan.renewals }, data: { dueOn, renewals: { increment: 1 } } });
    if (!n.count) throw conflict('Pinjaman berubah; muat ulang halaman.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.renew', entityType: 'loan', entityId: id, requestId: meta.requestId, metadata: { dueOn: fromDbDate(dueOn) } });
    return { dueOn: fromDbDate(dueOn) };
  }

  async returnLoan(auth: AuthContext, id: string, input: z.infer<typeof ReturnLoanSchema>, meta: RequestMeta) {
    const loan = await this.activeLoan(auth, id);
    const today = todayIn(await schoolTz(this.prisma, auth.schoolId));
    const lateDays = Math.max(0, daysBetween(fromDbDate(loan.dueOn), today));
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.loan.updateMany({ where: { id, returnedAt: null }, data: { returnedAt: new Date(), returnCondition: input.condition, returnedById: auth.userId, note: input.note } });
      if (!n.count) throw conflict('Pinjaman sudah dikembalikan.');
      if (input.condition !== 'GOOD') await tx.bookCopy.update({ where: { id: loan.copyId }, data: { condition: input.condition } });
      let fine = 0;
      if (lateDays > 0 && loan.finePerDaySnapshot > 0) {
        fine = lateDays * loan.finePerDaySnapshot;
        await tx.libraryFine.create({ data: { schoolId: auth.schoolId, loanId: id, lateDays, amount: fine } });
      }
      let reserved = false;
      if (input.condition !== 'LOST') {
        const copy = await tx.bookCopy.findUniqueOrThrow({ where: { id: loan.copyId }, select: { catalogItemId: true, status: true } });
        if (copy.status === 'AVAILABLE') reserved = await this.assignNext(tx, auth.schoolId, copy.catalogItemId, loan.copyId, today);
      }
      await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: 'library.return', entityType: 'loan', entityId: id, requestId: meta.requestId, metadata: { condition: input.condition, lateDays, fine, reserved } }, tx);
      return { lateDays, fine, reserved };
    }, { timeout: 20000 });
  }

  async loans(auth: AuthContext, status: LoanFilter): Promise<LoanView[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    const where: Prisma.LoanWhereInput =
      status === 'RETURNED' ? { schoolId: auth.schoolId, returnedAt: { not: null } }
        : status === 'OVERDUE' ? { schoolId: auth.schoolId, returnedAt: null, dueOn: { lt: toDbDate(today) } }
        : { schoolId: auth.schoolId, returnedAt: null };
    const rows = await this.prisma.loan.findMany({ where, include: LOAN_INCLUDE, orderBy: status === 'RETURNED' ? { returnedAt: 'desc' } : { dueOn: 'asc' }, take: 200 });
    return rows.map((r) => this.loanView(r, today, tz));
  }

  /** Pinjaman dengan denda belum lunas. */
  async unpaidFines(auth: AuthContext): Promise<LoanView[]> {
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    const rows = await this.prisma.loan.findMany({ where: { schoolId: auth.schoolId, fine: { status: 'UNPAID' } }, include: LOAN_INCLUDE, orderBy: { returnedAt: 'desc' }, take: 200 });
    return rows.map((r) => this.loanView(r, today, tz));
  }

  async settleFine(auth: AuthContext, fineId: string, input: z.infer<typeof SettleFineSchema>, meta: RequestMeta) {
    const n = await this.prisma.libraryFine.updateMany({
      where: { id: fineId, schoolId: auth.schoolId, status: 'UNPAID' },
      data: { status: input.action, settledById: auth.userId, settledAt: new Date(), note: input.note },
    });
    if (!n.count) throw conflict('Denda tidak ditemukan atau sudah diselesaikan.');
    await this.audit.record({ schoolId: auth.schoolId, actorUserId: auth.userId, action: input.action === 'PAID' ? 'library.fine_paid' : 'library.fine_waived', entityType: 'library_fine', entityId: fineId, requestId: meta.requestId, metadata: { note: input.note } });
  }

  /** Pinjaman pengguna sendiri (siswa/pegawai). */
  async mine(auth: AuthContext): Promise<MyLibrary> {
    if (!auth.personId) throw new ForbiddenException('Akun ini tidak terhubung ke data siswa/pegawai.');
    const tz = await schoolTz(this.prisma, auth.schoolId);
    const today = todayIn(tz);
    const b = await this.borrowerOf(this.prisma, auth.schoolId, auth.personId);
    const [active, history] = await Promise.all([
      this.prisma.loan.findMany({ where: { borrowerPersonId: auth.personId, returnedAt: null }, include: LOAN_INCLUDE, orderBy: { dueOn: 'asc' } }),
      this.prisma.loan.findMany({ where: { borrowerPersonId: auth.personId, returnedAt: { not: null } }, include: LOAN_INCLUDE, orderBy: { returnedAt: 'desc' }, take: 20 }),
    ]);
    const unpaid = await this.prisma.libraryFine.aggregate({ where: { loan: { borrowerPersonId: auth.personId }, status: 'UNPAID' }, _sum: { amount: true } });
    await this.processHolds(auth.schoolId);
    const res = await this.prisma.reservationRequest.findMany({ where: { borrowerPersonId: auth.personId, status: { in: ['WAITING', 'READY'] } }, include: RESERVATION_INCLUDE, orderBy: { queuedAt: 'asc' } });
    const pos = await this.positions([...new Set(res.map((r) => r.catalogItemId))]);
    return {
      reservations: res.map((r) => this.reservationView(r, pos.get(r.id) ?? null)),
      loans: active.map((r) => this.loanView(r, today, tz)),
      history: history.map((r) => this.loanView(r, today, tz)),
      unpaidFines: unpaid._sum.amount ?? 0,
      policy: b ? await this.policyFor(this.prisma, auth.schoolId, b.kind) : null,
    };
  }

  async overdueCount(schoolId: string) {
    const today = todayIn(await schoolTz(this.prisma, schoolId));
    return this.prisma.loan.count({ where: { schoolId, returnedAt: null, dueOn: { lt: toDbDate(today) } } });
  }

  async myActive(auth: AuthContext) {
    if (!auth.personId) return null;
    const rows = await this.prisma.loan.findMany({ where: { borrowerPersonId: auth.personId, returnedAt: null }, select: { dueOn: true }, orderBy: { dueOn: 'asc' } });
    return { count: rows.length, nextDue: rows[0] ? fromDbDate(rows[0].dueOn) : null };
  }
}
