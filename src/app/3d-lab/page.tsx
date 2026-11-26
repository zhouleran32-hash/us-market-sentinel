import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { ThreeLabClient } from "@/components/three/ThreeLabClient";
import { getUiPreferences } from "@/lib/preferences";
import { loadThreeLabPayload } from "@/lib/three/store";

export const dynamic = "force-dynamic";

export default async function ThreeLabPage() {
  const [prefs, payload] = await Promise.all([getUiPreferences(), loadThreeLabPayload()]);

  return (
    <ShellPageWrapper>
      <ThreeLabClient initialData={payload} timezone={prefs.timezone} />
    </ShellPageWrapper>
  );
}
