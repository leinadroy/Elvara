import { CONSENT_STATUS_LABELS, MEMBER_STATUS_LABELS, type MemberStatus, type MyExtracurriculars } from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { ApiErrorState, EmptyState } from "@/components/page-states";
import { Section, StatusPill, type Tone } from "@/components/services/bits";
import { apiGet } from "@/lib/api-server";
import { AchievementList } from "@/components/services/achievement-list";
import { AchievementForm, ConsentButtons } from "@/components/services/ekskul-extra";

const tone = (s: MemberStatus): Tone => (s === "ACCEPTED" ? "ok" : s === "APPLIED" ? "module" : s === "WAITLISTED" ? "warn" : "muted");

/** Ekskul siswa (dapat mendaftar/mundur) atau anak wali (baca saja). */
export async function MyExtracurricularList({ studentId, canAct }: { studentId?: string; canAct: boolean }) {
  const res = await apiGet<MyExtracurriculars>(`/me/extracurriculars${studentId ? `?studentId=${studentId}` : ""}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const { open, mine } = res.data;
  return (
    <div className="flex flex-col gap-4">
      <Section title={canAct ? "Ekstrakurikuler saya" : "Ekstrakurikuler anak"} description="Kehadiran latihan dicatat pembina, terpisah dari absensi kelas.">
        {!mine.length ? <p className="text-sm text-muted-foreground">Belum terdaftar di ekstrakurikuler mana pun tahun ajaran ini.</p> : (
          <ul className="divide-y text-sm">
            {mine.map((m) => (
              <li key={m.memberId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-col">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {m.extracurricular.name} <StatusPill tone={tone(m.status)}>{MEMBER_STATUS_LABELS[m.status]}</StatusPill>
                    {m.consentStatus !== "NOT_REQUIRED" && <StatusPill tone={m.consentStatus === "GIVEN" ? "ok" : m.consentStatus === "PENDING" ? "warn" : "muted"}>{CONSENT_STATUS_LABELS[m.consentStatus]}</StatusPill>}
                  </span>
                  <span className="text-xs text-muted-foreground">{m.extracurricular.scheduleText ?? "Jadwal menyusul"}{m.extracurricular.room ? ` · ${m.extracurricular.room.code}` : ""} · pembina {m.extracurricular.coaches.map((c) => c.fullName).join(", ") || "—"}</span>
                  {m.status === "ACCEPTED" && <span className="text-xs">Hadir latihan {m.attendance.present} dari {m.attendance.total} sesi tercatat</span>}
                </span>
                {!canAct && (m.status === "APPLIED" || m.status === "ACCEPTED" || m.status === "WAITLISTED") && (m.consentStatus === "PENDING" || m.consentStatus === "GIVEN") && (
                  <ConsentButtons memberId={m.memberId} consentStatus={m.consentStatus} name={m.extracurricular.name} />
                )}
                {canAct && (m.status === "APPLIED" || m.status === "ACCEPTED" || m.status === "WAITLISTED") && (
                  <ActionButton path={`/extracurricular-members/${m.memberId}/withdraw`} label="Mundur" variant="ghost" size="xs" confirm={`Mundur dari ${m.extracurricular.name}?`} />
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title={canAct ? "Prestasi saya" : "Prestasi anak"} description={canAct ? "Ajukan prestasi beserta bukti (piagam/sertifikat); pembina atau koordinator memverifikasinya." : "Hanya prestasi yang sudah diverifikasi sekolah."}>
        <AchievementList items={res.data.achievements} showStudent={false} />
        {canAct && <AchievementForm ekskul={mine.filter((m) => m.status === "ACCEPTED").map((m) => ({ value: m.extracurricular.id, label: m.extracurricular.name }))} />}
      </Section>
      {canAct && (
        <Section title="Pendaftaran dibuka" description="Pendaftaran diputuskan pembina. Bila penuh, Anda masuk daftar tunggu dan naik otomatis saat ada tempat.">
          {!open.length ? <EmptyState title="Belum ada ekstrakurikuler yang membuka pendaftaran" /> : (
            <ul className="grid gap-3 md:grid-cols-2">
              {open.map((x) => (
                <li key={x.id} className="flex flex-col gap-1 rounded-2xl border p-4 text-sm">
                  <p className="font-medium">{x.name} <span className="text-xs text-muted-foreground">· {x.category}</span></p>
                  {x.description && <p className="text-muted-foreground">{x.description}</p>}
                  <p className="text-xs text-muted-foreground">{x.scheduleText ?? "Jadwal menyusul"} · {x.counts.accepted}/{x.capacity} peserta</p>
                  <div className="pt-1">
                    {x.myStatus && x.myStatus !== "REJECTED" ? <StatusPill tone={tone(x.myStatus)}>{MEMBER_STATUS_LABELS[x.myStatus]}</StatusPill> : (
                      <ActionButton path={`/extracurriculars/${x.id}/apply`} label={x.counts.accepted >= x.capacity ? "Daftar (masuk daftar tunggu)" : "Daftar"} variant="default" size="xs" />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
