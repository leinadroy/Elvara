-- FR-35.1: pola kerja jaga malam (jam selesai ≤ jam mulai = selesai keesokan harinya). Jam sama tetap ditolak.
ALTER TABLE "work_schedule" DROP CONSTRAINT "work_schedule_time_range";
ALTER TABLE "work_schedule" ADD CONSTRAINT "work_schedule_time_range" CHECK ("endTime" <> "startTime");
