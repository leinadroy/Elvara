/**
 * Aturan kehadiran pegawai R3a (ADR 0006). Default sementara sampai sekolah memutuskan D12; ubah di sini.
 */

/** Masuk lebih dari sekian menit setelah jam mulai tugas pertama dihitung terlambat. */
export const LATE_GRACE_MINUTES = 10;

/** Hari kerja bila pegawai tidak punya pola kerja: Senin–Jumat (ISO 1–5). */
export const DEFAULT_WORKDAYS = [1, 2, 3, 4, 5];

/** Finalisasi alpa memeriksa sekian hari terakhir (tanpa hari ini). */
export const FINALIZE_LOOKBACK_DAYS = 7;
export const FINALIZE_INTERVAL_MS = 30 * 60 * 1000;
