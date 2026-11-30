"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ConfirmButton } from "@/components/actions";
import { apiSend } from "@/lib/api-client";

type Skipped = { fullName: string | null; reason: string };

function Result({ done, skipped, verb }: { done: number; skipped: Skipped[]; verb: string }) {
  return <div role="status" className="grid gap-1 text-sm">
    <p className="font-medium">{done} rapor {verb}.</p>
    {skipped.length > 0 && <details>
      <summary className="cursor-pointer text-muted-foreground">{skipped.length} dilewati</summary>
      <ul className="mt-1 list-disc pl-5 text-muted-foreground">{skipped.map((s, i) => <li key={i}>{s.fullName ? `${s.fullName}: ` : ""}{s.reason}</li>)}</ul>
    </details>}
  </div>;
}

/** Wali kelas: ajukan sekaligus semua rapor yang sudah lengkap di rombel binaan. */
export function BulkSubmitReports({ classGroupId, termId, ready, withoutNote }: { classGroupId: string; termId: string; ready: number; withoutNote: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ submitted: number; skipped: Skipped[] } | null>(null);
  if (!ready && !result) return null;
  return <section className="flex flex-col items-start gap-2 rounded-lg border bg-card p-4 text-sm">
    <p><span className="font-semibold">{ready} rapor siap diajukan.</span> Rapor yang belum lengkap tetap di draf.</p>
    {withoutNote > 0 && <p className="text-muted-foreground">{withoutNote} di antaranya belum punya catatan wali kelas dan akan diajukan tanpa catatan. Untuk memberi catatan, ajukan satu per satu lewat formulir siswa di bawah.</p>}
    {ready > 0 && <ConfirmButton label={pending ? "Mengajukan…" : `Ajukan semua yang siap (${ready})`} variant="default" disabled={pending}
      confirm={`Ajukan ${ready} rapor ke kepala sekolah sekaligus? Deskripsi terkunci sampai rapor diputuskan.`} confirmLabel="Ya, ajukan semua"
      onConfirm={() => start(async () => {
        setError(null);
        const res = await apiSend<{ submitted: number; skipped: Skipped[] }>("POST", "/report-cards/submit-bulk", { classGroupId, termId });
        if (!res.ok) return setError(res.error.message);
        setResult(res.data);
        router.refresh();
      })} />}
    {result && <Result done={result.submitted} skipped={result.skipped.filter((s) => s.reason !== "Sudah terbit.")} verb="diajukan" />}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>;
}

/** Kepala sekolah: setujui sekaligus rapor yang menunggu di satu rombel (rapor revisi tetap satu per satu). */
export function BulkApproveReports({ ids, classCode }: { ids: string[]; classCode: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ approved: number; skipped: Skipped[] } | null>(null);
  return <div className="flex flex-col items-start gap-2">
    {ids.length > 0 && <ConfirmButton label={pending ? `Menerbitkan ${ids.length} rapor…` : `Setujui semua ${classCode} (${ids.length})`} variant="default" disabled={pending}
      confirm={`Setujui dan terbitkan ${ids.length} rapor rombel ${classCode}? PDF dibuat untuk setiap rapor dan siswa/wali diberi tahu. Proses bisa memakan waktu sekitar satu detik per rapor.`}
      confirmLabel="Ya, setujui semua"
      onConfirm={() => start(async () => {
        setError(null);
        const res = await apiSend<{ approved: number; skipped: Skipped[] }>("POST", "/report-cards/approve-bulk", { ids });
        if (!res.ok) return setError(res.error.message);
        setResult(res.data);
        router.refresh();
      })} />}
    {result && <Result done={result.approved} skipped={result.skipped} verb="diterbitkan" />}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
