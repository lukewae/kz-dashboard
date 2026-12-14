import { MapsBrowser } from "@/components/MapsBrowser";
import { cs2kzProvider } from "@/lib/providers/cs2kz";

export const dynamic = "force-dynamic";

export default async function MapsPage() {
  const maps = await cs2kzProvider.getAllMaps();

  return (
    <>
      <div className="page-eyebrow">Map library</div>
      <h1 className="page-title">Maps</h1>

      <MapsBrowser maps={maps} />
    </>
  );
}
