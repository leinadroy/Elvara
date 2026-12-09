"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import {
  ADJUSTMENT_KIND_LABELS,
  AdjustmentSchema,
  ApprovalDecisionSchema,
  DIRECTION_LABELS,
  DISCOUNT_KIND_LABELS,
  DiscountSchema,
  FEE_CATEGORY_LABELS,
  FEE_FREQUENCY_LABELS,
  FeeItemSchema,
  FeePlanSchema,
  FinanceSettingSchema,
  PAYMENT_CHANNEL_LABELS,
  PAYMENT_PROOF_MAX_MB,
  PAYMENT_PURPOSE_LABELS,
  SettlementCreateSchema,
  SettlementPaidSchema,
  TRANSPORT_SKIP_LABELS,
  WALLET_TOPUP_MIN,
  WalletLimitSchema,
  PeriodCloseSchema,
  RecordPaymentSchema,
  RefundPaidSchema,
  RefundSchema,
  RejectSchema,
  RevokeSchema,
  SingleInvoiceSchema,
  TransferConfirmationSchema,
  VoidRequestSchema,
  type ApprovalKind,
  type BillingPreview,
  type FeeItemView,
  type FinanceSettingView,
  type FinanceStudentHit,
  type InvoiceRow,
  type ReconImportResult,
  type ReconRow,
  type TransportBillingPreview,
} from "@smart-school/contracts";
import { ActionButton } from "@/components/actions";
import { FileUploadButton } from "@/components/file-upload-button";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { rupiah } from "@/components/services/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGetClient, apiSend } from "@/lib/api-client";
import { selectClass } from "@/lib/ui";

const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const todayLocal = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
const invoiceOptions = (rows: InvoiceRow[]) => rows.map((i) => ({ value: i.id, label: `${i.number} · ${i.title} · sisa ${rupiah(i.balance)}` }));

function ErrorText({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null;
}

/** Tombol tampil/sembunyi untuk form kecil di halaman detail. */
function Toggle({ label, children, variant = "outline" }: { label: string; children: (close: () => void) => React.ReactNode; variant?: "outline" | "default" | "ghost" }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button type="button" size="sm" variant={variant} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border bg-muted/30 p-3">
      <p className="text-sm font-medium">{label}</p>
      {children(() => setOpen(false))}
      <button type="button" className="self-start text-xs text-muted-foreground underline" onClick={() => setOpen(false)}>
        Tutup
      </button>
    </div>
  );
}

// ───────────── Pengaturan dan katalog ─────────────

export function SettingsForm({ setting }: { setting: FinanceSettingView }) {
  return (
    <InlineForm
      method="PUT"
      path="/finance/settings"
      schema={FinanceSettingSchema}
      submitLabel="Simpan pengaturan"
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <TextField name="bankName" label="Nama bank" errors={e} defaultValue={setting.bankName} />
          <TextField name="accountNumber" label="Nomor rekening sekolah" errors={e} defaultValue={setting.accountNumber} />
          <TextField name="accountHolder" label="Atas nama" errors={e} defaultValue={setting.accountHolder} />
          <TextField name="reminderDaysBefore" label="Pengingat (hari sebelum jatuh tempo)" type="number" inputMode="numeric" errors={e} defaultValue={setting.reminderDaysBefore} description="0 = tanpa pengingat sebelum jatuh tempo." />
          <div className="sm:col-span-2">
            <TextAreaField name="instructions" label="Petunjuk pembayaran untuk wali" errors={e} defaultValue={setting.instructions} />
          </div>
        </>
      )}
    />
  );
}

const categoryOptions = Object.entries(FEE_CATEGORY_LABELS).map(([value, label]) => ({ value, label }));

export function FeeItemForm({ item }: { item?: FeeItemView }) {
  return (
    <InlineForm
      method={item ? "PUT" : "POST"}
      path={item ? `/finance/fee-items/${item.id}` : "/finance/fee-items"}
      schema={FeeItemSchema}
      submitLabel={item ? "Simpan" : "Tambah jenis biaya"}
      resetOnSuccess={!item}
      booleans={["isActive"]}
      fields={(e) => (
        <>
          <TextField name="code" label="Kode" required errors={e} defaultValue={item?.code} placeholder="SPP" />
          <TextField name="name" label="Nama" required errors={e} defaultValue={item?.name} />
          <SelectField name="category" label="Kategori" required errors={e} defaultValue={item?.category ?? "TUITION"} options={categoryOptions} />
          <TextField name="description" label="Keterangan" errors={e} defaultValue={item?.description} />
          <CheckboxField name="isActive" label="Aktif" defaultChecked={item?.isActive ?? true} />
        </>
      )}
    />
  );
}

export function EditFeeItem({ item }: { item: FeeItemView }) {
  return <Toggle label="Ubah">{() => <FeeItemForm item={item} />}</Toggle>;
}

export function FeePlanForm({ items, years, grades }: { items: FeeItemView[]; years: { id: string; name: string }[]; grades: { id: string; name: string }[] }) {
  const gradeKeys = grades.map((g) => `grade_${g.id}`);
  return (
    <InlineForm
      path="/finance/fee-plans"
      schema={FeePlanSchema}
      submitLabel="Buat rencana biaya"
      booleans={gradeKeys}
      transform={(v) => {
        const out: Record<string, unknown> = { ...v, gradeLevelIds: grades.filter((g) => v[`grade_${g.id}`]).map((g) => g.id) };
        for (const k of gradeKeys) delete out[k];
        return out;
      }}
      fields={(e) => (
        <>
          <TextField name="name" label="Nama rencana" required errors={e} placeholder="SPP 2026/2027" />
          <SelectField name="feeItemId" label="Jenis biaya" required errors={e} options={items.filter((i) => i.isActive).map((i) => ({ value: i.id, label: `${i.code} · ${i.name}` }))} placeholder="Pilih" />
          <SelectField name="academicYearId" label="Tahun ajaran" required errors={e} options={years.map((y) => ({ value: y.id, label: y.name }))} defaultValue={years[0]?.id} />
          <SelectField name="frequency" label="Frekuensi" required errors={e} defaultValue="MONTHLY" options={Object.entries(FEE_FREQUENCY_LABELS).map(([value, label]) => ({ value, label }))} />
          <TextField name="amount" label="Nominal per tagihan (Rp)" type="number" inputMode="numeric" required errors={e} />
          <fieldset className="flex flex-col gap-1 sm:col-span-2 lg:col-span-3">
            <legend className="text-sm">Tingkat (kosongkan untuk semua tingkat)</legend>
            <div className="flex flex-wrap gap-3">
              {grades.map((g) => (
                <CheckboxField key={g.id} name={`grade_${g.id}`} label={g.name} />
              ))}
            </div>
          </fieldset>
        </>
      )}
    />
  );
}

// ───────────── Penerbitan tagihan ─────────────

export function BillingWizard({ plans }: { plans: { id: string; name: string; frequency: string; amount: number }[] }) {
  const router = useRouter();
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [period, setPeriod] = useState(todayLocal().slice(0, 7));
  const [dueDate, setDueDate] = useState(`${todayLocal().slice(0, 7)}-10`);
  const [preview, setPreview] = useState<BillingPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = useId();
  const plan = plans.find((p) => p.id === planId);
  const hint = plan?.frequency === "MONTHLY" ? "Format YYYY-MM, mis. 2026-12." : plan?.frequency === "SEMESTER" ? "S1 atau S2." : "Isi ONCE.";
  const run = (publish: boolean) =>
    start(async () => {
      setError(null);
      setDone(null);
      const body = { planId, period, dueDate, ...(publish ? { expectedCount: preview?.rows.length ?? 0 } : {}) };
      const res = await apiSend<BillingPreview & { created: number; skipped: number; total: number }>("POST", publish ? "/finance/billing/publish" : "/finance/billing/preview", body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe && fe !== res.error.message ? `${res.error.message} ${fe}` : res.error.message);
      }
      if (publish) {
        setPreview(null);
        setDone(`${res.data.created} tagihan terbit (${rupiah(res.data.total)}); ${res.data.skipped} siswa dilewati.`);
        router.refresh();
      } else setPreview(res.data);
    });
  if (!plans.length) return <p className="text-sm text-muted-foreground">Belum ada rencana biaya aktif. Buat dulu di Jenis &amp; rencana biaya.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-plan`} className="text-sm font-medium">Rencana biaya</label>
          <select id={`${id}-plan`} className={selectClass} value={planId} onChange={(e) => { setPlanId(e.target.value); setPreview(null); }}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>{p.name} · {rupiah(p.amount)}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-period`} className="text-sm font-medium">Periode</label>
          <Input id={`${id}-period`} value={period} onChange={(e) => { setPeriod(e.target.value); setPreview(null); }} aria-describedby={`${id}-hint`} />
          <span id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</span>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-due`} className="text-sm font-medium">Jatuh tempo</label>
          <Input id={`${id}-due`} type="date" value={dueDate} onChange={(e) => { setDueDate(e.target.value); setPreview(null); }} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending || !planId} onClick={() => run(false)}>
          {pending && !preview ? "Menghitung…" : "Lihat pratinjau"}
        </Button>
        {preview && preview.rows.length > 0 && (
          <Button type="button" size="sm" disabled={pending} onClick={() => run(true)}>
            {pending ? "Menerbitkan…" : `Terbitkan ${preview.rows.length} tagihan`}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
      {done && <p role="status" className="text-sm font-medium text-emerald-700">{done}</p>}
      {preview && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            <strong>{preview.plan.name}</strong> · {preview.periodLabel} · jatuh tempo {preview.dueDate} · {preview.totals.count} tagihan, total {rupiah(preview.totals.amount)}
            {preview.totals.discount > 0 && ` (potongan keringanan ${rupiah(preview.totals.discount)})`}
          </p>
          {preview.rows.length > 0 ? (
            <div className="max-h-96 overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <caption className="sr-only">Pratinjau tagihan</caption>
                <thead className="sticky top-0 bg-muted text-left">
                  <tr><th className="px-2 py-2">Siswa</th><th className="px-2 py-2">Rombel</th><th className="px-2 py-2 text-right">Tarif</th><th className="px-2 py-2 text-right">Keringanan</th><th className="px-2 py-2 text-right">Tagihan</th></tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.id} className="border-t">
                      <td className="px-2 py-1.5">{r.fullName} <span className="text-xs text-muted-foreground">{r.nis}</span></td>
                      <td className="px-2 py-1.5">{r.classCode ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{rupiah(r.gross)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.discount ? rupiah(r.discount) : "—"}</td>
                      <td className="px-2 py-1.5 text-right font-medium tabular-nums">{rupiah(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Tidak ada tagihan baru: semua siswa sasaran sudah ditagih atau dibebaskan.</p>
          )}
          {preview.skipped.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer">{preview.skipped.length} siswa dilewati</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {preview.skipped.map((s) => (
                  <li key={s.id}>{s.fullName} ({s.classCode ?? "—"}): {s.reason === "ALREADY_BILLED" ? `sudah ditagih ${s.invoiceNumber}` : "dibebaskan penuh oleh keringanan"}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────── Rekening siswa ─────────────

export function RecordPaymentForm({ studentId, openInvoices }: { studentId: string; openInvoices: InvoiceRow[] }) {
  const [key, setKey] = useState(newKey);
  return (
    <InlineForm
      path="/finance/payments"
      schema={RecordPaymentSchema}
      submitLabel="Catat pembayaran"
      transform={(v) => ({ ...v, studentId, idempotencyKey: key })}
      onSuccess={() => setKey(newKey())}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="purpose" label="Untuk" required errors={e} defaultValue="INVOICE" options={Object.entries(PAYMENT_PURPOSE_LABELS).map(([value, label]) => ({ value, label }))} description={`Isi saldo kantin (min. ${rupiah(WALLET_TOPUP_MIN)}) tidak dipakai untuk tagihan.`} />
          <SelectField name="channel" label="Cara bayar" required errors={e} defaultValue="CASH" options={Object.entries(PAYMENT_CHANNEL_LABELS).map(([value, label]) => ({ value, label }))} />
          <TextField name="amount" label="Nominal (Rp)" type="number" inputMode="numeric" required errors={e} defaultValue={openInvoices[0]?.balance} />
          <TextField name="paidOn" label="Tanggal bayar" type="date" required errors={e} defaultValue={todayLocal()} />
          <SelectField name="invoiceId" label="Untuk tagihan" errors={e} options={invoiceOptions(openInvoices)} placeholder="Otomatis (jatuh tempo paling awal)" description="Diabaikan untuk isi saldo kantin." />
          <TextField name="externalRef" label="Referensi transfer" errors={e} description="Wajib untuk transfer: nomor referensi di mutasi bank." />
          <TextField name="payerName" label="Nama penyetor" errors={e} />
          <div className="sm:col-span-2 lg:col-span-3">
            <TextField name="note" label="Catatan" errors={e} />
          </div>
        </>
      )}
    />
  );
}

export function SingleInvoiceForm({ studentId, items }: { studentId: string; items: FeeItemView[] }) {
  return (
    <InlineForm
      path="/finance/invoices"
      schema={SingleInvoiceSchema}
      submitLabel="Buat tagihan"
      transform={(v) => ({ ...v, studentId })}
      fields={(e) => (
        <>
          <SelectField name="feeItemId" label="Jenis biaya" required errors={e} options={items.filter((i) => i.isActive).map((i) => ({ value: i.id, label: i.name }))} placeholder="Pilih" />
          <TextField name="description" label="Uraian" required errors={e} placeholder="Seragam olahraga" />
          <TextField name="amount" label="Nominal (Rp)" type="number" inputMode="numeric" required errors={e} />
          <TextField name="dueDate" label="Jatuh tempo" type="date" required errors={e} />
        </>
      )}
    />
  );
}

export function DiscountForm({ studentId, items }: { studentId: string; items: FeeItemView[] }) {
  return (
    <InlineForm
      path="/finance/discounts"
      schema={DiscountSchema}
      submitLabel="Ajukan keringanan"
      transform={(v) => ({ ...v, studentId })}
      fields={(e) => (
        <>
          <SelectField name="feeItemId" label="Jenis biaya" errors={e} options={items.map((i) => ({ value: i.id, label: i.name }))} placeholder="Semua jenis biaya" />
          <SelectField name="kind" label="Jenis potongan" required errors={e} defaultValue="PERCENT" options={Object.entries(DISCOUNT_KIND_LABELS).map(([value, label]) => ({ value, label }))} />
          <TextField name="value" label="Nilai (% atau Rp)" type="number" inputMode="numeric" required errors={e} />
          <TextField name="validFrom" label="Berlaku mulai" type="date" required errors={e} defaultValue={todayLocal()} />
          <TextField name="validTo" label="Berlaku sampai" type="date" errors={e} description="Kosongkan bila tanpa batas." />
          <div className="sm:col-span-2 lg:col-span-3">
            <TextField name="reason" label="Alasan" required errors={e} />
          </div>
        </>
      )}
    />
  );
}

// ───────────── Tagihan ─────────────

export function AdjustmentForm({ invoiceId }: { invoiceId: string }) {
  return (
    <Toggle label="Ajukan pengurangan atau pembatalan">
      {() => (
        <InlineForm
          path={`/finance/invoices/${invoiceId}/adjustments`}
          schema={AdjustmentSchema}
          submitLabel="Kirim ke kepala sekolah"
          className="grid gap-3 sm:grid-cols-3"
          fields={(e) => (
            <>
              <SelectField name="kind" label="Jenis" required errors={e} defaultValue="REDUCTION" options={Object.entries(ADJUSTMENT_KIND_LABELS).map(([value, label]) => ({ value, label }))} />
              <TextField name="amount" label="Nominal pengurangan (Rp)" type="number" inputMode="numeric" errors={e} description="Tidak dipakai untuk pembatalan." />
              <TextField name="reason" label="Alasan" required errors={e} />
            </>
          )}
        />
      )}
    </Toggle>
  );
}

// ───────────── Pembayaran ─────────────

export function PaymentActions({ id, status, voidRequested, credit, canManage, hasProof, topupRefundable = 0 }: { id: string; status: string; voidRequested: boolean; credit: number; canManage: boolean; hasProof: boolean; topupRefundable?: number }) {
  if (!canManage) return null;
  const topup = topupRefundable > 0;
  const refundCap = topup ? topupRefundable : credit;
  return (
    <div className="flex flex-wrap items-start gap-2">
      {status === "PENDING" && (
        <>
          <ActionButton path={`/finance/payments/${id}/verify`} label="Verifikasi: dana sudah masuk" variant="default" confirm="Pastikan dana dengan nominal ini sudah terlihat di mutasi rekening sekolah. Lanjutkan verifikasi?" />
          <Toggle label="Tolak konfirmasi">
            {() => (
              <InlineForm path={`/finance/payments/${id}/reject`} schema={RejectSchema} submitLabel="Tolak" className="grid gap-3" fields={(e) => <TextField name="reason" label="Alasan (dikirim ke wali)" required errors={e} />} />
            )}
          </Toggle>
        </>
      )}
      {status === "CONFIRMED" && !voidRequested && (
        <Toggle label="Ajukan pembatalan pembayaran">
          {() => (
            <InlineForm path={`/finance/payments/${id}/void-request`} schema={VoidRequestSchema} submitLabel="Kirim ke kepala sekolah" className="grid gap-3" fields={(e) => <TextField name="reason" label="Alasan (mis. salah siswa, dicatat dua kali)" required errors={e} />} />
          )}
        </Toggle>
      )}
      {status === "CONFIRMED" && !voidRequested && refundCap > 0 && (
        <Toggle label={topup ? "Ajukan refund saldo kantin" : "Ajukan refund dari saldo"}>
          {() => (
            <InlineForm
              path="/finance/refunds"
              schema={RefundSchema}
              submitLabel="Kirim ke kepala sekolah"
              transform={(v) => ({ ...v, paymentId: id })}
              className="grid gap-3 sm:grid-cols-3"
              fields={(e) => (
                <>
                  <TextField name="amount" label={`Nominal (maks. ${rupiah(refundCap)})`} type="number" inputMode="numeric" required errors={e} defaultValue={refundCap} description={topup ? "Tidak melebihi saldo kantin siswa saat ini; saldo dipotong saat diajukan dan kembali bila ditolak." : undefined} />
                  <SelectField name="method" label="Cara pengembalian" required errors={e} defaultValue="BANK_TRANSFER" options={Object.entries(PAYMENT_CHANNEL_LABELS).map(([value, label]) => ({ value, label }))} />
                  <TextField name="reason" label="Alasan" required errors={e} />
                </>
              )}
            />
          )}
        </Toggle>
      )}
      {(status === "PENDING" || status === "CONFIRMED") && <FileUploadButton path={`/finance/payments/${id}/proof`} label={hasProof ? "Ganti bukti" : "Unggah bukti"} maxMb={PAYMENT_PROOF_MAX_MB} hint={`JPG, PNG, atau PDF, maks. ${PAYMENT_PROOF_MAX_MB} MB.`} />}
    </div>
  );
}

export function RefundPaidForm({ id }: { id: string }) {
  return (
    <Toggle label="Tandai sudah dibayarkan" variant="default">
      {() => (
        <InlineForm
          path={`/finance/refunds/${id}/paid`}
          schema={RefundPaidSchema}
          submitLabel="Simpan"
          className="grid gap-3 sm:grid-cols-2"
          fields={(e) => (
            <>
              <TextField name="paidOn" label="Tanggal dibayarkan" type="date" required errors={e} defaultValue={todayLocal()} />
              <TextField name="paidRef" label="Referensi (no. transfer/kas)" errors={e} />
            </>
          )}
        />
      )}
    </Toggle>
  );
}

export function RevokeDiscountForm({ id }: { id: string }) {
  return (
    <Toggle label="Cabut">
      {() => <InlineForm path={`/finance/discounts/${id}/revoke`} schema={RevokeSchema} submitLabel="Cabut keringanan" className="grid gap-3" fields={(e) => <TextField name="reason" label="Alasan pencabutan" required errors={e} />} />}
    </Toggle>
  );
}

// ───────────── Persetujuan ─────────────

export function DecisionButtons({ kind, id }: { kind: ApprovalKind; id: string }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ActionButton path={`/finance/approvals/${kind}/${id}`} body={{ decision: "APPROVE" }} label="Setujui" variant="default" confirm="Setujui pengajuan ini? Keputusan tercatat atas nama Anda." />
      <Toggle label="Tolak">
        {() => (
          <InlineForm
            path={`/finance/approvals/${kind}/${id}`}
            schema={ApprovalDecisionSchema}
            submitLabel="Tolak pengajuan"
            transform={(v) => ({ ...v, decision: "REJECT" })}
            className="grid gap-3"
            fields={(e) => <TextField name="note" label="Alasan penolakan (dikirim ke pengaju)" required errors={e} />}
          />
        )}
      </Toggle>
    </div>
  );
}

export function PeriodCloseForm({ defaultPeriod }: { defaultPeriod: string }) {
  return (
    <InlineForm
      path="/finance/periods"
      schema={PeriodCloseSchema}
      submitLabel="Tutup periode"
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <TextField name="period" label="Bulan (YYYY-MM)" required errors={e} defaultValue={defaultPeriod} />
          <TextField name="note" label="Catatan" errors={e} />
        </>
      )}
    />
  );
}

// ───────────── Rekonsiliasi ─────────────

export function ReconImportForm() {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const id = useId();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReconImportResult | null>(null);
  const upload = () =>
    start(async () => {
      setError(null);
      setResult(null);
      const file = ref.current?.files?.[0];
      if (!file) return setError("Pilih berkas CSV mutasi dulu.");
      if (file.size > 2 * 1024 * 1024) return setError("Berkas terlalu besar (maks. 2 MB).");
      const res = await apiSend<ReconImportResult>("POST", "/finance/reconciliation/import", { fileName: file.name, csv: await file.text() });
      if (!res.ok) return setError(res.error.fieldErrors?.csv?.[0] ? `${res.error.message} ${res.error.fieldErrors.csv[0]}` : res.error.message);
      setResult(res.data);
      if (ref.current) ref.current.value = "";
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-sm font-medium">Berkas CSV mutasi rekening</label>
          <input id={id} ref={ref} type="file" accept=".csv,text/csv" className="text-sm" />
        </div>
        <Button type="button" size="sm" disabled={pending} onClick={upload}>{pending ? "Mengimpor…" : "Impor mutasi"}</Button>
      </div>
      <ErrorText error={error} />
      {result && (
        <div role="status" className="rounded-lg border bg-muted/30 p-3 text-sm">
          {result.imported} baris diimpor: {result.matched} cocok otomatis, {result.unmatched} perlu diperiksa. {result.skippedDuplicate} baris sudah pernah diimpor; {result.ignoredDebit} baris debit diabaikan.
          {result.errors.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-destructive">
              {result.errors.map((x) => <li key={x.line}>Baris {x.line}: {x.message}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Pencarian siswa (nama/NIS) untuk dipilih di form klien. */
function StudentSearch({ onPick }: { onPick: (s: FinanceStudentHit) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<FinanceStudentHit[]>([]);
  const [pending, start] = useTransition();
  const search = () =>
    start(async () => {
      const res = await apiGetClient<FinanceStudentHit[]>(`/finance/students?q=${encodeURIComponent(q)}`);
      setHits(res.ok ? res.data : []);
    });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor={id} className="text-xs text-muted-foreground">Cari siswa (nama atau NIS)</label>
          <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }} />
        </div>
        <Button type="button" size="sm" variant="secondary" disabled={pending || q.trim().length < 2} onClick={search}>Cari</Button>
      </div>
      {hits.length > 0 && (
        <ul className="flex flex-col divide-y rounded-lg border text-sm">
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => onPick(h)}>
                {h.fullName} <span className="text-xs text-muted-foreground">{h.nis} · {h.classCode ?? "—"} · sisa tagihan {rupiah(h.outstanding)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ReconRowActions({ row, canManage }: { row: ReconRow; canManage: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [student, setStudent] = useState<FinanceStudentHit | null>(null);
  const [note, setNote] = useState("");
  const decide = (body: Record<string, unknown>) =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", `/finance/reconciliation/${row.id}/decision`, body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe && fe !== res.error.message ? `${res.error.message} ${fe}` : res.error.message);
      }
      router.refresh();
    });
  if (!canManage) return null;
  if (row.status === "MATCHED" || row.status === "IGNORED")
    return (
      <span className="flex flex-col gap-1">
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => decide({ action: "UNLINK" })}>{row.status === "MATCHED" ? "Lepas tautan" : "Batalkan abaikan"}</Button>
        <ErrorText error={error} />
      </span>
    );
  return (
    <div className="flex flex-col gap-2">
      {row.candidates.map((c) => (
        <Button key={c.id} type="button" size="sm" variant="outline" disabled={pending} onClick={() => decide({ action: "LINK", paymentId: c.id })}>
          Tautkan ke {c.number ?? "konfirmasi"} · {c.student.fullName} · {c.paidOn}
        </Button>
      ))}
      <Toggle label="Catat sebagai pembayaran siswa">
        {() => (
          <div className="flex flex-col gap-2">
            {student ? (
              <p className="text-sm">Siswa: <strong>{student.fullName}</strong> ({student.nis}) <button type="button" className="text-xs underline" onClick={() => setStudent(null)}>ganti</button></p>
            ) : (
              <StudentSearch onPick={setStudent} />
            )}
            <Button type="button" size="sm" disabled={pending || !student} onClick={() => decide({ action: "CREATE", studentId: student?.id, note: note || null })}>
              Catat {rupiah(row.amount)} untuk siswa ini
            </Button>
          </div>
        )}
      </Toggle>
      <Toggle label="Abaikan baris" variant="ghost">
        {() => (
          <div className="flex items-end gap-2">
            <Input aria-label="Catatan mengapa diabaikan" placeholder="mis. dana hibah, bukan pembayaran siswa" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button type="button" size="sm" disabled={pending} onClick={() => decide({ action: "IGNORE", note })}>Abaikan</Button>
          </div>
        )}
      </Toggle>
      <ErrorText error={error} />
    </div>
  );
}

// ───────────── Portal wali ─────────────

export function TransferConfirmForm({ studentId, invoices, topup = false }: { studentId: string; invoices: InvoiceRow[]; topup?: boolean }) {
  const [key, setKey] = useState(newKey);
  const [created, setCreated] = useState<string | null>(null);
  if (created)
    return (
      <div role="status" className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
        <p className="font-medium">Konfirmasi terkirim. Tata usaha akan memeriksanya terhadap mutasi rekening sekolah{topup ? "; saldo kantin bertambah setelah diverifikasi" : ""}.</p>
        <p>Lampirkan bukti transfer bila ada (opsional):</p>
        <FileUploadButton path={`/finance/payments/${created}/proof`} label="Unggah bukti transfer" maxMb={PAYMENT_PROOF_MAX_MB} hint={`JPG, PNG, atau PDF, maks. ${PAYMENT_PROOF_MAX_MB} MB.`} />
        <button type="button" className="self-start text-xs underline" onClick={() => setCreated(null)}>Kirim konfirmasi lain</button>
      </div>
    );
  return (
    <InlineForm<{ id: string }>
      path="/finance/portal/transfers"
      schema={TransferConfirmationSchema}
      submitLabel={topup ? "Kirim konfirmasi isi saldo" : "Kirim konfirmasi transfer"}
      transform={(v) => ({ ...v, studentId, idempotencyKey: key, purpose: topup ? "CANTEEN_TOPUP" : "INVOICE" })}
      onSuccess={(d) => {
        setCreated(d.id);
        setKey(newKey());
      }}
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          {!topup && <SelectField name="invoiceId" label="Untuk tagihan" errors={e} options={invoiceOptions(invoices)} placeholder="Tagihan jatuh tempo paling awal" />}
          <TextField name="amount" label="Nominal ditransfer (Rp)" type="number" inputMode="numeric" required errors={e} defaultValue={topup ? undefined : invoices[0]?.balance} description={topup ? `Minimal ${rupiah(WALLET_TOPUP_MIN)}.` : undefined} />
          <TextField name="paidOn" label="Tanggal transfer" type="date" required errors={e} defaultValue={todayLocal()} />
          <TextField name="payerName" label="Nama pengirim / bank pengirim" required errors={e} />
          <TextField name="externalRef" label="No. referensi transfer" errors={e} description="Bila tertera di bukti transfer." />
          <TextField name="note" label="Catatan" errors={e} />
        </>
      )}
    />
  );
}

export function ProofLink({ id }: { id: string }) {
  return (
    <Link href={`/api/v1/finance/payments/${id}/proof`} target="_blank" rel="noopener" className="text-sm underline">
      Lihat bukti
    </Link>
  );
}

/** Batas harian saldo kantin untuk pesanan yang dibuat siswa sendiri (FR-42.6). Kosongkan untuk tanpa batas. */
export function WalletLimitForm({ studentId, dailyLimit }: { studentId: string; dailyLimit: number | null }) {
  return (
    <InlineForm
      path="/finance/wallets/limit"
      schema={WalletLimitSchema}
      submitLabel="Simpan batas"
      resetOnSuccess={false}
      cancelable={false}
      transform={(v) => ({ ...v, studentId })}
      className="grid gap-3 sm:max-w-xs"
      fields={(e) => <TextField name="dailyLimit" label="Batas jajan harian (Rp)" type="number" inputMode="numeric" errors={e} defaultValue={dailyLimit ?? undefined} description="Berlaku untuk pesanan yang dibuat anak sendiri. Kosongkan bila tanpa batas." />}
    />
  );
}

// ───────────── Tagihan antar-jemput (FR-42.2) ─────────────

export function TransportBillingWizard({ items }: { items: { id: string; name: string }[] }) {
  const router = useRouter();
  const [feeItemId, setFeeItemId] = useState(items[0]?.id ?? "");
  const [period, setPeriod] = useState(todayLocal().slice(0, 7));
  const [dueDate, setDueDate] = useState(`${todayLocal().slice(0, 7)}-10`);
  const [preview, setPreview] = useState<TransportBillingPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = useId();
  const reset = () => setPreview(null);
  const run = (publish: boolean) =>
    start(async () => {
      setError(null);
      setDone(null);
      const body = { feeItemId, period, dueDate, ...(publish ? { expectedCount: preview?.rows.length ?? 0 } : {}) };
      const res = await apiSend<TransportBillingPreview & { created: number; total: number }>("POST", publish ? "/finance/transport-billing/publish" : "/finance/transport-billing/preview", body);
      if (!res.ok) {
        const fe = res.error.fieldErrors ? Object.values(res.error.fieldErrors).flat()[0] : null;
        return setError(fe && fe !== res.error.message ? `${res.error.message} ${fe}` : res.error.message);
      }
      if (publish) {
        setPreview(null);
        setDone(`${res.data.created} tagihan antar-jemput terbit (${rupiah(res.data.total)}).`);
        router.refresh();
      } else setPreview(res.data);
    });
  if (!items.length) return <p className="text-sm text-muted-foreground">Belum ada jenis biaya berkategori Antar-jemput. Buat dulu di Jenis &amp; rencana biaya.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-item`} className="text-sm font-medium">Jenis biaya</label>
          <select id={`${id}-item`} className={selectClass} value={feeItemId} onChange={(e) => { setFeeItemId(e.target.value); reset(); }}>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-period`} className="text-sm font-medium">Bulan</label>
          <Input id={`${id}-period`} type="month" value={period} onChange={(e) => { setPeriod(e.target.value); reset(); }} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-due`} className="text-sm font-medium">Jatuh tempo</label>
          <Input id={`${id}-due`} type="date" value={dueDate} onChange={(e) => { setDueDate(e.target.value); reset(); }} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pending || !feeItemId} onClick={() => run(false)}>{pending && !preview ? "Menghitung…" : "Lihat pratinjau"}</Button>
        {preview && preview.rows.length > 0 && (
          <Button type="button" size="sm" disabled={pending} onClick={() => run(true)}>{pending ? "Menerbitkan…" : `Terbitkan ${preview.rows.length} tagihan`}</Button>
        )}
      </div>
      <ErrorText error={error} />
      {done && <p role="status" className="text-sm font-medium text-emerald-700">{done}</p>}
      {preview && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            <strong>{preview.feeItem.name}</strong> · {preview.periodLabel} · jatuh tempo {preview.dueDate} · {preview.totals.count} tagihan, total {rupiah(preview.totals.amount)}
            {preview.totals.discount > 0 && ` (potongan keringanan ${rupiah(preview.totals.discount)})`}
          </p>
          {preview.rows.length > 0 ? (
            <div className="max-h-96 overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <caption className="sr-only">Pratinjau tagihan antar-jemput</caption>
                <thead className="sticky top-0 bg-muted text-left">
                  <tr><th className="px-2 py-2">Siswa</th><th className="px-2 py-2">Rute</th><th className="px-2 py-2">Arah</th><th className="px-2 py-2 text-right">Tarif</th><th className="px-2 py-2 text-right">Keringanan</th><th className="px-2 py-2 text-right">Tagihan</th></tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.id} className="border-t">
                      <td className="px-2 py-1.5">{r.fullName} <span className="text-xs text-muted-foreground">{r.nis} · {r.classCode ?? "—"}</span></td>
                      <td className="px-2 py-1.5">{r.route.code} · {r.route.name}</td>
                      <td className="px-2 py-1.5">{DIRECTION_LABELS[r.direction]}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{rupiah(r.gross)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{r.discount ? rupiah(r.discount) : "—"}</td>
                      <td className="px-2 py-1.5 text-right font-medium tabular-nums">{rupiah(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Tidak ada tagihan baru untuk bulan ini.</p>
          )}
          {preview.skipped.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer">{preview.skipped.length} siswa dilewati</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {preview.skipped.map((x) => (
                  <li key={x.id}>{x.fullName} ({x.classCode ?? "—"}){x.route ? ` · ${x.route}` : ""}: {TRANSPORT_SKIP_LABELS[x.reason]}{x.invoiceNumber ? ` ${x.invoiceNumber}` : ""}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────── Setoran kios (FR-42.8) ─────────────

export function SettlementCreateForm({ tenants }: { tenants: { id: string; name: string; unsettledAmount: number }[] }) {
  const open = tenants.filter((t) => t.unsettledAmount > 0);
  if (!open.length) return <p className="text-sm text-muted-foreground">Tidak ada pesanan saldo yang belum disetor.</p>;
  return (
    <InlineForm
      path="/finance/canteen-settlements"
      schema={SettlementCreateSchema}
      submitLabel="Buat setoran"
      className="grid gap-3 sm:grid-cols-3"
      fields={(e) => (
        <>
          <SelectField name="tenantId" label="Kios" required errors={e} defaultValue={open[0]!.id} options={open.map((t) => ({ value: t.id, label: `${t.name} · ${rupiah(t.unsettledAmount)}` }))} />
          <TextField name="untilDate" label="Pesanan sampai tanggal" type="date" required errors={e} defaultValue={todayLocal()} />
          <TextField name="note" label="Catatan" errors={e} />
        </>
      )}
    />
  );
}

export function SettlementActions({ id }: { id: string }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <Toggle label="Tandai sudah dibayarkan" variant="default">
        {() => (
          <InlineForm
            path={`/finance/canteen-settlements/${id}/paid`}
            schema={SettlementPaidSchema}
            submitLabel="Simpan"
            className="grid gap-3 sm:grid-cols-2"
            fields={(e) => (
              <>
                <TextField name="paidOn" label="Tanggal dibayarkan" type="date" required errors={e} defaultValue={todayLocal()} />
                <TextField name="paidRef" label="Referensi (no. transfer / kas)" errors={e} />
              </>
            )}
          />
        )}
      </Toggle>
      <ActionButton path={`/finance/canteen-settlements/${id}/cancel`} label="Batalkan setoran" confirm="Batalkan setoran ini? Pesanan di dalamnya kembali berstatus belum disetor." />
    </div>
  );
}
