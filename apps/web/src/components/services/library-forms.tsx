"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  BORROWER_KIND_LABELS,
  BookCopySchema,
  CatalogItemSchema,
  COPY_CONDITION_LABELS,
  LibraryPolicySchema,
  type BookCopyView,
  type BorrowerOption,
  type CopyCondition,
  type LibraryPolicyView,
} from "@smart-school/contracts";
import { ActionButton, ConfirmButton } from "@/components/actions";
import { TextField } from "@/components/form";
import { InlineForm } from "@/components/inline-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiGetClient, apiSend } from "@/lib/api-client";
import { formatDate } from "@/lib/format";

const selectCls = "h-8 rounded-md border bg-background px-2 text-sm";

export function CatalogItemForm() {
  const [dup, setDup] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <InlineForm<{ id: string; duplicateIsbn: boolean }>
        path="/library/items"
        schema={CatalogItemSchema}
        submitLabel="Tambah judul"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        onSuccess={(d) => setDup(d.duplicateIsbn)}
        fields={(e) => (
          <>
            <TextField name="title" label="Judul" required errors={e} />
            <TextField name="author" label="Penulis" errors={e} />
            <TextField name="publisher" label="Penerbit" errors={e} />
            <TextField name="publishedYear" label="Tahun terbit" type="number" inputMode="numeric" errors={e} />
            <TextField name="isbn" label="ISBN" errors={e} description="10 atau 13 digit; tanda hubung boleh." />
            <TextField name="category" label="Kategori" errors={e} placeholder="mis. Novel, Sains" />
          </>
        )}
      />
      {dup && <p role="status" className="text-xs text-primary">Perhatian: ISBN ini sudah dipakai judul lain. Periksa apakah judulnya ganda.</p>}
    </div>
  );
}

export function CopyForm({ itemId }: { itemId: string }) {
  return (
    <InlineForm
      path={`/library/items/${itemId}/copies`}
      schema={BookCopySchema}
      submitLabel="Tambah eksemplar"
      className="grid gap-3 sm:grid-cols-2"
      fields={(e) => (
        <>
          <TextField name="barcode" label="Barcode" required errors={e} description="Ketik atau pindai label eksemplar." />
          <TextField name="location" label="Lokasi rak" errors={e} placeholder="mis. Rak A3" />
        </>
      )}
    />
  );
}

/** Ubah kondisi atau tarik/kembalikan eksemplar ke koleksi. */
export function CopyActions({ copy }: { copy: BookCopyView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const patch = (body: Record<string, unknown>) =>
    start(async () => {
      setError(null);
      const res = await apiSend("PATCH", `/library/copies/${copy.id}`, body);
      if (!res.ok) return setError(res.error.message);
      router.refresh();
    });
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <select aria-label={`Kondisi eksemplar ${copy.barcode}`} defaultValue={copy.condition} disabled={pending} onChange={(e) => patch({ condition: e.target.value })} className={selectCls}>
          {Object.entries(COPY_CONDITION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {copy.status === "AVAILABLE"
          ? <ConfirmButton label="Tarik" size="xs" disabled={pending || !!copy.onLoan} confirm={`Tarik eksemplar ${copy.barcode} dari koleksi?`} confirmLabel="Ya, tarik" onConfirm={() => patch({ status: "WITHDRAWN" })} />
          : <Button type="button" variant="outline" size="xs" disabled={pending} onClick={() => patch({ status: "AVAILABLE" })}>Kembalikan ke koleksi</Button>}
      </span>
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

/** Peminjaman: pindai barcode, cari peminjam (siswa/pegawai aktif), simpan. */
export function CheckoutForm() {
  const router = useRouter();
  const [barcode, setBarcode] = useState("");
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<BorrowerOption[]>([]);
  const [chosen, setChosen] = useState<BorrowerOption | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (chosen || q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const res = await apiGetClient<BorrowerOption[]>(`/library/borrowers?q=${encodeURIComponent(q.trim())}`);
      if (res.ok) setOptions(res.data);
    }, 250);
    return () => clearTimeout(t);
  }, [q, chosen]);

  const submit = () =>
    start(async () => {
      setError(null);
      setDone(null);
      if (!barcode.trim() || !chosen) return setError("Isi barcode dan pilih peminjam.");
      const res = await apiSend<{ dueOn: string; title: string; borrower: string }>("POST", "/library/loans", { barcode: barcode.trim(), borrowerPersonId: chosen.personId });
      if (!res.ok) return setError(res.error.message);
      setDone(`"${res.data.title}" dipinjam ${res.data.borrower} sampai ${formatDate(res.data.dueOn)}.`);
      setBarcode("");
      setChosen((c) => (c ? { ...c, activeLoans: c.activeLoans + 1 } : c));
      router.refresh();
    });

  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Barcode eksemplar</span>
          <Input value={barcode} onChange={(e) => setBarcode(e.target.value)} autoComplete="off" placeholder="mis. BK-0001" />
        </label>
        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor="borrower-q" className="font-medium">Peminjam</label>
          {chosen ? (
            <span className="flex flex-wrap items-center gap-2">
              <span>{chosen.fullName} · {BORROWER_KIND_LABELS[chosen.kind]} {chosen.identifier} · {chosen.activeLoans}/{chosen.maxLoans} buku</span>
              <Button type="button" variant="ghost" size="xs" onClick={() => { setChosen(null); setQ(""); setOptions([]); }}>Ganti</Button>
            </span>
          ) : (
            <>
              <Input id="borrower-q" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder="Ketik nama, NIS, atau nomor pegawai" />
              {q.trim().length >= 2 && (
                <ul className="max-h-48 overflow-y-auto rounded-md border bg-background text-sm" aria-label="Hasil pencarian peminjam">
                  {options.length ? options.map((o) => (
                    <li key={o.personId}>
                      <button type="button" className="w-full px-2 py-1.5 text-left hover:bg-muted" onClick={() => { setChosen(o); setOptions([]); }}>
                        {o.fullName} <span className="text-xs text-muted-foreground">· {BORROWER_KIND_LABELS[o.kind]} {o.identifier} · {o.activeLoans}/{o.maxLoans} buku</span>
                      </button>
                    </li>
                  )) : <li className="px-2 py-1.5 text-muted-foreground">Tidak ada siswa/pegawai aktif yang cocok.</li>}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Menyimpan…" : "Pinjamkan"}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { setBarcode(""); setQ(""); setOptions([]); setChosen(null); setError(null); setDone(null); }}>Batal</Button>
        {done && <span role="status" className="text-xs text-muted-foreground">{done}</span>}
        {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      </div>
    </form>
  );
}

/** Pengembalian dengan kondisi buku; menampilkan denda bila terlambat. */
export function ReturnLoan({ loanId, label }: { loanId: string; label: string }) {
  const router = useRouter();
  const [condition, setCondition] = useState<CopyCondition>("GOOD");
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = () =>
    start(async () => {
      setError(null);
      const res = await apiSend<{ lateDays: number; fine: number; reserved: boolean }>("POST", `/library/loans/${loanId}/return`, { condition });
      if (!res.ok) return setError(res.error.message);
      setMsg(`${res.data.fine ? `Terlambat ${res.data.lateDays} hari, denda dicatat.` : "Dikembalikan."}${res.data.reserved ? " Simpan eksemplar ini untuk antrean reservasi." : ""}`);
      router.refresh();
    });
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <select aria-label={`Kondisi saat kembali ${label}`} value={condition} onChange={(e) => setCondition(e.target.value as CopyCondition)} className={selectCls}>
          {Object.entries(COPY_CONDITION_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <Button type="button" size="xs" disabled={pending} onClick={run}>{pending ? "Memproses…" : "Kembalikan"}</Button>
        <ActionButton path={`/library/loans/${loanId}/renew`} label="Perpanjang" size="xs" variant="ghost" />
      </span>
      {msg && <span role="status" className="text-xs text-muted-foreground">{msg}</span>}
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

export function SettleFine({ fineId }: { fineId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const waive = () =>
    start(async () => {
      setError(null);
      const res = await apiSend("POST", `/library/fines/${fineId}/settle`, { action: "WAIVED", note: reason.trim() || null });
      if (!res.ok) return setError(res.error.fieldErrors?.note?.[0] ?? res.error.message);
      router.refresh();
    });
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <ActionButton path={`/library/fines/${fineId}/settle`} body={{ action: "PAID" }} label="Tandai lunas" size="xs" confirm="Denda sudah dibayar tunai?" />
        <Button type="button" variant="ghost" size="xs" onClick={() => setOpen((v) => !v)}>Hapuskan…</Button>
      </span>
      {open && (
        <span className="flex flex-wrap items-center gap-2">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Alasan penghapusan" className="h-8 max-w-xs" aria-label="Alasan penghapusan denda" />
          <Button type="button" size="xs" variant="outline" disabled={pending} onClick={waive}>Hapuskan denda</Button>
        </span>
      )}
      {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

export function PolicyForm({ policy }: { policy: LibraryPolicyView }) {
  return (
    <InlineForm
      method="PUT"
      path="/library/policies"
      schema={LibraryPolicySchema}
      submitLabel={`Simpan kebijakan ${BORROWER_KIND_LABELS[policy.borrowerKind].toLowerCase()}`}
      resetOnSuccess={false}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      transform={(v) => ({ ...v, borrowerKind: policy.borrowerKind })}
      fields={(e) => (
        <>
          <TextField name="maxLoans" label="Kuota buku" type="number" inputMode="numeric" defaultValue={policy.maxLoans} errors={e} />
          <TextField name="loanDays" label="Lama pinjam (hari)" type="number" inputMode="numeric" defaultValue={policy.loanDays} errors={e} />
          <TextField name="maxRenewals" label="Perpanjangan (kali)" type="number" inputMode="numeric" defaultValue={policy.maxRenewals} errors={e} />
          <TextField name="finePerDay" label="Denda per hari (Rp)" type="number" inputMode="numeric" defaultValue={policy.finePerDay} errors={e} />
        </>
      )}
    />
  );
}
