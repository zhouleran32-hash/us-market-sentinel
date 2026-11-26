import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { QuantLabOverviewClient } from "@/components/quant/QuantLabOverviewClient";
import { getUiPreferences } from "@/lib/preferences";
import { loadQuantOverviewPayload } from "@/lib/quant/store";

export const dynamic = "force-dynamic";

export default async function QuantLabPage() {
  const [prefs, payload] = await Promise.all([getUiPreferences(), loadQuantOverviewPayload()]);

  return (
    <ShellPageWrapper>
      <QuantLabOverviewClient initialData={payload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
