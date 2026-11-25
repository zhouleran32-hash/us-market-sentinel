import { HistoryClient } from "@/components/history/HistoryClient";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { getHistoryEpisodesPayload } from "@/lib/risk/history-cache";

export const dynamic = "force-dynamic";

export default function HistoryPage() {
  const data = getHistoryEpisodesPayload();

  return (
    <ShellPageWrapper>
      <HistoryClient
        mode={data.mode}
        bundle={data.bundle}
        initialEpisodes={data.episodes}
        spxLongHistory={data.spxLongHistory}
      />
    </ShellPageWrapper>
  );
}
