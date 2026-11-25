import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { PortfolioClient } from "@/components/portfolio/PortfolioClient";
import { loadPortfolioDashboardPayload } from "@/lib/opportunities/store";
import { getUiPreferences } from "@/lib/preferences";

export const dynamic = "force-dynamic";

export default async function PortfolioPage() {
  const [prefs, payload] = await Promise.all([getUiPreferences(), loadPortfolioDashboardPayload()]);

  return (
    <ShellPageWrapper>
      <PortfolioClient initialPayload={payload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
