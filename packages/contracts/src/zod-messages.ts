import { z } from 'zod';

/**
 * Pesan validasi bawaan dalam bahasa Indonesia untuk aturan yang tidak diberi pesan sendiri
 * (mis. `.max(100)` tanpa `{ error }`). Dipasang sekali saat paket ini dimuat, sehingga API dan web
 * sama-sama memakainya. Pesan khusus pada skema tetap diutamakan.
 */
type Issue = z.core.$ZodRawIssue;

const SIZE_UNIT: Record<string, string> = { string: 'karakter', array: 'item', set: 'item', file: 'byte' };

const num = (v: unknown) => (typeof v === 'bigint' ? v.toString() : typeof v === 'number' ? v.toLocaleString('id-ID') : String(v));

export function indonesianZodMessage(issue: Issue): string {
  switch (issue.code) {
    case 'invalid_type': {
      if (issue.input === undefined || issue.input === null) return 'Wajib diisi.';
      if (issue.expected === 'number' || issue.expected === 'int' || issue.expected === 'bigint') return 'Harus berupa angka.';
      if (issue.expected === 'string') return 'Harus berupa teks.';
      if (issue.expected === 'boolean') return 'Harus dipilih ya atau tidak.';
      if (issue.expected === 'array') return 'Harus berupa daftar.';
      if (issue.expected === 'date') return 'Tanggal tidak valid.';
      return 'Isian tidak valid.';
    }
    case 'invalid_value':
      return 'Pilihan tidak valid.';
    case 'too_big': {
      const unit = SIZE_UNIT[issue.origin ?? ''];
      if (unit) return `Maksimal ${num(issue.maximum)} ${unit}.`;
      return issue.inclusive === false ? `Harus kurang dari ${num(issue.maximum)}.` : `Maksimal ${num(issue.maximum)}.`;
    }
    case 'too_small': {
      const unit = SIZE_UNIT[issue.origin ?? ''];
      if (issue.origin === 'string' && Number(issue.minimum) === 1) return 'Wajib diisi.';
      if (unit) return `Minimal ${num(issue.minimum)} ${unit}.`;
      return issue.inclusive === false ? `Harus lebih dari ${num(issue.minimum)}.` : `Minimal ${num(issue.minimum)}.`;
    }
    case 'invalid_format':
      switch (issue.format) {
        case 'uuid':
        case 'guid':
          return 'ID tidak valid.';
        case 'email':
          return 'Alamat email tidak valid.';
        case 'url':
          return 'Alamat tautan tidak valid.';
        case 'date':
        case 'datetime':
          return 'Format tanggal tidak valid.';
        case 'time':
          return 'Format jam tidak valid.';
        default:
          return 'Format tidak sesuai.';
      }
    case 'not_multiple_of':
      return `Harus kelipatan ${num(issue.divisor)}.`;
    case 'unrecognized_keys':
      return `Isian tidak dikenal: ${issue.keys.join(', ')}.`;
    default:
      return 'Isian tidak valid.';
  }
}

z.config({ localeError: (issue) => indonesianZodMessage(issue) });
