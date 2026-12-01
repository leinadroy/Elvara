"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { UpdateGuardianSchema, type GuardianDetail } from "@smart-school/contracts";
import { FormErrorSummary, TextField, formToObject, useApiForm } from "@/components/form";
import { PersonFields } from "@/components/people-form-fields";
import { Button } from "@/components/ui/button";
import { apiSend } from "@/lib/api-client";

/** Ubah data diri wali. Tautan ke siswa dan undangan diatur dari halaman siswa. */
export function GuardianEditForm({ guardian, readOnly }: { guardian: GuardianDetail; readOnly: boolean }) {
  const router = useRouter();
  const form = useApiForm();
  const [done, setDone] = useState(false);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDone(false);
    const ok = await form.run({ schema: UpdateGuardianSchema, values: formToObject(e.currentTarget), send: (v) => apiSend("PATCH", `/guardians/${guardian.id}`, v) });
    if (ok !== null) {
      setDone(true);
      router.refresh();
    }
  }
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="flex max-w-3xl flex-col gap-4">
      <FormErrorSummary error={form.error} fieldErrors={form.fieldErrors} />
      <fieldset disabled={readOnly} className="flex flex-col gap-4">
        <PersonFields errors={form.fieldErrors} person={guardian.person} />
        <TextField name="occupation" label="Pekerjaan" defaultValue={guardian.occupation} errors={form.fieldErrors} />
      </fieldset>
      {!readOnly && (
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={form.pending}>{form.pending ? "Menyimpan…" : "Simpan perubahan"}</Button>
          {done && <span role="status" className="text-xs text-muted-foreground">Tersimpan.</span>}
        </div>
      )}
    </form>
  );
}
