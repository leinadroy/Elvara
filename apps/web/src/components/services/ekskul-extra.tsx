"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ACHIEVEMENT_LEVEL_LABELS, AchievementSchema, type ConsentStatus } from "@smart-school/contracts";
import { SelectField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiSend } from "@/lib/api-client";

type Opt = { value: string; label: string };

/** Keputusan wali: setujui, tolak (dengan alasan), atau cabut persetujuan yang sudah diberikan (dengan alasan). */
export function ConsentButtons({ memberId, consentStatus, name }: { memberId: string; consentStatus: ConsentStatus; name: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"DECLINED" | "REVOKED" | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const send = (decision: "GIVEN" | "DECLINED" | "REVOKED") =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", `/extracurricular-members/${memberId}/consent`, { decision, note: note.trim() || null });
      if (!res.ok) return setError(res.error.fieldErrors?.note?.[0] ?? res.error.message);
      setMode(null);
      setNote("");
      router.refresh();
    });
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        {consentStatus === "PENDING" && (
          <>
            <Button type="button" size="xs" disabled={pending} onClick={() => send("GIVEN")}>Setujui</Button>
            <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => setMode("DECLINED")}>Tolak…</Button>
          </>
        )}
        {consentStatus === "GIVEN" && <Button type="button" size="xs" variant="ghost" disabled={pending} onClick={() => setMode("REVOKED")}>Cabut persetujuan…</Button>}
      </span>
      {mode && (
        <span className="flex flex-wrap items-center gap-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Alasan" className="h-8 w-56" aria-label={`Alasan untuk ${name}`} />
          <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => send(mode)}>{mode === "DECLINED" ? "Tolak pendaftaran" : "Cabut"}</Button>
          <Button type="button" size="xs" variant="ghost" onClick={() => { setMode(null); setNote(""); setError(null); }}>Batal</Button>
        </span>
      )}
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

/** Catat prestasi. Siswa: untuk dirinya (menunggu verifikasi). Pembina/koordinator: pilih siswa (langsung terverifikasi). */
export function AchievementForm({ ekskul, students, defaultEkskulId }: { ekskul: Opt[]; students?: Opt[]; defaultEkskulId?: string }) {
  return (
    <InlineForm
      path="/achievements"
      schema={AchievementSchema}
      submitLabel={students ? "Catat prestasi" : "Ajukan prestasi"}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          {students && <SelectField name="studentId" label="Siswa" required placeholder="Pilih peserta…" options={students} errors={e} />}
          <SelectField name="extracurricularId" label="Ekstrakurikuler" placeholder="Tidak terkait ekstrakurikuler" defaultValue={defaultEkskulId} options={ekskul} errors={e} />
          <TextField name="title" label="Lomba/kegiatan" required errors={e} placeholder="mis. Lomba Pidato Bahasa Inggris" />
          <TextField name="result" label="Hasil" required errors={e} placeholder="mis. Juara 1" />
          <SelectField name="level" label="Tingkat" required defaultValue="SCHOOL" options={Object.entries(ACHIEVEMENT_LEVEL_LABELS).map(([value, label]) => ({ value, label }))} errors={e} />
          <TextField name="eventDate" label="Tanggal" type="date" required errors={e} />
          <TextField name="organizer" label="Penyelenggara" errors={e} />
        </>
      )}
    />
  );
}
