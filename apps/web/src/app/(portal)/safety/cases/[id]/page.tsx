import type { Metadata } from "next";
import { Suspense } from "react";
import { COUNSELING_REQUEST_STATUS_LABELS, ROLE_LABELS, SAFETY_CATEGORY_LABELS, SAFETY_CONTACT_LABELS, SAFETY_EVENT_KIND_LABELS, type SafetyCaseDetail } from "@smart-school/contracts";
import { ApiErrorState, DefinitionList, LoadingBlock, PageHeader } from "@/components/page-states";
import { Attachments, CaseStatusPill, ConfidentialNote, Messages, Pill, Section, UrgencyPill } from "@/components/safety/safety-bits";
import { CaseStatusActions, ChangeOwnerForm, CompleteTaskButton, EndMemberButton, GuardianNoticeForm, MemberForm, MessageReporterForm, NoteForm, ReferCounselingForm, TaskForm } from "@/components/safety/case-forms";
import { apiGet, getMe } from "@/lib/api-server";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Kasus keselamatan" };

async function Content({ params }: PageProps<"/safety/cases/[id]">) {
  const { id } = await params;
  const [me, res] = await Promise.all([getMe(), apiGet<SafetyCaseDetail>(`/safety/cases/${id}`)]);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  const c = res.data;
  const r = c.report;
  const byId = new Map(c.events.map((e) => [e.id, e]));
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-lg">{c.reportNo}</strong><CaseStatusPill s={c.status} /><UrgencyPill u={c.urgency} />
        {r.dangerNow && <Pill tone="danger">Pelapor: bahaya saat melapor</Pill>}
        <span className="text-sm text-muted-foreground">Penanggung jawab {c.owner.name}</span>
      </div>
      <ConfidentialNote>
        {c.access === "GRANT" ? `Anda membuka kasus ini lewat akses darurat sampai ${formatDateTime(c.grantExpiresAt)}. ` : ""}
        Isi kasus rahasia. Jangan menyalin ke kanal lain. Pembukaan halaman ini tercatat di log audit.
      </ConfidentialNote>
      {(c.can.status || c.can.reopen) && <Section title="Status"><CaseStatusActions c={c} />{c.can.owner && c.status !== "CLOSED" && <ChangeOwnerForm c={c} />}{!c.can.owner && c.access === "GRANT" && c.status !== "CLOSED" && me.permissions.includes("safety:oversee") && <ChangeOwnerForm c={c} />}</Section>}
      {c.closeSummary && <Section title="Ringkasan penanganan"><p className="whitespace-pre-line text-sm">{c.closeSummary}</p><p className="text-xs text-muted-foreground">Selesai {formatDateTime(c.closedAt)}</p></Section>}
      <Section title="Laporan asal">
        <DefinitionList items={[
          { label: "Jenis", value: SAFETY_CATEGORY_LABELS[c.category] },
          { label: "Cerita", value: <span className="whitespace-pre-line">{r.narrative}</span> },
          { label: "Kapan", value: r.whenText ?? "—" },
          { label: "Di mana", value: r.placeText ?? "—" },
          { label: "Pelapor", value: r.reporter ? `${r.reporter.name} (${ROLE_LABELS[r.reporter.role].toLowerCase()})` : "Dirahasiakan pelapor" },
          { label: "Dihubungi", value: SAFETY_CONTACT_LABELS[r.contactMode] },
          { label: "Siswa", value: r.student ? `${r.student.name}${r.student.classCode ? ` (${r.student.classCode})` : ""}` : "—" },
          { label: "Pegawai disebut", value: r.mentions.length ? r.mentions.join(", ") : "—" },
          ...(r.incidentNo ? [{ label: "Dari insiden", value: r.incidentNo }] : []),
          { label: "Catatan pemilahan", value: r.triageNote ?? "—" },
          { label: "Dilaporkan", value: formatDateTime(r.createdAt) },
        ]} />
      </Section>
      <Section title="Tim">
        <ul className="flex flex-col gap-1 text-sm">
          <li><strong>{c.owner.name}</strong> · penanggung jawab</li>
          {c.members.map((m) => (
            <li key={m.id} className={`flex flex-wrap items-center gap-2 ${m.endAt ? "text-muted-foreground line-through" : ""}`}>
              {m.name} · {m.roleLabel} · sejak {formatDate(m.startAt)}{m.endAt ? ` sampai ${formatDate(m.endAt)}` : ""}
              {!m.endAt && c.can.team && <EndMemberButton caseId={c.id} memberId={m.id} name={m.name} />}
            </li>
          ))}
        </ul>
        {c.can.team && <MemberForm caseId={c.id} />}
      </Section>
      <Section title="Tugas">
        {c.tasks.length ? (
          <ul className="flex flex-col gap-2 text-sm">
            {c.tasks.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2">
                <span className={t.doneAt ? "text-muted-foreground line-through" : ""}>{t.title}</span>
                <span className="text-xs text-muted-foreground">{t.assigneeName} · tenggat {formatDate(t.dueDate)}</span>
                {t.overdue && <Pill tone="warn">Lewat tenggat</Pill>}
                {!t.doneAt && c.status !== "CLOSED" && (c.can.owner || t.assigneeUserId === me.user.id) && <CompleteTaskButton caseId={c.id} taskId={t.id} />}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Belum ada tugas.</p>}
        {c.can.tasks && <TaskForm c={c} />}
      </Section>
      <Section title="Pesan dengan pelapor">
        {c.infoRequested && <Pill tone="warn">Menunggu jawaban pelapor</Pill>}
        <Messages messages={c.messages} />
        {c.can.message && <MessageReporterForm caseId={c.id} />}
      </Section>
      <Section title="Catatan dan riwayat">
        <ol className="flex flex-col gap-2 text-sm">
          {c.events.map((e) => (
            <li key={e.id} className={`rounded-lg border px-3 py-2 ${e.kind === "SYSTEM" ? "bg-muted/50" : ""}`}>
              <p className="text-xs text-muted-foreground">{formatDateTime(e.createdAt)} · {e.actorName} · <strong>{SAFETY_EVENT_KIND_LABELS[e.kind]}</strong>{e.correctsId && byId.get(e.correctsId) ? ` atas catatan ${formatDateTime(byId.get(e.correctsId)!.createdAt)}` : ""}</p>
              <p className="whitespace-pre-line">{e.content}</p>
            </li>
          ))}
        </ol>
        {c.can.note && <NoteForm c={c} />}
      </Section>
      <Section title="Lampiran pelapor"><Attachments items={c.attachments} /></Section>
      {r.student && (
        <Section title="Wali dan rujukan">
          {c.guardians?.notifiedAt ? <p className="text-sm">Wali sudah diberi tahu {formatDateTime(c.guardians.notifiedAt)}.</p> : c.can.notifyGuardians ? <GuardianNoticeForm caseId={c.id} student={r.student.name} recipients={c.guardians?.recipients ?? 0} /> : <p className="text-sm text-muted-foreground">Wali belum diberi tahu.</p>}
          {c.counselingReferrals.length > 0 && <ul className="text-sm">{c.counselingReferrals.map((x) => <li key={x.id}>Rujukan konseling {formatDate(x.createdAt)}: {COUNSELING_REQUEST_STATUS_LABELS[x.status].toLowerCase()}</li>)}</ul>}
          {c.can.refer && <ReferCounselingForm caseId={c.id} />}
        </Section>
      )}
    </div>
  );
}

export default function CasePage(props: PageProps<"/safety/cases/[id]">) {
  return (
    <>
      <PageHeader title="Kasus keselamatan" back={{ href: "/safety/cases", label: "Kasus" }} />
      <Suspense fallback={<LoadingBlock rows={8} />}><Content {...props} /></Suspense>
    </>
  );
}
