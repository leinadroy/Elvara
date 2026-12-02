import { describe, expect, it } from 'vitest';
import { dateRange, longDate, toDbDate } from './dates.js';

describe('tanggal untuk teks pesan', () => {
  it('menulis tanggal panjang berbahasa Indonesia', () => {
    expect(longDate('2026-12-07')).toBe('7 Desember 2026');
    expect(longDate(toDbDate('2027-01-01'))).toBe('1 Januari 2027');
  });

  it('meringkas rentang tanggal', () => {
    expect(dateRange('2026-12-07', '2026-12-07')).toBe('7 Desember 2026');
    expect(dateRange('2026-12-07', '2026-12-08')).toBe('7–8 Desember 2026');
    expect(dateRange('2026-11-30', '2026-12-02')).toBe('30 November – 2 Desember 2026');
    expect(dateRange(toDbDate('2026-12-30'), toDbDate('2027-01-02'))).toBe('30 Desember 2026 – 2 Januari 2027');
  });
});
