import { notFound } from "next/navigation";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { QuantModelDetailClient } from "@/components/quant/QuantModelDetailClient";
import { getUiPreferences } from "@/lib/preferences";
import { loadQuantModelDetailPayload } from "@/lib/quant/store";

export const dynamic = "force-dynamic";

export default async function QuantModelDetailPage(context: {
  params: Promise<{ modelId: string }>;
}) {
  const { modelId } = await context.params;
  const [prefs, detail] = await Promise.all([
    getUiPreferences(),
    loadQuantModelDetailPayload(modelId),
  ]);

  if (!detail) {
    notFound();
  }

  return (
    <ShellPageWrapper>
      <QuantModelDetailClient initialDetail={detail} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
