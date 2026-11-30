import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import type { MyStaffAttendance } from "@smart-school/contracts";
import { Picker } from "@/components/academics/picker";
import { ApiErrorState, LoadingBlock, PageHeader } from "@/components/page-states";
import { AttendanceDays, monthOptions } from "@/components/staff/r3a-bits";
import { apiGet, flatParams } from "@/lib/api-server";

export const metadata: Metadata = { title: "Kehadiran pegawai" };

type EmployeeMonth = Omit<MyStaffAttendance, "employee"> & { employee: { id: string; fullName: string; position: string } };

async function Content({ params, searchParams }: PageProps<"/admin/staff-attendance/[employeeId]">) {
  await connection();
  const { employeeId } = await params;
  const sp = flatParams(await searchParams);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const month = sp.month ?? today.slice(0, 7);
  const res = await apiGet<EmployeeMonth>(`/staff-attendance/employees/${encodeURIComponent(employeeId)}?month=${month}`);
  if (!res.ok) return <ApiErrorState status={res.status} error={res.error} />;
  return (
    <>
      <PageHeader title={res.data.employee.fullName} description={res.data.employee.position} back={{ href: "/admin/staff-attendance", label: "Rekap harian" }} />
      <Picker action={`/admin/staff-attendance/${employeeId}`} fields={[{ name: "month", label: "Bulan", value: month, options: monthOptions(today) }]} />
      <AttendanceDays days={res.data.days} />
    </>
  );
}

export default function EmployeeAttendancePage(props: PageProps<"/admin/staff-attendance/[employeeId]">) {
  return <Suspense fallback={<LoadingBlock rows={6} />}><Content {...props} /></Suspense>;
}
