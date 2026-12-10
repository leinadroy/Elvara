"use client";

import { useEffect } from "react";

/**
 * Gulir ke elemen `#hash` setelah konten yang dimuat lewat Suspense tampil.
 * Browser hanya mencari anchor saat halaman pertama dibuka, sebelum bagian itu ada.
 */
export function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, []);
  return null;
}
