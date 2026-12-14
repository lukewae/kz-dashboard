"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatRank, formatRelativeTime, formatTime, getMapImageUrl, getNextPlayerRank, getPlayerRank, getRankColor, getRecordTimestamp, getTierInfo, resolveCanonicalTier, sanitizeSteamId } from "@/lib/format";
import { KzMap, KzPlayer, KzRecord, KzServer, KzSteamProfile, Mode, Tier } from "@/lib/types";
import { useUserSteamId } from "@/lib/useUserSteamId";
import { useFavoriteServers } from "@/lib/useFavoriteServers";
import { CountryFlag, formatLocation, normalizeServerGeo, ServerMapThumb } from "@/components/ServersBrowser";
import { MapRoulette } from "@/components/MapRoulette";
import { PlayerActivityWidget } from "@/components/PlayerActivityWidget";
import { getCachedUserProfile, setCachedUserProfile } from "@/lib/userProfileCache";
import { getCachedRecentWorldRecords, getPlayerRecordsDirect, getPlayerSummaryDirect, getRecentWorldRecordsDirect, getSteamAvatarsDirect } from "@/lib/clientCs2kz";

export function OverviewDashboard({
  mode,
  recentWrs: initialRecentWrs,
  topPointsPlayers,
  allMaps,
  allServers = [],
}: {
  mode: Mode;
  recentWrs: KzRecord[];
  topPointsPlayers: KzPlayer[];
  allMaps: KzMap[];
  allServers?: KzServer[];
}) {
  const { userSteamId } = useUserSteamId();
  // Keep the first client render identical to SSR. The tracked ID is restored
  // from cookie/localStorage only after hydration has completed.
  const [isHydrated, setIsHydrated] = useState(false);
  useEffect(() => setIsHydrated(true), []);
  const hydratedSteamId = isHydrated ? userSteamId : "";
  const [avatarsMap, setAvatarsMap] = useState<Record<string, string>>({});
  const [recentWrs, setRecentWrs] = useState(initialRecentWrs);
  const [recentWrsLoading, setRecentWrsLoading] = useState(initialRecentWrs.length === 0);
  const [userRecords, setUserRecords] = useState<KzRecord[]>([]);
  const [userRecordsLoading, setUserRecordsLoading] = useState(false);
  const { isFavorite, toggleFavorite, favorites } = useFavoriteServers();
  const [favoritesOpen, setFavoritesOpen] = useState<boolean>();
  const isFavoritesOpen = favoritesOpen ?? favorites.length > 0;
  const [copiedServerId, setCopiedServerId] = useState<number | null>(null);

  // Recent WRs are useful secondary content, but the upstream endpoint can be
  // slow. Load it after the page is interactive instead of blocking first paint.
  useEffect(() => {
    let active = true;
    const cachedRecords = getCachedRecentWorldRecords(mode, 5);
    const immediateRecords = initialRecentWrs.length > 0 ? initialRecentWrs : cachedRecords;
    setRecentWrs(immediateRecords);
    setRecentWrsLoading(immediateRecords.length === 0);
    getRecentWorldRecordsDirect(mode, 5)
      .then((records) => {
        if (!active) return;
        if (records.length > 0) setRecentWrs(records);
      })
      .catch((error) => console.error("Failed to refresh recent world records:", error))
      .finally(() => {
        if (active) setRecentWrsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialRecentWrs, mode]);

  const favoriteServersList = useMemo(() => {
    return allServers.filter((s) => isFavorite(s.id));
  }, [allServers, isFavorite, favorites]);

  const copyServerConnect = (server: KzServer) => {
    const connectCmd = `connect ${server.host}:${server.port}`;
    navigator.clipboard.writeText(connectCmd);
    setCopiedServerId(server.id);
    setTimeout(() => {
      setCopiedServerId((prev) => (prev === server.id ? null : prev));
    }, 2000);
  };
  const [isIncompleteOpen, setIsIncompleteOpen] = useState(false);

  // Initialize immediately from cached localStorage if available to avoid flash of Steam ID / missing pfp
  const [currentUserData, setCurrentUserData] = useState<{
    player: KzPlayer | null;
    steamProfile: KzSteamProfile | null;
    loading: boolean;
  }>(() => {
    const cached = getCachedUserProfile("");
    if (cached) {
      return {
        player: {
          id: cached.steamId,
          name: cached.name,
          ckz_rating: cached.ckz_rating ?? 0,
          vnl_rating: cached.vnl_rating ?? 0,
          first_joined_at: cached.first_joined_at ?? "",
        } as KzPlayer,
        steamProfile: {
          id: cached.steamId,
          name: cached.name,
          avatar_url: cached.avatarUrl,
          profile_url: `https://steamcommunity.com/profiles/${cached.steamId}`,
        },
        loading: false,
      };
    }
    return {
      player: null,
      steamProfile: null,
      loading: false,
    };
  });

  // Collect all unique Steam IDs visible on this page to batch fetch their avatars
  const visibleSteamIds = useMemo(() => {
    const ids = new Set<string>();
    if (userSteamId) ids.add(sanitizeSteamId(userSteamId));

    recentWrs.slice(0, 5).forEach((r) => {
      if (r.player?.id) ids.add(sanitizeSteamId(r.player.id));
    });

    topPointsPlayers.slice(0, 10).forEach((p) => {
      if (p.id) ids.add(sanitizeSteamId(p.id));
    });

    return Array.from(ids);
  }, [recentWrs, topPointsPlayers, userSteamId]);

  // Fetch avatars for all visible players
  useEffect(() => {
    if (visibleSteamIds.length === 0) return;

    let isMounted = true;
    getSteamAvatarsDirect(visibleSteamIds, (data) => {
      if (isMounted) setAvatarsMap((prev) => ({ ...prev, ...data }));
    })
      .catch((err) => console.error("Failed to load avatars:", err));
    return () => {
      isMounted = false;
    };
  }, [visibleSteamIds]);

  // Fetch tracked user summary dynamically (with instant cache fill)
  useEffect(() => {
    if (!userSteamId) {
      setCurrentUserData({ player: null, steamProfile: null, loading: false });
      return;
    }

    const cleanId = sanitizeSteamId(userSteamId);
    const cached = getCachedUserProfile(cleanId);
    if (cached) {
      setCurrentUserData((prev) => ({
        ...prev,
        player: {
          id: cached.steamId,
          name: cached.name,
          ckz_rating: cached.ckz_rating ?? (prev.player?.ckz_rating ?? 0),
          vnl_rating: cached.vnl_rating ?? (prev.player?.vnl_rating ?? 0),
          first_joined_at: cached.first_joined_at ?? (prev.player?.first_joined_at ?? ""),
        },
        steamProfile: {
          id: cached.steamId,
          name: cached.name,
          avatar_url: cached.avatarUrl,
          profile_url: `https://steamcommunity.com/profiles/${cached.steamId}`,
        },
      }));
    }

    let isMounted = true;
    setCurrentUserData((prev) => ({ ...prev, loading: true }));

    getPlayerSummaryDirect(cleanId)
      .then((data) => {
        if (!isMounted) return;
        if (data) {
          setCurrentUserData({
            player: data.player,
            steamProfile: data.steamProfile,
            loading: false,
          });

          const name = data.steamProfile?.name || data.player?.name;
          const avatarUrl = data.steamProfile?.avatar_url;
          if (name && avatarUrl) {
            setCachedUserProfile({
              steamId: cleanId,
              name,
              avatarUrl,
              ckz_rating: data.player?.ckz_rating ?? undefined,
              vnl_rating: data.player?.vnl_rating ?? undefined,
              first_joined_at: data.player?.first_joined_at,
            });
          }
        } else {
          setCurrentUserData({ player: null, steamProfile: null, loading: false });
        }
      })
      .catch((err) => {
        console.error("Failed to load user summary:", err);
        if (isMounted) setCurrentUserData({ player: null, steamProfile: null, loading: false });
      });

    return () => {
      isMounted = false;
    };
  }, [userSteamId]);

  // Fetch tracked user's records for incomplete calculation
  useEffect(() => {
    if (!userSteamId) {
      setUserRecords([]);
      return;
    }

    let isMounted = true;
    setUserRecordsLoading(true);

    getPlayerRecordsDirect(userSteamId, mode)
      .then((records) => {
        if (!isMounted) return;
        setUserRecords(records);
        setUserRecordsLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load user records for overview widget:", err);
        if (isMounted) setUserRecordsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [userSteamId, mode]);

  // Map Image Lookup Map: `${mapName}` -> image_url
  const mapImageMap = useMemo<Record<string, string>>(() => {
    const mapLookup: Record<string, string> = {};
    allMaps.forEach((m) => {
      if (m.image_url) {
        mapLookup[m.name.toLowerCase()] = m.image_url;
      }
    });
    return mapLookup;
  }, [allMaps]);

  // Set of completed course keys: `${mapName}_${courseName}`
  const completedCourseKeys = useMemo<Set<string>>(() => {
    const set = new Set<string>();
    userRecords.forEach((r) => {
      const mapName = r.map?.name ?? "";
      const courseName = r.course?.name ?? "Main";
      set.add(`${mapName.toLowerCase()}_${courseName.toLowerCase()}`);
    });
    return set;
  }, [userRecords]);

  // Incomplete Ranked Courses for active mode
  const incompleteRankedCourses = useMemo(() => {
    const list: {
      id: string;
      mapName: string;
      courseName: string;
      tierKey: Tier | null;
      tierLevel: number;
    }[] = [];

    let totalRankedCount = 0;
    let completedRankedCount = 0;

    allMaps.forEach((m) => {
      if (m.state?.toLowerCase() === "invalid") return;
      m.courses?.forEach((c) => {
        const filt = c.filters?.[mode];
        if (filt?.state !== "ranked") return;

        totalRankedCount += 1;
        const key = `${m.name.toLowerCase()}_${c.name.toLowerCase()}`;
        const isCompleted = completedCourseKeys.has(key);

        if (isCompleted) {
          completedRankedCount += 1;
        } else {
          const tierKey = resolveCanonicalTier(filt?.nub_tier, filt?.pro_tier);
          const lvl = getTierInfo(tierKey).level;
          list.push({
            id: `${m.name}_${c.name}`,
            mapName: m.name,
            courseName: c.name,
            tierKey,
            tierLevel: lvl,
          });
        }
      });
    });

    list.sort((a, b) => {
      if (a.tierLevel !== b.tierLevel) return a.tierLevel - b.tierLevel;
      return a.mapName.localeCompare(b.mapName);
    });

    return {
      items: list,
      total: totalRankedCount,
      completed: completedRankedCount,
      percent: totalRankedCount > 0 ? Math.round((completedRankedCount / totalRankedCount) * 100) : 0,
    };
  }, [allMaps, mode, completedCourseKeys]);

  const cachedUser = getCachedUserProfile(hydratedSteamId);
  const userRating = mode === "classic"
    ? (currentUserData.player?.ckz_rating ?? cachedUser?.ckz_rating)
    : (currentUserData.player?.vnl_rating ?? cachedUser?.vnl_rating);
  const userRankInfo = getPlayerRank(userRating);
  const nextRankGoal = userRating != null ? getNextPlayerRank(userRating) : null;
  const userAvatar = isHydrated && (currentUserData.steamProfile?.avatar_url || cachedUser?.avatarUrl || (hydratedSteamId ? avatarsMap[sanitizeSteamId(hydratedSteamId)] : null));
  const userName = isHydrated && (currentUserData.steamProfile?.name || currentUserData.player?.name || cachedUser?.name || hydratedSteamId);

  const formattedPoints =
    userRating != null
      ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(userRating))
      : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
      {/* 1. Unboxed Scaled-Up Hero Header */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: "24px",
        }}
      >
        {/* Left Side: Avatar + Welcome & Points Stack */}
        {hydratedSteamId ? (
          <div style={{ display: "flex", alignItems: "center", gap: "20px", minWidth: 0 }}>
            {userAvatar ? (
              <img
                src={userAvatar}
                alt={userName || "Player"}
                style={{
                  width: "68px",
                  height: "68px",
                  borderRadius: "10px",
                  border: "1px solid var(--border)",
                  objectFit: "cover",
                  background: "var(--panel)",
                  flexShrink: 0,
                }}
              />
            ) : (
              <div
                style={{
                  width: "68px",
                  height: "68px",
                  borderRadius: "10px",
                  border: "1px solid var(--border)",
                  background: "var(--panel)",
                  color: "var(--text-subtle)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 700,
                  fontSize: "20px",
                  flexShrink: 0,
                }}
              >
                KZ
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
              <h1 style={{ fontSize: "32px", fontWeight: 400, margin: 0, color: "#ffffff", letterSpacing: "-0.015em" }}>
                Welcome back, <span style={{ fontWeight: 600 }}>{userName}</span>
              </h1>

              {formattedPoints && (
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <span
                    style={{
                      fontSize: "15px",
                      color: `color-mix(in srgb, ${userRankInfo.color} 52%, white)`,
                    }}
                  >
                    <span style={{ fontWeight: 700 }}>{formattedPoints}</span>{" "}
                    <span style={{ fontWeight: 400, opacity: 0.9, color: `color-mix(in srgb, ${userRankInfo.color} 52%, white)` }}>Points</span>
                  </span>

                  <span
                    className="tag-badge"
                    style={{
                      fontSize: "var(--type-caption)",
                      fontWeight: 800,
                      color: "#ffffff",
                      backgroundColor: `color-mix(in srgb, ${userRankInfo.color} 40%, var(--bg))`,
                      borderColor: userRankInfo.color,
                      padding: "2px 7px",
                    }}
                  >
                    {userRankInfo.name}
                  </span>

                  {/* Next Rank Threshold Goal (shown only if under Legend rank) */}
                  {nextRankGoal && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        fontSize: "var(--type-control)",
                        color: "var(--text-subtle)",
                      }}
                    >
                      <span style={{ color: "rgba(255, 255, 255, 0.2)" }}>•</span>
                      <span>
                        <strong style={{ color: "#ffffff", fontWeight: 700 }}>
                          {nextRankGoal.pointsNeeded.toLocaleString("en-US")}
                        </strong>{" "}
                        pts til
                      </span>
                      <span
                        className="tag-badge"
                        style={{
                          fontSize: "var(--type-caption)",
                          fontWeight: 800,
                          color: "#ffffff",
                          backgroundColor: `color-mix(in srgb, ${nextRankGoal.nextRank.color} 40%, var(--bg))`,
                          borderColor: nextRankGoal.nextRank.color,
                          padding: "1px 6px",
                          borderRadius: "3px",
                        }}
                      >
                        {nextRankGoal.nextRank.name}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div>
            <h1 style={{ fontSize: "32px", fontWeight: 400, margin: "0 0 6px 0", color: "#ffffff", letterSpacing: "-0.015em" }}>
              <span style={{ fontWeight: 650 }}>Overview</span>
            </h1>
            <p style={{ margin: 0, fontSize: "var(--type-control)", color: "var(--text-muted)" }}>
              Connect Steam to track map completions, ratings and personal records.
            </p>
          </div>
        )}

        {/* Right Side: Mode Switcher + View Profile Button (Positioned down to accompany scaled greeting) */}
        <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", paddingBottom: "4px" }}>
          {/* Mode Switcher */}
          <div className="pill-group">
            <span className="pill-label">Mode:</span>
            <Link
              className={`pill-btn ${mode === "classic" ? "active" : ""}`}
              href="/?mode=classic"
              prefetch={false}
            >
              CLASSIC (CKZ)
            </Link>
            <Link
              className={`pill-btn ${mode === "vanilla" ? "active" : ""}`}
              href="/?mode=vanilla"
              prefetch={false}
            >
              VANILLA (VNL)
            </Link>
          </div>

          {/* Action Button (shown when Steam ID is configured) */}
          {hydratedSteamId && (
            <Link
              href={`/profile/${encodeURIComponent(hydratedSteamId)}?mode=${mode}`}
              prefetch={false}
              className="btn-minimal"
              style={{
                background: "var(--user-blue)",
                color: "#0b1828",
                borderColor: "var(--user-blue)",
                fontWeight: 700,
                padding: "7px 16px",
                borderRadius: "4px",
                fontSize: "var(--type-body)",
              }}
            >
              View Profile ↗
            </Link>
          )}
        </div>
      </div>

      {/* 2. Practice and player activity */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 500px), 1fr))",
          gap: "24px",
          alignItems: "stretch",
        }}
      >
        {/* Left Column: Map Roulette Practice Picker */}
        <div style={{ height: "100%" }}>
          <MapRoulette
            allMaps={allMaps}
            mode={mode}
            userRecords={userRecords}
            userSteamId={hydratedSteamId}
            mapImageMap={mapImageMap}
          />
        </div>

        {hydratedSteamId && <div style={{ height: "100%" }}>
          <PlayerActivityWidget
            userRecords={userRecords}
            userSteamId={hydratedSteamId}
            mode={mode}
            mapImageMap={mapImageMap}
          />
        </div>}
      </div>

      {hydratedSteamId && <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          padding: "16px 20px",
          display: "flex",
          flexDirection: "column",
          gap: isIncompleteOpen ? "14px" : "0px",
          transition: "all 0.2s ease",
        }}
      >
        {/* Widget Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
            cursor: "pointer",
            userSelect: "none",
          }}
          onClick={() => setIsIncompleteOpen((prev) => !prev)}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "22px",
                height: "22px",
                borderRadius: "5px",
                background: isIncompleteOpen ? "rgba(95, 153, 217, 0.2)" : "rgba(255, 255, 255, 0.06)",
                border: `1px solid ${isIncompleteOpen ? "var(--user-blue)" : "var(--border)"}`,
                color: isIncompleteOpen ? "#ffffff" : "var(--user-blue)",
                fontSize: "var(--type-caption)",
                transition: "transform 0.2s ease, background 0.2s ease",
                transform: isIncompleteOpen ? "rotate(180deg)" : "rotate(0deg)",
              }}
            >
              ▼
            </span>

            <h2 className="module-title">
              Unfinished maps
            </h2>
            {hydratedSteamId && (
              <>
                <span style={{ fontSize: "var(--type-body)", color: "var(--text-subtle)" }}>•</span>
                <span style={{ fontSize: "var(--type-body)", color: "#ffffff", fontWeight: 600 }}>
                  {incompleteRankedCourses.items.length} remaining
                </span>
              </>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            {hydratedSteamId ? (
              <>
                <span style={{ fontSize: "var(--type-body)", color: "var(--text-muted)" }}>
                  {incompleteRankedCourses.completed} / {incompleteRankedCourses.total} Completed ({incompleteRankedCourses.percent}%)
                </span>
                <Link
                  href={`/profile/${encodeURIComponent(hydratedSteamId)}?mode=${mode}`}
                  prefetch={false}
                  style={{ fontSize: "var(--type-small)", color: "var(--user-blue)", textDecoration: "none", fontWeight: 600 }}
                  className="hover-underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  View on Profile →
                </Link>
              </>
            ) : (
              <span style={{ fontSize: "var(--type-body)", color: "var(--text-subtle)" }}>
                {mode === "classic" ? "CLASSIC KZ" : "VANILLA KZ"}
              </span>
            )}

            <button aria-expanded={isIncompleteOpen}
              type="button"
              className="btn-minimal"
              style={{
                fontSize: "var(--type-small)",
                padding: "3px 10px",
                fontWeight: 700,
                color: isIncompleteOpen ? "#ffffff" : "var(--text)",
                background: isIncompleteOpen ? "rgba(95, 153, 217, 0.2)" : "rgba(255, 255, 255, 0.06)",
                borderColor: isIncompleteOpen ? "var(--user-blue)" : "var(--border)",
                borderRadius: "5px",
                display: "flex",
                alignItems: "center",
                gap: "5px",
              }}
              onClick={(e) => {
                e.stopPropagation();
                setIsIncompleteOpen((prev) => !prev);
              }}
            >
              <span>{isIncompleteOpen ? "Collapse" : "Expand List"}</span>
              <span style={{ fontSize: "var(--type-caption)", color: "var(--user-blue)" }}>{isIncompleteOpen ? "▲" : "▼"}</span>
            </button>
          </div>
        </div>

        {isIncompleteOpen && (
          <>
            {/* Progress Bar */}
            {hydratedSteamId && incompleteRankedCourses.total > 0 && (
              <div
                style={{
                  width: "100%",
                  height: "4px",
                  background: "rgba(255, 255, 255, 0.06)",
                  borderRadius: "2px",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${incompleteRankedCourses.percent}%`,
                    height: "100%",
                    background: "var(--user-blue)",
                    boxShadow: "0 0 8px rgba(95, 153, 217, 0.4)",
                    transition: "width 0.3s ease",
                  }}
                />
              </div>
            )}

            {/* Unfinished Courses Grid */}
            {hydratedSteamId ? (
              userRecordsLoading ? (
                <div style={{ padding: "20px 0", textAlign: "center", color: "var(--text-subtle)", fontSize: "var(--type-body)" }}>
                  Checking map completion status...
                </div>
              ) : incompleteRankedCourses.items.length > 0 ? (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 200px), 1fr))",
                    gap: "10px",
                    maxHeight: "220px",
                    overflowY: "auto",
                    paddingRight: "4px",
                  }}
                >
                  {incompleteRankedCourses.items.map((course) => {
                    const tierInfo = getTierInfo(course.tierKey);
                    const mapImage = mapImageMap[course.mapName.toLowerCase()] || getMapImageUrl(course.mapName);

                    return (
                      <Link
                        key={course.id}
                        href={`/maps/${encodeURIComponent(course.mapName)}?course=${encodeURIComponent(course.courseName)}&mode=${mode}`}
                        prefetch={false}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                          padding: "7px 10px",
                          background: "var(--panel)",
                          border: "1px solid var(--border)",
                          borderRadius: "6px",
                          textDecoration: "none",
                          transition: "all 0.15s ease",
                        }}
                        className="hover-card-border"
                      >
                        {/* Map Thumbnail */}
                        <div
                          style={{
                            width: "52px",
                            height: "32px",
                            borderRadius: "4px",
                            overflow: "hidden",
                            border: "1px solid var(--border)",
                            background: "#0d0d10",
                            flexShrink: 0,
                          }}
                        >
                          <img
                            src={mapImage}
                            alt={course.mapName}
                            loading="lazy"
                            decoding="async"
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                              display: "block",
                            }}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).src = getMapImageUrl(course.mapName);
                            }}
                          />
                        </div>

                        {/* Info */}
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0, flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                            <span
                              style={{
                                color: "#ffffff",
                                fontWeight: 700,
                                fontSize: "var(--type-body)",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {course.mapName}
                            </span>
                            <span
                              className="tag-badge"
                              style={{
                                padding: "1px 4px",
                                fontSize: "var(--type-caption)",
                                fontWeight: 800,
                                color: "#ffffff",
                                backgroundColor: `color-mix(in srgb, ${tierInfo.color} 40%, var(--bg))`,
                                borderColor: tierInfo.color,
                                flexShrink: 0,
                              }}
                            >
                              {tierInfo.short}
                            </span>
                          </div>
                          <span style={{ fontSize: "var(--type-caption)", color: "var(--text-subtle)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {course.courseName}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <div style={{ padding: "20px 0", textAlign: "center", color: "rgb(74, 222, 128)", fontSize: "var(--type-control)", fontWeight: 600 }}>
                  🏆 All ranked courses completed for this mode!
                </div>
              )
            ) : (
              <div style={{ padding: "16px 0", color: "var(--text-muted)", fontSize: "var(--type-body)" }}>
                Enter your Steam ID to view and track your remaining incomplete maps for practice and completion goals.
              </div>
            )}
          </>
        )}
      </div>}

      {/* 4. Favorite Servers Dropdown Widget */}
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          padding: "16px 20px",
          display: "flex",
          flexDirection: "column",
          gap: isFavoritesOpen ? "14px" : "0px",
          transition: "all 0.2s ease",
        }}
      >
        {/* Widget Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
            cursor: "pointer",
            userSelect: "none",
          }}
          onClick={() => setFavoritesOpen(!isFavoritesOpen)}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "22px",
                height: "22px",
                borderRadius: "5px",
                background: isFavoritesOpen ? "rgba(251, 191, 36, 0.2)" : "rgba(255, 255, 255, 0.06)",
                border: `1px solid ${isFavoritesOpen ? "rgb(251, 191, 36)" : "var(--border)"}`,
                color: isFavoritesOpen ? "rgb(251, 191, 36)" : "var(--text-subtle)",
                fontSize: "var(--type-caption)",
                transition: "transform 0.2s ease, background 0.2s ease",
                transform: isFavoritesOpen ? "rotate(180deg)" : "rotate(0deg)",
              }}
            >
              ▼
            </span>

            <span style={{ fontSize: "15px", color: "rgb(251, 191, 36)" }}>★</span>

            <h2 className="module-title">
              Favorite servers
            </h2>

            <span style={{ fontSize: "var(--type-body)", color: "var(--text-subtle)" }}>•</span>
            <span style={{ fontSize: "var(--type-body)", color: "#ffffff", fontWeight: 600 }}>
              {favoriteServersList.length} {favoriteServersList.length === 1 ? "Server" : "Servers"}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <Link
              href="/servers"
              style={{ fontSize: "var(--type-small)", color: "var(--user-blue)", textDecoration: "none", fontWeight: 600 }}
              className="hover-underline"
              onClick={(e) => e.stopPropagation()}
            >
              Browse All Servers →
            </Link>

            <button aria-expanded={isFavoritesOpen}
              type="button"
              className="btn-minimal"
              style={{
                fontSize: "var(--type-small)",
                padding: "3px 10px",
                fontWeight: 700,
                color: isFavoritesOpen ? "#ffffff" : "var(--text)",
                background: isFavoritesOpen ? "rgba(95, 153, 217, 0.2)" : "rgba(255, 255, 255, 0.06)",
                borderColor: isFavoritesOpen ? "var(--user-blue)" : "var(--border)",
                borderRadius: "5px",
                display: "flex",
                alignItems: "center",
                gap: "5px",
              }}
              onClick={(e) => {
                e.stopPropagation();
                setFavoritesOpen(!isFavoritesOpen);
              }}
            >
              <span>{isFavoritesOpen ? "Collapse" : "Expand"}</span>
              <span style={{ fontSize: "var(--type-caption)", color: "var(--user-blue)" }}>{isFavoritesOpen ? "▲" : "▼"}</span>
            </button>
          </div>
        </div>

        {/* Widget Body */}
        {isFavoritesOpen && (
          <div style={{ paddingTop: "4px" }}>
            {favoriteServersList.length > 0 ? (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 360px), 1fr))",
                  gap: "14px",
                }}
              >
                {favoriteServersList.map((server) => {
                  const a2s = server.a2s_info;
                  const normalized = normalizeServerGeo(server);
                  const currentMap = a2s?.current_map || "unknown";
                  const numPlayers = a2s?.num_players || 0;
                  const maxPlayers = a2s?.max_players || 0;
                  const percent = maxPlayers > 0 ? Math.min(100, Math.round((numPlayers / maxPlayers) * 100)) : 0;
                  const isCopied = copiedServerId === server.id;

                  return (
                    <div
                      key={server.id}
                      style={{
                        background: "var(--panel)",
                        border: "1px solid rgba(251, 191, 36, 0.35)",
                        borderRadius: "var(--radius-sm)",
                        padding: "12px 14px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                      }}
                    >
                      {/* Top row */}
                      <div style={{ display: "grid", gridTemplateColumns: "80px 1fr", gap: "10px", alignItems: "center" }}>
                        <div style={{ width: "80px" }}>
                          <ServerMapThumb mapName={currentMap} serverId={server.id} size="sm" />
                        </div>

                        <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                            <Link
                              href={`/servers/${server.id}`}
                              prefetch={false}
                              style={{
                                fontSize: "var(--type-control)",
                                fontWeight: 700,
                                color: "#ffffff",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                textDecoration: "none",
                              }}
                              className="hover-underline"
                              title={`View ${server.name} server details & player list`}
                            >
                              {server.name}
                            </Link>
                            <button
                              type="button"
                              onClick={() => toggleFavorite(server.id)}
                              style={{
                                background: "transparent",
                                border: "none",
                                cursor: "pointer",
                                fontSize: "14px",
                                color: "rgb(251, 191, 36)",
                                padding: 0,
                              }}
                              title="Remove from favorites"
                            >
                              ★
                            </button>
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "var(--type-small)", color: "var(--text-subtle)" }}>
                            <CountryFlag countryCode={normalized.countryCode} size="sm" />
                            <span style={{ fontWeight: 600 }}>{formatLocation(normalized.countryCode, normalized.region)}</span>
                            <span>•</span>
                            <Link href={`/servers/${server.id}`} prefetch={false} style={{ color: "var(--user-blue)", textDecoration: "none" }} className="hover-underline" title="View server details">
                              {currentMap}
                            </Link>
                          </div>
                        </div>
                      </div>

                      {/* Player Progress Bar */}
                      <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "var(--type-caption)" }}>
                          <span style={{ color: numPlayers > 0 ? "rgb(74, 222, 128)" : "var(--text-subtle)", fontWeight: 600 }}>
                            {numPlayers} / {maxPlayers} Players
                          </span>
                          <span style={{ color: "var(--text-subtle)" }}>{percent}%</span>
                        </div>
                        <div style={{ height: "3px", width: "100%", borderRadius: "1.5px", background: "rgba(255, 255, 255, 0.06)", overflow: "hidden" }}>
                          <div style={{ height: "100%", width: `${percent}%`, background: numPlayers > 0 ? "rgb(74, 222, 128)" : "transparent" }} />
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "6px", alignItems: "center", paddingTop: "4px" }}>
                        <button
                          type="button"
                          onClick={() => copyServerConnect(server)}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "5px",
                            padding: "4px 8px",
                            borderRadius: "3px",
                            fontSize: "var(--type-caption)",
                            fontWeight: 700,
                            background: isCopied ? "rgba(74, 222, 128, 0.2)" : "rgba(255, 255, 255, 0.05)",
                            border: `1px solid ${isCopied ? "rgb(74, 222, 128)" : "var(--border)"}`,
                            color: isCopied ? "rgb(74, 222, 128)" : "#ffffff",
                            cursor: "pointer",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                          title="Copy connect command"
                        >
                          <span>{isCopied ? "✓" : "📋"}</span>
                          <span>{isCopied ? "Copied!" : `connect ${server.host}:${server.port}`}</span>
                        </button>

                        <a
                          href={`steam://connect/${server.host}:${server.port}`}
                          className="btn-minimal"
                          style={{
                            padding: "4px 10px",
                            fontSize: "var(--type-caption)",
                            fontWeight: 700,
                            background: "var(--user-blue)",
                            borderColor: "var(--user-blue)",
                            color: "#0b1828",
                            textDecoration: "none",
                          }}
                        >
                          Join ↗
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                style={{
                  padding: "20px 0",
                  textAlign: "center",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "8px",
                  color: "var(--text-subtle)",
                }}
              >
                <div style={{ fontSize: "20px", color: "rgb(251, 191, 36)" }}>☆</div>
                <div style={{ fontSize: "var(--type-control)", color: "#ffffff", fontWeight: 600 }}>No favorite servers added yet</div>
                <p style={{ fontSize: "var(--type-small)", margin: 0, maxWidth: "420px", color: "var(--text-muted)" }}>
                  Star servers on the <Link href="/servers" style={{ color: "var(--user-blue)", textDecoration: "none", fontWeight: 600 }}>Servers page</Link> to monitor them directly from your dashboard.
                </p>
                <Link href="/servers" className="btn-minimal" style={{ marginTop: "6px", fontSize: "var(--type-small)", padding: "5px 12px" }}>
                  Browse Servers →
                </Link>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Main Split Section: Recent World Records (Left) & Top Players by Rating (Right) */}
      <div
        className="overview-split-grid"
        style={{
          display: "grid",
          gap: "28px",
          alignItems: "start",
        }}
      >
        {/* Left Column: Recent World Records (Compact Individual Cards) */}
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "6px", paddingBottom: "2px" }}>
            <h2 className="module-title">
              Recent World Records
            </h2>
            <Link
              href={`/leaderboards?mode=${mode}`}
              style={{ fontSize: "var(--type-small)", color: "var(--text-subtle)", textDecoration: "none" }}
              className="hover-underline"
            >
              All Leaderboards →
            </Link>
          </div>

          {/* Individual Compact WR Cards Stack */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {recentWrs.slice(0, 5).map((r) => {
              const mapName = r.map?.name ?? "Unknown Map";
              const courseName = r.course?.name ?? "Main";
              const isPro = r.teleports === 0;
              const tierKey = resolveCanonicalTier(r.course?.nub_tier, r.course?.pro_tier);
              const tierInfo = getTierInfo(tierKey);
              const cleanPlayerId = r.player?.id ? sanitizeSteamId(r.player.id) : null;
              const playerAvatar = cleanPlayerId ? avatarsMap[cleanPlayerId] : null;
              const recordDate = getRecordTimestamp(r.id);
              const relativeTime = formatRelativeTime(recordDate);
              const mapImage = mapImageMap[mapName.toLowerCase()] || getMapImageUrl(mapName);
              const isCurrentUser =
                !!hydratedSteamId &&
                !!cleanPlayerId &&
                cleanPlayerId.toLowerCase() === hydratedSteamId.toLowerCase();

              return (
                <div
                  key={r.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "16px",
                    padding: "12px 16px",
                    background: isCurrentUser ? "rgba(95, 153, 217, 0.08)" : "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-md)",
                    transition: "border-color 0.15s ease",
                  }}
                  className="hover-card-border record-preview"
                >
                  {/* Left Side: Map Thumbnail Image */}
                  <Link
                    href={`/maps/${encodeURIComponent(mapName)}?course=${encodeURIComponent(courseName)}&mode=${mode}`}
                    prefetch={false}
                    style={{
                      width: "96px",
                      height: "54px",
                      flexShrink: 0,
                      borderRadius: "6px",
                      overflow: "hidden",
                      border: "1px solid var(--border)",
                      background: "#0d0d10",
                      display: "block",
                      position: "relative",
                    }}
                  >
                    <img
                      src={mapImage}
                      alt={mapName}
                      loading="lazy"
                      decoding="async"
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                      onError={(e) => {
                        const fallback = getMapImageUrl(mapName);
                        if (e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
                      }}
                    />
                  </Link>

                  {/* Right Side: Metadata Stack */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0, flex: 1 }}>
                    {/* Top Row: Type + Map - Course + Tier Badge + Time */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flexWrap: "wrap" }}>
                        {isPro ? (
                          <span className="run-type-pro">PRO</span>
                        ) : (
                          <span className="run-type-tp">TP</span>
                        )}

                        <Link
                          href={`/maps/${encodeURIComponent(mapName)}?course=${encodeURIComponent(courseName)}&mode=${mode}`}
                          prefetch={false}
                          style={{
                            color: "#ffffff",
                            fontWeight: 700,
                            fontSize: "14px",
                            textDecoration: "none",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                          className="hover-underline"
                        >
                          {mapName}
                          <span style={{ color: "var(--text-subtle)", fontWeight: 500, marginLeft: "4px" }}>
                            - {courseName}
                          </span>
                        </Link>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                        <span
                          className="tag-badge"
                          style={{
                            padding: "2px 7px",
                            fontSize: "var(--type-caption)",
                            fontWeight: 800,
                            color: "#ffffff",
                            backgroundColor: `color-mix(in srgb, ${tierInfo.color} 40%, var(--bg))`,
                            borderColor: tierInfo.color,
                          }}
                        >
                          {tierInfo.short}
                        </span>

                        <span className="mono" style={{ color: "#ffffff", fontWeight: 700, fontSize: "14px" }}>
                          {formatTime(r.time)}
                        </span>
                      </div>
                    </div>

                    {/* Bottom Row: Player PFP + Name + Relative Time */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontSize: "var(--type-body)", color: "var(--text-subtle)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                        {playerAvatar ? (
                          <img
                            src={playerAvatar}
                            alt=""
                            style={{
                              width: "18px",
                              height: "18px",
                              borderRadius: "4px",
                              border: "1px solid var(--border)",
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <div
                            style={{
                              width: "18px",
                              height: "18px",
                              borderRadius: "4px",
                              background: "var(--panel)",
                              border: "1px solid var(--border)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "var(--type-caption)",
                              whiteSpace: "nowrap",
                              flexShrink: 0,
                              fontWeight: 700,
                            }}
                          >
                            KZ
                          </div>
                        )}

                        {cleanPlayerId ? (
                          <Link
                            className={`player-link ${isCurrentUser ? "current-user-link" : ""}`}
                            href={`/profile/${cleanPlayerId}?mode=${mode}`}
                            prefetch={false}
                            style={{ fontSize: "var(--type-body)", fontWeight: 600 }}
                          >
                            {r.player?.name || cleanPlayerId}
                            {isCurrentUser && <span className="current-user-tag" style={{ marginLeft: "4px" }}>YOU</span>}
                          </Link>
                        ) : (
                          <span>{r.player?.name || "Unknown"}</span>
                        )}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                        {r.replay_available && (
                          <a
                            href={`https://demo.kzcomp.com/watch?ids=${encodeURIComponent(r.id)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="replay-watch-btn"
                            title="Watch 3D Web Replay ↗"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <svg
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M23 7l-7 5 7 5V7z" fill="currentColor" />
                              <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
                            </svg>
                          </a>
                        )}

                        <span className="mono" style={{ fontSize: "var(--type-small)", color: "var(--text-subtle)", flexShrink: 0 }}>
                          {relativeTime}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {recentWrs.length === 0 && (
              <div className="empty-state">
                {recentWrsLoading ? "Loading recent records…" : "No recent records available."}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Top Players by Rating (Matching Cards) */}
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: "6px", paddingBottom: "2px" }}>
            <h2 className="module-title">
              Top Players by Rating
            </h2>
            <Link
              href={`/leaderboards?mode=${mode}`}
              style={{ fontSize: "var(--type-small)", color: "var(--text-subtle)", textDecoration: "none" }}
              className="hover-underline"
            >
              Full Leaderboard →
            </Link>
          </div>

          {/* Individual Compact Player Cards Stack */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {topPointsPlayers.slice(0, 7).map((player, idx) => {
              const rankNum = idx + 1;
              const rankColor = getRankColor(rankNum);
              const rating = mode === "classic" ? player.ckz_rating : player.vnl_rating;
              const rankInfo = getPlayerRank(rating);
              const cleanPlayerId = sanitizeSteamId(player.id);
              const playerAvatar = avatarsMap[cleanPlayerId];
              const isCurrentUser =
                !!hydratedSteamId &&
                cleanPlayerId.toLowerCase() === hydratedSteamId.toLowerCase();

              const formattedPlayerPoints =
                rating != null
                  ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(rating))
                  : "0";

              return (
                <div
                  key={player.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "16px",
                    padding: "12px 16px",
                    background: isCurrentUser ? "rgba(95, 153, 217, 0.08)" : "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-md)",
                    transition: "border-color 0.15s ease",
                  }}
                  className="hover-card-border"
                >
                  {/* Left Side: Player Steam Avatar (Clean Square) */}
                  <Link
                    href={`/profile/${cleanPlayerId}?mode=${mode}`}
                    prefetch={false}
                    style={{
                      width: "54px",
                      height: "54px",
                      flexShrink: 0,
                      borderRadius: "6px",
                      overflow: "hidden",
                      border: "1px solid var(--border)",
                      background: "var(--panel)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {playerAvatar ? (
                      <img
                        src={playerAvatar}
                        alt={player.name || cleanPlayerId}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          display: "block",
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          fontSize: "14px",
                          fontWeight: 700,
                          color: "var(--text-subtle)",
                        }}
                      >
                        KZ
                      </span>
                    )}
                  </Link>

                  {/* Right Side: Player Info Stack */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0, flex: 1 }}>
                    {/* Top Row: Rank Number + Player Name + Rank Badge */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                        <span
                          className="mono"
                          style={{
                            fontSize: "var(--type-body)",
                            fontWeight: 700,
                            whiteSpace: "nowrap",
                            color: isCurrentUser ? "var(--user-blue)" : rankColor,
                          }}
                        >
                          {formatRank(rankNum)}
                        </span>

                        <Link
                          className={`player-link ${isCurrentUser ? "current-user-link" : ""}`}
                          href={`/profile/${cleanPlayerId}?mode=${mode}`}
                          prefetch={false}
                          style={{
                            color: "#ffffff",
                            fontWeight: 700,
                            fontSize: "14px",
                            textDecoration: "none",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {player.name || cleanPlayerId}
                          {isCurrentUser && <span className="current-user-tag" style={{ marginLeft: "6px" }}>YOU</span>}
                        </Link>
                      </div>

                      <span
                        className="tag-badge"
                        style={{
                          padding: "2px 7px",
                          fontSize: "var(--type-caption)",
                          fontWeight: 800,
                          color: "#ffffff",
                          backgroundColor: `color-mix(in srgb, ${rankInfo.color} 40%, var(--bg))`,
                          borderColor: rankInfo.color,
                          flexShrink: 0,
                        }}
                      >
                        {rankInfo.name}
                      </span>
                    </div>

                    {/* Bottom Row: Rating Points + Mode */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontSize: "var(--type-body)", color: "var(--text-subtle)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <span
                          className="mono"
                          style={{
                            fontSize: "var(--type-control)",
                            color: `color-mix(in srgb, ${rankInfo.color} 52%, white)`,
                          }}
                        >
                          <span style={{ fontWeight: 700 }}>{formattedPlayerPoints}</span>{" "}
                          <span style={{ fontWeight: 400, opacity: 0.9, color: `color-mix(in srgb, ${rankInfo.color} 52%, white)` }}>Points</span>
                        </span>
                      </div>

                      <span className="mono" style={{ fontSize: "var(--type-small)", color: "var(--text-subtle)", flexShrink: 0 }}>
                        {mode === "classic" ? "CKZ" : "VNL"}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}

            {topPointsPlayers.length === 0 && (
              <div className="empty-state">No players available.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
