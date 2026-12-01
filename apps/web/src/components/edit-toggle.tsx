"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Tombol "Ubah" yang membuka form di tempat. Form tetap terbuka setelah disimpan agar hasilnya terlihat; tutup dengan "Tutup". */
export function EditToggle({ label = "Ubah", children, size = "xs" }: { label?: string; children: ReactNode; size?: "xs" | "sm" }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button type="button" variant="outline" size={size} onClick={() => setOpen(true)}>
        {label}
      </Button>
    );
  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border bg-muted/40 p-3">
      {children}
      <div>
        <Button type="button" variant="ghost" size="xs" onClick={() => setOpen(false)}>
          Tutup
        </Button>
      </div>
    </div>
  );
}
