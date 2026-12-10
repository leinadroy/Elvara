"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import type { ZodType } from "zod";
import { Button } from "@/components/ui/button";
import { FormErrorSummary, formToObject, useApiForm, type FieldErrors } from "@/components/form";
import { apiSend } from "@/lib/api-client";

/**
 * Form kecil untuk menambah/mengubah data di halaman daftar: validasi skema di browser, kirim ke API,
 * lalu muat ulang data server. Input tidak hilang bila gagal; dikosongkan bila berhasil (resetOnSuccess).
 */
export function InlineForm<T = unknown>({
  method = "POST",
  path,
  schema,
  submitLabel,
  fields,
  booleans = [],
  transform,
  resetOnSuccess = true,
  onSuccess,
  redirect,
  onCancel,
  cancelable,
  className = "grid gap-3 sm:grid-cols-2 lg:grid-cols-4",
}: {
  method?: "POST" | "PUT" | "PATCH";
  path: string;
  schema?: ZodType;
  submitLabel: string;
  fields: (errors: FieldErrors) => ReactNode;
  booleans?: string[];
  transform?: (values: Record<string, unknown>) => unknown;
  resetOnSuccess?: boolean;
  onSuccess?: (data: T) => void;
  /** Pindah ke halaman ini setelah berhasil (menggantikan muat ulang data). */
  redirect?: (data: T) => string;
  /** Dipanggil setelah Batal (isian dikosongkan dan pesan galat dihapus). */
  onCancel?: () => void;
  /** Tampilkan tombol Batal. Bawaan: ya untuk form tambah (POST). */
  cancelable?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const form = useApiForm();
  const ref = useRef<HTMLFormElement>(null);
  const [done, setDone] = useState<string | null>(null);
  return (
    <form
      ref={ref}
      method="post"
      noValidate
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setDone(null);
        const raw = formToObject(e.currentTarget, booleans);
        const data = await form.run<T>({ schema, values: transform ? transform(raw) : raw, send: (v) => apiSend<T>(method, path, v) });
        if (data === null) return;
        if (resetOnSuccess) ref.current?.reset();
        setDone("Tersimpan.");
        onSuccess?.(data);
        if (redirect) router.push(redirect(data));
        else router.refresh();
      }}
    >
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <div className={className}>{fields(form.fieldErrors)}</div>
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={form.pending}>
          {form.pending ? "Menyimpan…" : submitLabel}
        </Button>
        {(cancelable ?? method === "POST") && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={form.pending}
            onClick={() => {
              ref.current?.reset();
              form.reset();
              setDone(null);
              onCancel?.();
            }}
          >
            Batal
          </Button>
        )}
        {done && (
          <span role="status" className="text-xs text-muted-foreground">
            {done}
          </span>
        )}
      </div>
    </form>
  );
}
