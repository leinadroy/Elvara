"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import type { ApiError } from "@smart-school/contracts";
import { Button } from "@/components/ui/button";

const MAX_MB = 5;

const DOC_ACCEPT = ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png";

/** Pilih satu file (bawaan PDF/JPG/PNG) lalu unggah ke API sebagai multipart di kolom "file". */
export function FileUploadButton({ path, label = "Unggah lampiran", accept = DOC_ACCEPT, maxMb = MAX_MB, hint }: { path: string; label?: string; accept?: string; maxMb?: number; hint?: string }) {
  const router = useRouter();
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);

  async function upload() {
    const file = ref.current?.files?.[0];
    setError(null);
    if (!file) return setError("Pilih file dulu.");
    if (file.size > maxMb * 1024 * 1024) return setError(`Maksimal ${maxMb} MB.`);
    const fd = new FormData();
    fd.append("file", file);
    setPending(true);
    try {
      const res = await fetch(`/api/v1${path}`, { method: "POST", body: fd, credentials: "same-origin" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiError | null;
        return setError(body?.fieldErrors?.file?.[0] ?? body?.message ?? `Unggah gagal (HTTP ${res.status}).`);
      }
      if (ref.current) ref.current.value = "";
      setName(null);
      router.refresh();
    } catch {
      setError("Koneksi terputus. Coba lagi.");
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="cursor-pointer rounded-md border px-2 py-1 text-xs hover:bg-muted">{name ?? "Pilih file…"}</label>
        <input id={id} ref={ref} type="file" accept={accept} className="sr-only" onChange={(e) => setName(e.target.files?.[0]?.name ?? null)} />
        <Button type="button" size="xs" variant="outline" disabled={pending || !name} onClick={upload}>{pending ? "Mengunggah…" : label}</Button>
        {name && !pending && <Button type="button" size="xs" variant="ghost" onClick={() => { if (ref.current) ref.current.value = ""; setName(null); setError(null); }}>Batal</Button>}
      </span>
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      <span className="text-xs text-muted-foreground">{hint ?? `PDF, JPG, atau PNG. Maks. ${maxMb} MB.`}</span>
    </span>
  );
}
