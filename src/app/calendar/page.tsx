import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { CalendarClient } from "@/components/calendar/CalendarClient";
import { loadCalendarDashboardPayload } from "@/lib/calendar/events";
import { getUiPreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export default async function CalendarPage() {
  const [prefs, payload] = await Promise.all([
    getUiPreferences(),
    Promise.resolve(loadCalendarDashboardPayload()),
  ]);

  return (
    <ShellPageWrapper>
      <CalendarClient initialPayload={payload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
