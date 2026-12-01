import { createHash } from 'node:crypto';
import { validationFailed } from '../common/api-exception.filter.js';
import { safeFileName, sniffMime, type UploadedFile } from './documents.service.js';
import type { StorageService } from './storage.service.js';

export interface StoredUpload {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
}

/**
 * Memeriksa dan menyimpan file unggahan privat (PDF/JPG/PNG dikenali dari isinya, ukuran dibatasi).
 * Pemanggil wajib menghapus file (storage.remove) bila penyimpanan catatan basis data gagal.
 */
export async function storePrivateUpload(storage: StorageService, file: UploadedFile | undefined, maxBytes: number): Promise<StoredUpload> {
  if (!file?.buffer?.length) throw validationFailed('Pilih file yang akan diunggah.', { file: ['File wajib.'] });
  if (file.size > maxBytes) throw validationFailed(`Ukuran file melebihi ${maxBytes / 1024 / 1024} MB.`, { file: ['File terlalu besar.'] });
  const mimeType = sniffMime(file.buffer);
  if (!mimeType) throw validationFailed('Jenis file tidak didukung.', { file: ['Hanya PDF, JPG, atau PNG.'] });
  const sha256 = createHash('sha256').update(file.buffer).digest('hex');
  const storageKey = await storage.put(file.buffer);
  return { fileName: safeFileName(file.originalname, mimeType), mimeType, sizeBytes: file.size, sha256, storageKey };
}
