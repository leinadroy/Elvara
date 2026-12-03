import type { ExitPermitView } from "@smart-school/contracts";
import { ApiErrorState, EmptyState } from "@/components/page-states";
import { apiGet } from "@/lib/api-server";
import { todayJakarta } from "./guard-data";
import { PermitCard } from "./security-bits";
import { ExitPermitForm, PermitDecision, ReasonAction } from "./security-forms";

type Student = { id: string; fullName: string; nis: string; classCode: string | null };

/** Daftar izin dan form pengajuan untuk wali (portal), siswa (baca saja), serta wali kelas/admin. */
export async function PermitsPage({ mode }: { mode: "guardian" | "student" | "staff" }) {
  const [list, students, posts] = await Promise.all([
    apiGet<ExitPermitView[]>("/exit-permits"),
    mode === "student" ? Promise.resolve(null) : apiGet<Student[]>("/exit-permits/students"),
    mode === "student" ? Promise.resolve(null) : apiGet<{ id: string; name: string }[]>("/security/post-options"),
  ]);
  if (!list.ok) return <ApiErrorState status={list.status} error={list.error} />;
  const pending = list.data.filter((p) => p.canDecide);
  const others = list.data.filter((p) => !p.canDecide);
  const card = (p: ExitPermitView) => (
    <PermitCard
      key={p.id}
      p={p}
      actions={
        <>
          {p.canDecide && <PermitDecision permit={p} />}
          {p.canCancel && <div><ReasonAction path={`/exit-permits/${p.id}/cancel`} label="Batalkan izin" subject={p.student.fullName} /></div>}
        </>
      }
    />
  );
  return (
    <div className="flex flex-col gap-5">
      {mode !== "student" && (
        <section className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">Ajukan izin keluar</h2>
          {students?.ok ? (
            <ExitPermitForm students={students.data.map((s) => ({ id: s.id, label: `${s.fullName}${s.classCode ? ` · ${s.classCode}` : ""}` }))} posts={posts?.ok ? posts.data : []} today={todayJakarta()} />
          ) : students ? <ApiErrorState status={students.status} error={students.error} /> : null}
          <p className="text-xs text-muted-foreground">
            {mode === "guardian" ? "Izin diputuskan wali kelas. Anda mendapat notifikasi saat izin diputuskan dan saat anak dilepas di pos." : "Izin yang Anda ajukan diputuskan admin atau wali kelas lain; Anda tidak dapat menyetujui pengajuan sendiri."}
          </p>
        </section>
      )}
      {mode === "staff" && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Menunggu keputusan Anda ({pending.length})</h2>
          {pending.length ? <ul className="flex flex-col gap-2">{pending.map(card)}</ul> : <EmptyState title="Tidak ada izin yang menunggu" />}
        </section>
      )}
      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{mode === "staff" ? "Izin lainnya (30 hari)" : "Riwayat izin (30 hari)"}</h2>
        {(mode === "staff" ? others : list.data).length ? <ul className="flex flex-col gap-2">{(mode === "staff" ? others : list.data).map(card)}</ul> : <EmptyState title="Belum ada izin keluar" />}
      </section>
    </div>
  );
}
