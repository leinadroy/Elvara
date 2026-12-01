"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { DIGITAL_AUDIENCE_LABELS, DigitalResourceSchema, UpdateDigitalResourceSchema, type ApiError, type DigitalResourceView } from "@smart-school/contracts";
import { CheckboxField, FormErrorSummary, SelectField, TextAreaField, TextField, type FieldErrors } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";

const MAX_MB = 5;
const audienceOpts = Object.entries(DIGITAL_AUDIENCE_LABELS).map(([value, label]) => ({ value, label }));

/** Unggah materi digital (multipart): PDF, JPG, atau PNG; file disimpan privat. */
export function DigitalUploadForm({ items }: { items: { value: string; label: string }[] }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setDone(false);
    const fd = new FormData(e.currentTarget);
    const file = fd.get("file") as File | null;
    const meta = DigitalResourceSchema.safeParse(Object.fromEntries([...fd.entries()].filter(([k]) => k !== "file")));
    const fe: FieldErrors = {};
    if (!meta.success) for (const i of meta.error.issues) (fe[String(i.path[0])] ??= []).push(i.message);
    if (!file || file.size === 0) fe.file = ["Pilih file."];
    else if (file.size > MAX_MB * 1024 * 1024) fe.file = [`Maksimal ${MAX_MB} MB.`];
    if (Object.keys(fe).length) {
      setFieldErrors(fe);
      setError({ code: "VALIDATION_FAILED", message: "Periksa kembali isian yang ditandai.", requestId: "-" });
      return;
    }
    if (!fd.get("catalogItemId")) fd.delete("catalogItemId");
    setPending(true);
    try {
      const res = await fetch("/api/v1/library/digital", { method: "POST", body: fd, credentials: "same-origin" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiError | null;
        setError(body ?? { code: "ERROR", message: `Unggah gagal (HTTP ${res.status}).`, requestId: "-" });
        setFieldErrors(body?.fieldErrors ?? {});
        return;
      }
      formRef.current?.reset();
      setDone(true);
      router.refresh();
    } catch {
      setError({ code: "NETWORK", message: "Koneksi terputus. Coba lagi.", requestId: "-" });
    } finally {
      setPending(false);
    }
  }

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <FormErrorSummary error={error} fieldErrors={fieldErrors} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <TextField name="title" label="Judul materi" required errors={fieldErrors} />
        <SelectField name="audience" label="Boleh diunduh oleh" defaultValue="ALL" options={audienceOpts} errors={fieldErrors} />
        <SelectField name="catalogItemId" label="Terkait judul katalog" placeholder="Tidak terkait" options={items} errors={fieldErrors} />
        <TextField name="rightsNote" label="Hak distribusi" errors={fieldErrors} placeholder="mis. Hanya untuk kalangan sendiri" />
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor="digital-file" className="text-sm font-medium">File <span className="text-destructive">*</span></label>
          <input id="digital-file" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="text-sm file:mr-2 file:rounded-md file:border file:bg-muted file:px-2 file:py-1" />
          <p className={`text-xs ${fieldErrors.file ? "text-destructive" : "text-muted-foreground"}`}>{fieldErrors.file?.join(" ") ?? `PDF, JPG, atau PNG. Maks. ${MAX_MB} MB.`}</p>
        </div>
        <div className="sm:col-span-2 lg:col-span-3"><TextAreaField name="description" label="Uraian" errors={fieldErrors} /></div>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Mengunggah…" : "Unggah materi"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { formRef.current?.reset(); setError(null); setFieldErrors({}); setDone(false); }}>Batal</Button>
        {done && <span role="status" className="text-xs text-muted-foreground">Tersimpan.</span>}
      </div>
    </form>
  );
}

export function DigitalEditForm({ resource, items }: { resource: DigitalResourceView; items: { value: string; label: string }[] }) {
  return (
    <InlineForm
      method="PUT"
      path={`/library/digital/${resource.id}`}
      schema={UpdateDigitalResourceSchema}
      submitLabel="Simpan materi"
      resetOnSuccess={false}
      booleans={["isActive"]}
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <TextField name="title" label="Judul materi" required defaultValue={resource.title} errors={e} />
          <SelectField name="audience" label="Boleh diunduh oleh" defaultValue={resource.audience} options={audienceOpts} errors={e} />
          <SelectField name="catalogItemId" label="Terkait judul katalog" placeholder="Tidak terkait" defaultValue={resource.catalogItem?.id} options={items} errors={e} />
          <TextField name="rightsNote" label="Hak distribusi" defaultValue={resource.rightsNote} errors={e} />
          <div className="sm:col-span-2"><TextAreaField name="description" label="Uraian" defaultValue={resource.description} errors={e} /></div>
          <CheckboxField name="isActive" label="Aktif (dapat diunduh)" defaultChecked={resource.isActive} />
        </>
      )}
    />
  );
}
