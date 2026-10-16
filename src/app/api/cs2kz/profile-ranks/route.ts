import { sanitizeSteamId } from "@/lib/format";
import { KzPlayer, KzRecord, Mode, Page } from "@/lib/types";

const API_BASE_URL = "https://api.cs2kz.org";
const CACHE_SECONDS = 5 * 60;

interface WrHolder {
  id: string;
  name: string;
  count: number;
}

function isSteamId(value: string): boolean {
  return /^STEAM_[0-5]:[01]:\d+$/i.test(value) || /^\d{10,20}$/.test(value);
}

function parseMode(value: string | null): Mode {
  return value === "vanilla" ? "vanilla" : "classic";
}

async function getPage<T>(path: string): Promise<Page<T>> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Accept: "application/json" },
    next: { revalidate: CACHE_SECONDS },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`CS2KZ request failed (${response.status}) for ${path}`);
  return response.json() as Promise<Page<T>>;
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const steamId = sanitizeSteamId(searchParams.get("steamId") ?? "");
  const mode = parseMode(searchParams.get("mode"));
  if (!isSteamId(steamId)) {
    return Response.json({ error: "Invalid Steam ID" }, { status: 400 });
  }

  const playersQuery = new URLSearchParams({
    sort_by: mode === "classic" ? "ckz-rating" : "vnl-rating",
    limit: "1000",
    offset: "0",
  });
  // Keep this URL identical to the WR-holder endpoint so Next's persistent
  // data cache shares one upstream aggregation across both features.
  const recordsQuery = new URLSearchParams({
    mode,
    top: "true",
    max_rank: "1",
    limit: "1000",
    offset: "0",
    ranked: "true",
  });

  try {
    const [players, worldRecords] = await Promise.all([
      getPage<KzPlayer>(`/players?${playersQuery.toString()}`),
      getPage<KzRecord>(`/records?${recordsQuery.toString()}`),
    ]);

    const overallIndex = players.values.findIndex(
      (player) => sanitizeSteamId(player.id) === steamId
    );
    const holders = new Map<string, WrHolder>();
    for (const record of worldRecords.values) {
      if (!record.player?.id) continue;
      const id = sanitizeSteamId(record.player.id);
      const current = holders.get(id);
      if (current) current.count += 1;
      else holders.set(id, { id, name: record.player.name || id, count: 1 });
    }
    const sortedHolders = Array.from(holders.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name);
    });
    const wrIndex = sortedHolders.findIndex((holder) => holder.id === steamId);

    return Response.json(
      {
        overallRank: overallIndex >= 0 ? overallIndex + 1 : null,
        wrLeaderboardRank: wrIndex >= 0 ? wrIndex + 1 : null,
      },
      {
        headers: {
          "Cache-Control": `public, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=3600`,
        },
      }
    );
  } catch (error) {
    console.error(`Failed to load ${mode} profile ranks for ${steamId}:`, error);
    return Response.json(
      { error: "Profile ranks are temporarily unavailable" },
      { status: 502, headers: { "Cache-Control": "private, no-store" } }
    );
  }
}
