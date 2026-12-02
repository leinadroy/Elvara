/** Kolom @db.Date disimpan sebagai tengah malam UTC; API bertukar string YYYY-MM-DD. */
export function toDbDate(value: string): Date;
export function toDbDate(value: string | null | undefined): Date | null | undefined;
export function toDbDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return new Date(`${value}T00:00:00.000Z`);
}

export function fromDbDate(value: Date): string;
export function fromDbDate(value: Date | null): string | null;
export function fromDbDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

/** Tanggal hari ini (UTC) sebagai YYYY-MM-DD. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

const ID_DAY_MONTH_YEAR = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const ID_DAY_MONTH = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Tanggal untuk teks pesan dan notifikasi: "7 Desember 2026". Menerima YYYY-MM-DD atau Date dari kolom @db.Date. */
export function longDate(value: string | Date): string {
  return ID_DAY_MONTH_YEAR.format(typeof value === 'string' ? toDbDate(value) : value);
}

/** Rentang tanggal ringkas: "7–8 Desember 2026", "30 November – 2 Desember 2026", "30 Desember 2026 – 2 Januari 2027". */
export function dateRange(from: string | Date, to: string | Date): string {
  const a = typeof from === 'string' ? from : fromDbDate(from);
  const b = typeof to === 'string' ? to : fromDbDate(to);
  if (a === b) return longDate(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8, 10))}–${longDate(b)}`;
  if (a.slice(0, 4) === b.slice(0, 4)) return `${ID_DAY_MONTH.format(toDbDate(a))} – ${longDate(b)}`;
  return `${longDate(a)} – ${longDate(b)}`;
}
