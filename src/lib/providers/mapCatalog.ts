import type { KzMap, Page } from "../types";

type ReadPage = (offset: number, limit: number) => Promise<Page<KzMap>>;

// Publish a snapshot only once the API's entire result set has arrived.
export function createMapCatalog(readPage: ReadPage) {
  let snapshot: KzMap[] | undefined;
  let refreshAt = 0;
  let pending: Promise<KzMap[]> | undefined;

  async function refresh() {
    const maps = new Map<number, KzMap>();
    let total: number | undefined;
    do {
      const batch = await readPage(maps.size, 100);
      total ??= batch.total;
      if (!Number.isSafeInteger(total) || total <= 0 || batch.total !== total ||
          !Array.isArray(batch.values) || !batch.values.length) {
        throw new Error("Incomplete or changing CS2KZ map catalog");
      }
      for (const map of batch.values) {
        if (!Number.isInteger(map?.id) || maps.has(map.id) ||
            typeof map.name !== "string" || !Array.isArray(map.courses)) {
          throw new Error("Invalid or duplicate CS2KZ map");
        }
        maps.set(map.id, map);
      }
    } while (maps.size < total);
    if (maps.size !== total) throw new Error("Unexpected CS2KZ map count");

    snapshot = [...maps.values()].filter(map => map.state?.toLowerCase() !== "invalid");
    refreshAt = Date.now() + 60_000;
    return snapshot;
  }

  return async () => {
    if (snapshot && Date.now() < refreshAt) return snapshot;
    pending ??= refresh().catch(error => {
      if (!snapshot) throw error;
      console.warn("Keeping previous CS2KZ map catalog", error);
      refreshAt = Date.now() + 10_000;
      return snapshot;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
