"use client";

import { useEffect, useState } from "react";
import {
  COUNSELING_TOPICS,
  COUNSELING_TOPIC_LABELS,
  SAFETY_EVENT_KIND_LABELS,
  SAFETY_NOTE_KINDS,
  type SafetyCaseDetail,
} from "@smart-school/contracts";
import { ConfirmButton } from "@/components/actions";
import { Button } from "@/components/ui/button";
import { apiGetClient } from "@/lib/api-client";
import { areaCls, ErrorText, Field, inputCls, useSend } from "./safety-forms";

type Opt = { userId: string; name: string; position?: string | null };

export function CaseStatusActions({ c }: { c: SafetyCaseDetail }) {
  const { pending, error, send } = useSend();
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"" | "CLOSE" | "REOPEN">("");
  const base = `/safety/cases/${c.id}/status`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {c.can.status && c.status === "ASSIGNED" && <Button size="sm" disabled={pending} onClick={() => send("POST", base, { version: c.version, action: "START" })}>Mulai tangani</Button>}
        {c.can.status && c.status === "IN_PROGRESS" && <Button size="sm" variant="outline" disabled={pending} onClick={() => send("POST", base, { version: c.version, action: "MONITOR" })}>Masuk pemantauan</Button>}
        {c.can.status && <Button size="sm" variant="outline" onClick={() => setMode(mode === "CLOSE" ? "" : "CLOSE")}>Selesaikan kasus</Button>}
        {c.can.reopen && <Button size="sm" variant="outline" onClick={() => setMode(mode === "REOPEN" ? "" : "REOPEN")}>Buka kembali</Button>}
      </div>
      {mode && (
        <form
          className="flex flex-col gap-2 rounded-lg border p-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            send("POST", base, { version: c.version, action: mode, note }, () => { setMode(""); setNote(""); });
          }}
        >
          <Field label={mode === "CLOSE" ? "Ringkasan penanganan" : "Alasan membuka kembali"} required hint={mode === "CLOSE" ? "Kepala sekolah diberi tahu bahwa kasus selesai (tanpa isi)." : undefined}>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} className={areaCls} rows={3} maxLength={2000} />
          </Field>
          <Button type="submit" size="sm" disabled={pending} className="self-start">{mode === "CLOSE" ? "Selesaikan" : "Buka kembali"}</Button>
        </form>
      )}
      <ErrorText error={error} />
    </div>
  );
}

export function NoteForm({ c }: { c: SafetyCaseDetail }) {
  const { pending, error, send } = useSend();
  const [kind, setKind] = useState("OBSERVATION");
  const [content, setContent] = useState("");
  const [correctsId, setCorrects] = useState("");
  const notes = c.events.filter((e) => e.kind !== "SYSTEM");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${c.id}/notes`, { kind, content, correctsId: kind === "CORRECTION" ? correctsId || null : null }, () => { setContent(""); setCorrects(""); });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Jenis catatan">
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
            {SAFETY_NOTE_KINDS.map((k) => <option key={k} value={k}>{SAFETY_EVENT_KIND_LABELS[k]}</option>)}
            {notes.length > 0 && <option value="CORRECTION">{SAFETY_EVENT_KIND_LABELS.CORRECTION}</option>}
          </select>
        </Field>
        {kind === "CORRECTION" && (
          <Field label="Mengoreksi catatan">
            <select value={correctsId} onChange={(e) => setCorrects(e.target.value)} className={inputCls}>
              <option value="">Pilih catatan</option>
              {notes.map((n) => <option key={n.id} value={n.id}>{SAFETY_EVENT_KIND_LABELS[n.kind]}: {n.content.slice(0, 50)}</option>)}
            </select>
          </Field>
        )}
      </div>
      <Field label="Isi catatan" hint="Catatan tidak dapat diubah atau dihapus. Kesalahan diperbaiki dengan catatan koreksi.">
        <textarea value={content} onChange={(e) => setContent(e.target.value)} className={areaCls} rows={3} maxLength={4000} />
      </Field>
      <ErrorText error={error} />
      <Button type="submit" size="sm" disabled={pending || content.trim().length < 2} className="self-start">Tambah catatan</Button>
    </form>
  );
}

export function MemberForm({ caseId }: { caseId: string }) {
  const { pending, error, send } = useSend();
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<Opt[]>([]);
  const [userId, setUser] = useState("");
  const [roleLabel, setRole] = useState("");
  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await apiGetClient<Opt[]>(`/safety/cases/${caseId}/member-options${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
      if (r.ok) setOpts(r.data);
    }, 250);
    return () => clearTimeout(t);
  }, [q, caseId]);
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${caseId}/members`, { userId, roleLabel }, () => { setUser(""); setRole(""); });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Cari pegawai"><input value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} placeholder="Nama" /></Field>
        <Field label="Pegawai" hint="Pegawai yang disebut pelapor tidak muncul.">
          <select value={userId} onChange={(e) => setUser(e.target.value)} className={inputCls}>
            <option value="">Pilih pegawai</option>
            {opts.map((o) => <option key={o.userId} value={o.userId}>{o.name}{o.position ? ` · ${o.position}` : ""}</option>)}
          </select>
        </Field>
        <Field label="Peran di tim"><input value={roleLabel} onChange={(e) => setRole(e.target.value)} className={inputCls} placeholder="mis. Wali kelas" maxLength={60} /></Field>
      </div>
      <ErrorText error={error} />
      <Button type="submit" size="sm" disabled={pending || !userId || roleLabel.trim().length < 2} className="self-start">Tambah ke tim</Button>
    </form>
  );
}

export function EndMemberButton({ caseId, memberId, name }: { caseId: string; memberId: string; name: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col">
      <ConfirmButton label="Akhiri" size="xs" confirm={`Akhiri keanggotaan ${name}? Ia tidak lagi dapat membuka kasus ini.`} disabled={pending} onConfirm={() => send("POST", `/safety/cases/${caseId}/members/${memberId}/end`, undefined)} />
      <ErrorText error={error} />
    </span>
  );
}

export function TaskForm({ c }: { c: SafetyCaseDetail }) {
  const { pending, error, send } = useSend();
  const [title, setTitle] = useState("");
  const [assigneeUserId, setAssignee] = useState(c.owner.userId);
  const [dueDate, setDue] = useState("");
  const team = [{ userId: c.owner.userId, name: `${c.owner.name} (penanggung jawab)` }, ...c.members.filter((m) => !m.endAt).map((m) => ({ userId: m.userId, name: `${m.name} (${m.roleLabel})` }))];
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${c.id}/tasks`, { title, assigneeUserId, dueDate }, () => { setTitle(""); setDue(""); });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Tugas"><input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} maxLength={160} /></Field>
        <Field label="Untuk">
          <select value={assigneeUserId} onChange={(e) => setAssignee(e.target.value)} className={inputCls}>
            {team.map((t) => <option key={t.userId} value={t.userId}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Tenggat"><input type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} className={inputCls} /></Field>
      </div>
      <ErrorText error={error} />
      <Button type="submit" size="sm" disabled={pending || title.trim().length < 3 || !dueDate} className="self-start">Tambah tugas</Button>
    </form>
  );
}

export function CompleteTaskButton({ caseId, taskId }: { caseId: string; taskId: string }) {
  const { pending, error, send } = useSend();
  return (
    <span className="inline-flex flex-col">
      <Button size="xs" variant="outline" disabled={pending} onClick={() => send("POST", `/safety/cases/${caseId}/tasks/${taskId}/done`, undefined)}>Tandai selesai</Button>
      <ErrorText error={error} />
    </span>
  );
}

export function MessageReporterForm({ caseId }: { caseId: string }) {
  const { pending, error, send } = useSend();
  const [body, setBody] = useState("");
  const [requestsInfo, setReq] = useState(false);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${caseId}/messages`, { body, requestsInfo }, () => { setBody(""); setReq(false); });
      }}
    >
      <Field label="Pesan ke pelapor" hint="Pelapor menerima notifikasi tanpa isi pesan, lalu membacanya di aplikasi. Jangan menulis nama pihak lain.">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} className={areaCls} rows={3} maxLength={2000} />
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={requestsInfo} onChange={(e) => setReq(e.target.checked)} className="size-5 accent-primary" />Minta informasi tambahan (status pelapor menjadi Perlu informasi)</label>
      <ErrorText error={error} />
      <Button type="submit" size="sm" disabled={pending || body.trim().length < 5} className="self-start">Kirim pesan</Button>
    </form>
  );
}

export function GuardianNoticeForm({ caseId, student, recipients }: { caseId: string; student: string; recipients: number }) {
  const { pending, error, send } = useSend();
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Beri tahu wali {student}</Button>;
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${caseId}/guardians`, { message }, () => setOpen(false));
      }}
    >
      <Field label={`Pesan untuk wali (${recipients} akun)`} hint="Sekali per kasus. Tulis sendiri tanpa isi laporan atau nama pelapor; ajak wali menghubungi guru bimbingan konseling.">
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} className={areaCls} rows={3} maxLength={600} />
      </Field>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || message.trim().length < 20}>Kirim ke wali</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
      </div>
    </form>
  );
}

export function ReferCounselingForm({ caseId }: { caseId: string }) {
  const { pending, error, send } = useSend();
  const [topic, setTopic] = useState("");
  const [preferredText, setPref] = useState("");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${caseId}/counseling`, { topic, preferredText: preferredText || null });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Topik konseling">
          <select value={topic} onChange={(e) => setTopic(e.target.value)} className={inputCls}>
            <option value="">Pilih topik</option>
            {COUNSELING_TOPICS.map((t) => <option key={t} value={t}>{COUNSELING_TOPIC_LABELS[t]}</option>)}
          </select>
        </Field>
        <Field label="Waktu yang cocok (opsional)"><input value={preferredText} onChange={(e) => setPref(e.target.value)} className={inputCls} maxLength={160} /></Field>
      </div>
      <ErrorText error={error} />
      <Button type="submit" size="sm" variant="outline" disabled={pending || !topic} className="self-start">Rujuk ke konseling</Button>
    </form>
  );
}

export function ChangeOwnerForm({ c }: { c: SafetyCaseDetail }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<Opt[]>([]);
  const [ownerUserId, setOwner] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!open) return;
    void apiGetClient<Opt[]>(`/safety/cases/${c.id}/owner-options`).then((r) => r.ok && setOpts(r.data.filter((o) => o.userId !== c.owner.userId)));
  }, [open, c.id, c.owner.userId]);
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Ganti penanggung jawab</Button>;
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${c.id}/owner`, { version: c.version, ownerUserId, reason }, () => setOpen(false));
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Penanggung jawab baru">
          <select value={ownerUserId} onChange={(e) => setOwner(e.target.value)} className={inputCls}>
            <option value="">Pilih</option>
            {opts.map((o) => <option key={o.userId} value={o.userId}>{o.name}</option>)}
          </select>
        </Field>
        <Field label="Alasan"><input value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} maxLength={300} /></Field>
      </div>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || !ownerUserId || reason.trim().length < 5}>Ganti</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
      </div>
    </form>
  );
}

/** Akses darurat kepala sekolah (FR-37.9). */
export function GrantForm({ caseId, reportNo }: { caseId: string; reportNo: string }) {
  const { pending, error, send } = useSend();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <Button size="xs" variant="outline" onClick={() => setOpen(true)}>Akses darurat</Button>;
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-3"
      onSubmit={(ev) => {
        ev.preventDefault();
        send("POST", `/safety/cases/${caseId}/grant`, { reason }, () => { window.location.href = `/safety/cases/${caseId}`; });
      }}
    >
      <Field label={`Alasan membuka ${reportNo}`} hint="Berlaku 60 menit. Tercatat di riwayat kasus dan log audit; penanggung jawab diberi tahu.">
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} className={areaCls} rows={2} maxLength={500} />
      </Field>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending || reason.trim().length < 10}>Buka kasus</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
      </div>
    </form>
  );
}
