import type { Metadata } from "next";
import { Suspense } from "react";
import { PortalActivities } from "@/components/grading/portal-activities";
import { LoadingBlock, PageHeader } from "@/components/page-states";

export const metadata: Metadata = { title: "Tugas saya" };

export default function StudentActivitiesPage() {
  return <><PageHeader title="Tugas saya" /><Suspense fallback={<LoadingBlock rows={4} />}><PortalActivities /></Suspense></>;
}
