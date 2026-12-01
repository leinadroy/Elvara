import { ACHIEVEMENT_LEVEL_LABELS, ACHIEVEMENT_STATUS_LABELS, type AchievementView } from "@smart-school/contracts";
import { FileUploadButton } from "@/components/file-upload-button";
import { StatusPill } from "@/components/services/bits";
import { DecisionButtons } from "@/components/staff/r3a-forms";
import { formatDate } from "@/lib/format";

/** Daftar prestasi dengan bukti, unggah bukti, dan verifikasi sesuai hak (dari API). */
export function AchievementList({ items, showStudent }: { items: AchievementView[]; showStudent: boolean }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Belum ada prestasi.</p>;
  return (
    <ul className="divide-y text-sm">
      {items.map((a) => (
        <li key={a.id} className="flex flex-col gap-1 py-2">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{a.result} · {a.title}</span>
            <StatusPill tone={a.status === "VERIFIED" ? "ok" : a.status === "SUBMITTED" ? "module" : "muted"}>{ACHIEVEMENT_STATUS_LABELS[a.status]}</StatusPill>
          </span>
          <span className="text-xs text-muted-foreground">
            {showStudent ? `${a.student.fullName} · ` : ""}{ACHIEVEMENT_LEVEL_LABELS[a.level]} · {formatDate(a.eventDate)}{a.organizer ? ` · ${a.organizer}` : ""}{a.extracurricular ? ` · ${a.extracurricular.name}` : ""}
          </span>
          {a.verifyNote && <span className="text-xs">Catatan: {a.verifyNote}</span>}
          {a.proof && <a href={`/api/v1/achievements/${a.id}/proof`} className="text-xs text-primary underline">Bukti: {a.proof.fileName}</a>}
          {a.can.uploadProof && <FileUploadButton path={`/achievements/${a.id}/proof`} label={a.proof ? "Ganti bukti" : "Unggah bukti"} />}
          {a.can.verify && <DecisionButtons path={`/achievements/${a.id}/verify`} subject={`prestasi ${a.student.fullName}`} />}
        </li>
      ))}
    </ul>
  );
}
