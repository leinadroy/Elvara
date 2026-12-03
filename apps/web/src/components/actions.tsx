"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { InvitationCreated } from "@smart-school/contracts";
import { Button } from "@/components/ui/button";
import { apiSend } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

type Variant = "default" | "outline" | "secondary" | "ghost" | "destructive";
type Size = "sm" | "default" | "xs" | "lg";

/**
 * Tombol dengan konfirmasi di dalam halaman (bukan dialog bawaan browser): klik pertama menampilkan pertanyaan
 * beserta tombol "Ya" dan "Batal" tepat di bawahnya. Fokus pindah ke "Ya"; Esc atau "Batal" menutup.
 */
export function ConfirmButton({
  label,
  confirm,
  confirmLabel = "Ya, lanjutkan",
  onConfirm,
  variant = "outline",
  size = "sm",
  disabled,
}: {
  label: string;
  confirm: string;
  confirmLabel?: string;
  onConfirm: () => void;
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) yes.current?.focus();
  }, [asking]);
  if (!asking)
    return (
      <Button type="button" variant={variant} size={size} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  return (
    <span
      role="alertdialog"
      aria-label={label}
      className="inline-flex max-w-md flex-col gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape") setAsking(false);
      }}
    >
      <span>{confirm}</span>
      <span className="flex flex-wrap gap-2">
        <Button
          ref={yes}
          type="button"
          variant={variant === "outline" || variant === "ghost" ? "default" : variant}
          size={size}
          disabled={disabled}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </Button>
        <Button type="button" variant="ghost" size={size} onClick={() => setAsking(false)}>
          Batal
        </Button>
      </span>
    </span>
  );
}

/** Tombol satu aksi API, dengan konfirmasi di dalam halaman untuk aksi berisiko dan pesan kesalahan di tempat. */
export function ActionButton({
  method = "POST",
  path,
  body,
  label,
  pendingLabel,
  confirm,
  variant = "outline",
  size = "sm",
  onSuccess,
}: {
  method?: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  label: string;
  pendingLabel?: string;
  confirm?: string;
  variant?: Variant;
  size?: Size;
  onSuccess?: (data: unknown) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = () => {
    setError(null);
    start(async () => {
      const res = await apiSend(method, path, body);
      if (!res.ok) return setError(res.error.message);
      onSuccess?.(res.data);
      router.refresh();
    });
  };
  return (
    <span className="inline-flex flex-col gap-1">
      {confirm && !pending ? (
        <ConfirmButton label={label} confirm={confirm} onConfirm={run} variant={variant} size={size} />
      ) : (
        <Button type="button" variant={variant} size={size} disabled={pending} onClick={run}>
          {pending ? (pendingLabel ?? "Memproses…") : label}
        </Button>
      )}
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}

const INVITATION_EMAIL_TEXT: Record<InvitationCreated["emailStatus"], { title: (email: string) => string; hint: string }> = {
  SENT: {
    title: (email) => `Undangan sudah dikirim ke ${email}`,
    hint: "Minta penerima memeriksa kotak masuk (dan folder spam). Bila email tidak sampai, salin tautan di bawah dan kirimkan lewat kanal resmi sekolah.",
  },
  FAILED: {
    title: (email) => `Email undangan ke ${email} gagal dikirim`,
    hint: "Salin tautan di bawah dan kirimkan lewat kanal resmi sekolah, atau coba buat tautan baru nanti.",
  },
  DISABLED: {
    title: (email) => `Tautan undangan untuk ${email}`,
    hint: "Pengiriman email belum diatur di server ini. Salin tautan di bawah dan kirimkan lewat kanal resmi sekolah.",
  },
};

/** Menampilkan hasil undangan: status email dan tautan cadangan untuk disalin (hanya ditampilkan sekali). */
export function InvitationLink({ invitation, onClose }: { invitation: InvitationCreated; onClose?: () => void }) {
  const url = typeof window === "undefined" ? invitation.invitePath : `${window.location.origin}${invitation.invitePath}`;
  const [copied, setCopied] = useState(false);
  const text = INVITATION_EMAIL_TEXT[invitation.emailStatus] ?? INVITATION_EMAIL_TEXT.DISABLED;
  const failed = invitation.emailStatus === "FAILED";
  return (
    <div role="status" className={`flex flex-col gap-2 rounded-lg border p-3 text-sm ${failed ? "border-destructive/40 bg-destructive/5" : "border-primary/30 bg-primary/5"}`}>
      <p className="font-medium">{text.title(invitation.email)}</p>
      <p className="text-xs text-muted-foreground">
        {text.hint} Tautan hanya ditampilkan sekali dan berlaku sampai {formatDateTime(invitation.expiresAt)}.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input readOnly value={url} aria-label="Tautan undangan" className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(url).catch(() => undefined);
            setCopied(true);
          }}
        >
          {copied ? "Tersalin" : "Salin tautan"}
        </Button>
        {onClose && (
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Tutup
          </Button>
        )}
      </div>
    </div>
  );
}
