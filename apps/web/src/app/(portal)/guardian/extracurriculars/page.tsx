import type { Metadata } from "next";
import { Suspense } from "react";
import { ChildTabs, resolveChild } from "@/components/attendance/child-picker";
import { LoadingBlock, PageHeader } from "@/components/page-states";
import { MyExtracurricularList } from "@/components/services/my-extracurriculars";
import { flatParams } from "@/lib/api-server";

export const metadata: Metadata = { title: "Ekstrakurikuler anak" };

async function Content({ searchParams }: PageProps<"/guardian/extracurriculars">) {
  const requested = flatParams(await searchParams).studentId;
  const { children, chosen } = await resolveChild(requested);
  const studentId = requested ?? chosen?.studentId;
  return (
    <>
      <ChildTabs basePath="/guardian/extracurriculars" items={children} chosenId={studentId ?? null} />
      {studentId && <MyExtracurricularList studentId={studentId} canAct={false} />}
    </>
  );
}

export default function GuardianExtracurricularsPage(props: PageProps<"/guardian/extracurriculars">) {
  return (
    <>
      <PageHeader title="Ekstrakurikuler anak" description="Status pendaftaran dan kehadiran latihan ekstrakurikuler anak." />
      <Suspense fallback={<LoadingBlock rows={4} />}><Content {...props} /></Suspense>
    </>
  );
}
