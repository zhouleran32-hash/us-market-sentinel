import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { OpportunitiesClient } from "@/components/opportunities/OpportunitiesClient";
import { loadOpportunitiesDashboardPayload } from "@/lib/opportunities/store";
import { getUiPreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage() {
  const [prefs, payload] = await Promise.all([
    getUiPreferences(),
    loadOpportunitiesDashboardPayload(),
  ]);

  return (
    <ShellPageWrapper>
      <OpportunitiesClient initialPayload={payload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
