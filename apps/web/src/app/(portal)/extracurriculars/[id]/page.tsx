import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { CONSENT_STATUS_LABELS, EXTRACURRICULAR_STATUS_LABELS, MEMBER_STATUS_LABELS, type AchievementView, type ExtracurricularDetail, type ExtracurricularOptions, type MemberStatus } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Section, StatusPill, type Tone } from "@/components/services/bits";
import { CoachForm, ExtracurricularForm, MemberDecision, SessionForm } from "@/components/services/extracurricular-forms";
import { weekdayOf } from "@/components/staff/r3a-bits";
import { apiGet } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";
import { AchievementList } from "@/components/services/achievement-list";
import { AchievementForm } from "@/components/services/ekskul-extra";

export const metadata: Metadata = { title: "Ekstrakurikuler" };

const memberTone = (s: MemberStatus): Tone => (s === "ACCEPTED" ? "ok" : s === "APPLIED" ? "module" : s === "WAITLISTED" ? "warn" : "muted");

async function Content({ params }: PageProps<"/extracurriculars/[id]">) {
  await connection();
  const { id } = await params;
  const [res, achievements] = await Promise.all([apiGet<ExtracurricularDetail>(`/extracurriculars/${id}`), apiGet<AchievementView[]>(`/achievements?extracurricularId=${id}`)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { extracurricular: x, members, sessions } = res.data;
  const coordinator = x.myRole === "COORDINATOR";
  const options = coordinator ? await apiGet<ExtracurricularOptions>("/extracurriculars/options") : null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const pending = members.filter((m) => m.status === "APPLIED" || m.status === "WAITLISTED");
  const others = members.filter((m) => m.status !== "APPLIED" && m.status !== "WAITLISTED");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">{x.name} <StatusPill tone={x.status === "OPEN" ? "ok" : "module"}>{EXTRACURRICULAR_STATUS_LABELS[x.status]}</StatusPill></h2>
        {coordinator && (
          <span className="flex flex-wrap gap-2">
            {x.status !== "OPEN" && <ActionButton path={`/extracurriculars/${x.id}/status`} body={{ status: "OPEN" }} label="Buka pendaftaran" variant="default" />}
            {x.status === "OPEN" && <ActionButton path={`/extracurriculars/${x.id}/status`} body={{ status: "CLOSED" }} label="Tutup pendaftaran" confirm="Siswa tidak dapat mendaftar lagi. Lanjutkan?" />}
          </span>
        )}
      </div>
      <DefinitionList
        items={[
          { label: "Kategori", value: x.category },
          { label: "Jadwal latihan", value: x.scheduleText ?? "—" },
          { label: "Lokasi", value: x.room ? `${x.room.code} · ${x.room.name}` : "—" },
          { label: "Peserta", value: `${x.counts.accepted} dari ${x.capacity}` },
          { label: "Tahun ajaran", value: x.academicYear.name },
        ]}
      />
      {x.description && <p className="text-sm">{x.description}</p>}

      <Section title="Pendaftar menunggu" description="Penerimaan dibatasi kapasitas; bila penuh, pendaftar masuk daftar tunggu dan naik otomatis saat ada yang mundur.">
        {!pending.length ? <p className="text-sm text-muted-foreground">Tidak ada pendaftar menunggu.</p> : (
          <ul className="divide-y text-sm">
            {pending.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-col">
                  <span className="flex flex-wrap items-center gap-2">
                    {m.student.fullName} <StatusPill tone={memberTone(m.status)}>{MEMBER_STATUS_LABELS[m.status]}</StatusPill>
                    {m.consentStatus !== "NOT_REQUIRED" && <StatusPill tone={m.consentStatus === "GIVEN" ? "ok" : m.consentStatus === "PENDING" ? "warn" : "muted"}>{CONSENT_STATUS_LABELS[m.consentStatus]}</StatusPill>}
                  </span>
                  <span className="text-xs text-muted-foreground">NIS {m.student.nis}{m.student.classGroup ? ` · ${m.student.classGroup}` : ""} · daftar {formatDateTime(m.appliedAt)}</span>
                </span>
                {m.consentStatus === "PENDING" ? <span className="text-xs text-muted-foreground">Menunggu persetujuan wali sebelum dapat diterima.</span> : <MemberDecision memberId={m.id} name={m.student.fullName} />}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Peserta">
        {!others.length ? <p className="text-sm text-muted-foreground">Belum ada peserta.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="px-2 py-2 font-medium">Siswa</th><th className="px-2 py-2 font-medium">Status</th><th className="px-2 py-2 font-medium">Hadir latihan</th></tr></thead>
              <tbody className="divide-y">
                {others.map((m) => (
                  <tr key={m.id}>
                    <td className="px-2 py-2">{m.student.fullName}<span className="block text-xs text-muted-foreground">{m.student.classGroup ?? "—"}</span></td>
                    <td className="px-2 py-2"><StatusPill tone={memberTone(m.status)}>{MEMBER_STATUS_LABELS[m.status]}</StatusPill>{m.decisionNote && <span className="block text-xs text-muted-foreground">{m.decisionNote}</span>}</td>
                    <td className="px-2 py-2 tabular-nums">{m.attendance.present}/{m.attendance.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Prestasi" description="Pembina mencatat prestasi peserta (langsung terverifikasi) dan memverifikasi pengajuan siswa. Wali hanya melihat yang terverifikasi.">
        {achievements.ok && <AchievementList items={achievements.data} showStudent />}
        {(() => {
          const accepted = members.filter((m) => m.status === "ACCEPTED").map((m) => ({ value: m.student.id, label: `${m.student.fullName}${m.student.classGroup ? ` (${m.student.classGroup})` : ""}` }));
          return accepted.length ? <AchievementForm ekskul={[{ value: x.id, label: x.name }]} students={accepted} defaultEkskulId={x.id} /> : <p className="text-sm text-muted-foreground">Belum ada peserta diterima.</p>;
        })()}
      </Section>

      <Section title="Sesi latihan" description="Kehadiran latihan terpisah dari absensi kelas.">
        {sessions.length > 0 && (
          <ul className="divide-y text-sm">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={`/extracurriculars/sessions/${s.id}`} className="text-primary underline">{weekdayOf(s.date)}, {formatDate(s.date)} · {s.startTime}–{s.endTime}{s.topic ? ` · ${s.topic}` : ""}</Link>
                <span className="text-muted-foreground">{s.recorded ? `${s.present} hadir dari ${s.recorded}` : "belum dicatat"}</span>
              </li>
            ))}
          </ul>
        )}
        <SessionForm id={x.id} today={today} />
      </Section>

      {coordinator && options?.ok && (
        <>
          <Section title="Pembina" description="Pembina hanya melihat ekstrakurikuler yang ditugaskan kepadanya.">
            {x.coaches.length > 0 && (
              <ul className="flex flex-wrap gap-2 text-sm">
                {x.coaches.map((c) => (
                  <li key={c.id} className="flex items-center gap-1 rounded-full border px-2 py-0.5">
                    {c.fullName}
                    <ActionButton method="DELETE" path={`/extracurriculars/${x.id}/coaches/${c.id}`} label="Lepas" size="xs" variant="ghost" confirm={`Lepas ${c.fullName} dari pembina?`} />
                  </li>
                ))}
              </ul>
            )}
            <CoachForm id={x.id} employees={options.data.employees.filter((e) => !x.coaches.some((c) => c.id === e.id)).map((e) => ({ value: e.id, label: `${e.fullName} · ${e.position}` }))} />
          </Section>
          <Section title="Ubah data ekstrakurikuler">
            <ExtracurricularForm current={x} rooms={options.data.rooms.map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))} />
          </Section>
        </>
      )}
    </div>
  );
}

export default function ExtracurricularPage(props: PageProps<"/extracurriculars/[id]">) {
  return (
    <>
      <PageHeader title="Ekstrakurikuler" back={{ href: "/extracurriculars", label: "Ekstrakurikuler" }} />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
