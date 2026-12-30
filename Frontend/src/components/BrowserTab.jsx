import React, { useEffect, useRef, useState } from "react";
import { NodeResizer } from "@xyflow/react";
import {
  Ellipsis,
  ExternalLink,
  Globe2,
  Info,
  LoaderCircle,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import { useAuth } from "@/context/auth";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  browserTabProxyUrl,
  browserTabTitleForUrl,
  LOCAL_BACKEND_ORIGIN,
} from "@/lib/browser-tabs";

const PROXY_ORIGIN = LOCAL_BACKEND_ORIGIN;
const PROXY_BASE_URL = browserTabProxyUrl();
const IDLE_UNLOAD_DELAY = 7 * 60 * 1000;

function isSafeHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function resolveSearchUrl(value) {
  const query = value.trim();
  if (!query) return "";

  const looksLikeUrl =
    /^https?:\/\//i.test(query) || /^[^\s.]+\.[^\s]+$/.test(query);

  if (looksLikeUrl) {
    const candidate = /^https?:\/\//i.test(query) ? query : `https://${query}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
    } catch {
      return `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
    }
  }

  return `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
}

function getKnownEmbedUrl(value) {
  let pageUrl;
  try {
    pageUrl = new URL(value);
  } catch {
    return "";
  }

  const hostname = pageUrl.hostname.toLowerCase().replace(/^www\./, "");
  const pathParts = pageUrl.pathname.split("/").filter(Boolean);

  if (
    ["youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(
      hostname
    )
  ) {
    if (/\/(?:embed|player)\//i.test(pageUrl.pathname)) {
      pageUrl.searchParams.set("origin", window.location.origin);
      return pageUrl.toString();
    }

    const playlist = pageUrl.searchParams.get("list");
    if (pathParts[0] === "playlist" && playlist) {
      const playlistUrl = new URL("https://www.youtube.com/embed/videoseries");
      playlistUrl.searchParams.set("list", playlist);
      return playlistUrl.toString();
    }

    const videoId =
      hostname === "youtu.be"
        ? pathParts[0]
        : pathParts[0] === "watch"
          ? pageUrl.searchParams.get("v")
          : ["shorts", "live"].includes(pathParts[0])
            ? pathParts[1]
            : "";
    if (!videoId || !/^[\w-]{6,20}$/.test(videoId)) return "";

    const embedUrl = new URL(`https://www.youtube.com/embed/${videoId}`);
    embedUrl.searchParams.set("origin", window.location.origin);
    const start = pageUrl.searchParams.get("start") || pageUrl.searchParams.get("t");
    if (start) {
      const seconds = /^\d+$/.test(start)
        ? Number(start)
        : start.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
      const startSeconds = Array.isArray(seconds)
        ? (Number(seconds[1] || 0) * 3600) +
          (Number(seconds[2] || 0) * 60) +
          Number(seconds[3] || 0)
        : seconds;
      if (Number.isFinite(startSeconds) && startSeconds > 0) {
        embedUrl.searchParams.set("start", String(startSeconds));
      }
    }
    return embedUrl.toString();
  }

  if (hostname === "open.spotify.com") {
    if (/\/embed\//i.test(pageUrl.pathname)) return value;
    const media = pageUrl.pathname.match(
      /\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|playlist|episode|show)\/([a-zA-Z0-9]+)/
    );
    if (!media) return "";
    return `https://open.spotify.com/embed/${media[1]}/${media[2]}`;
  }

  if (hostname === "vimeo.com" || hostname === "player.vimeo.com") {
    if (/\/player\//i.test(pageUrl.pathname)) return value;
    const videoId = pageUrl.pathname.match(/\/(?:video\/)?(\d+)(?:\/|$)/)?.[1];
    if (!videoId) return "";
    const embedUrl = new URL(`https://player.vimeo.com/video/${videoId}`);
    const privacyHash = pageUrl.searchParams.get("h");
    if (privacyHash) embedUrl.searchParams.set("h", privacyHash);
    return embedUrl.toString();
  }

  if (hostname === "figma.com") {
    if (/\/embed(?:\/|$)/i.test(pageUrl.pathname)) return value;
    if (!/^\/(?:design|file|proto)\//i.test(pageUrl.pathname)) return "";
    return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(value)}`;
  }

  if (hostname === "codepen.io") {
    if (/\/embed\//i.test(pageUrl.pathname)) return value;
    const pen = pageUrl.pathname.match(/^\/([^/]+)\/pen\/([^/]+)/);
    return pen
      ? `https://codepen.io/${pen[1]}/embed/${pen[2]}?default-tab=result`
      : "";
  }

  if (hostname === "codesandbox.io") {
    if (/\/embed\//i.test(pageUrl.pathname)) return value;
    const sandboxId = pageUrl.pathname.match(/\/(?:s|p\/sandbox)\/([^/]+)/)?.[1];
    return sandboxId
      ? `https://codesandbox.io/embed/${sandboxId}?view=preview`
      : "";
  }

  if (hostname === "loom.com") {
    if (/\/embed\//i.test(pageUrl.pathname)) return value;
    const videoId = pageUrl.pathname.match(/^\/(?:share|v)\/([^/]+)/)?.[1];
    return videoId ? `https://www.loom.com/embed/${videoId}` : "";
  }

  return "";
}

function isKnownMediaDomain(value) {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "music.youtube.com",
      "youtu.be",
      "open.spotify.com",
    ].includes(hostname);
  } catch {
    return false;
  }
}

async function resolveFrameTarget(value, tabId, token, verifyShell = true) {
  const knownEmbedUrl = getKnownEmbedUrl(value);
  if (knownEmbedUrl) return { type: "direct", url: knownEmbedUrl };
  if (isKnownMediaDomain(value)) return { type: "unsupported", url: value };

  const inspectUrl = new URL(PROXY_BASE_URL);
  inspectUrl.searchParams.set("url", value);
  inspectUrl.searchParams.set("token", token);
  inspectUrl.searchParams.set("tabId", String(tabId));
  inspectUrl.searchParams.set("inspect", "1");
  if (verifyShell) inspectUrl.searchParams.set("verify", "1");

  const response = await fetch(inspectUrl);
  if (!response.ok) {
    throw new Error(`Could not inspect this website (${response.status}).`);
  }

  const result = await response.json();
  if (
    result.type === "BROWSER_TAB_DIRECT_EMBED" &&
    isSafeHttpUrl(result.url)
  ) {
    return { type: "direct", url: result.url };
  }
  if (
    result.type === "BROWSER_TAB_UNSUPPORTED" &&
    isSafeHttpUrl(result.url)
  ) {
    return { type: "unsupported", url: result.url };
  }
  return { type: "proxy", url: value };
}

function BrowserTab({ id, data, selected, dragging }) {
  const { token } = useAuth();
  const title = data?.label || "New Browser Tab";
  const url = data?.url || "";
  const hostnameTitle = browserTabTitleForUrl(url, title);

  const [searchValue, setSearchValue] = useState(url);
  const [activeUrl, setActiveUrl] = useState(url);
  const [iframeUrl, setIframeUrl] = useState(url);
  const [directEmbedUrl, setDirectEmbedUrl] = useState(() => getKnownEmbedUrl(url));
  const [unsupportedUrl, setUnsupportedUrl] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [isTabLoaded, setIsTabLoaded] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [usageTipsOpen, setUsageTipsOpen] = useState(false);

  const [isResizing, setIsResizing] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  const [isFrameLoading, setIsFrameLoading] = useState(false);
  const [navigationError, setNavigationError] = useState("");

  const iframeRef = useRef(null);
  const usageTipsRef = useRef(null);
  const idleTimeoutRef = useRef(null);
  const iframeWatchdogRef = useRef(null);
  const isTabLoadedRef = useRef(false);
  const proxyReadyRef = useRef(false);
  const latestUrlRef = useRef(url);
  const latestOnNavigateRef = useRef(data?.onNavigate);
  const internalNavUrlsRef = useRef(new Set());

  const isDefaultSize =
    Number(data?.width) === Number(data?.defaultWidth) &&
    Number(data?.height) === Number(data?.defaultHeight);

  const proxySrc =
    iframeUrl && token
      ? `${PROXY_BASE_URL}?url=${encodeURIComponent(iframeUrl)}&token=${encodeURIComponent(token)}&tabId=${encodeURIComponent(id)}`
      : "";

  useEffect(() => {
    latestUrlRef.current = url;
    latestOnNavigateRef.current = data?.onNavigate;
  }, [url, data?.onNavigate]);

  useEffect(() => {
    setSearchValue(url);
    setActiveUrl(url);
    setNavigationError("");

    if (internalNavUrlsRef.current.has(url)) {
      internalNavUrlsRef.current.delete(url);
      return;
    }

    proxyReadyRef.current = false;
    window.clearTimeout(iframeWatchdogRef.current);
    setDirectEmbedUrl(getKnownEmbedUrl(url));
    setUnsupportedUrl("");
    setIframeUrl(url);
    setIsFrameLoading(isTabLoadedRef.current && Boolean(url && token));
  }, [url, token]);

  useEffect(
    () => () => {
      window.clearTimeout(idleTimeoutRef.current);
      window.clearTimeout(iframeWatchdogRef.current);
    },
    []
  );

  useEffect(() => {
    if (!usageTipsOpen) return undefined;

    const closeOnOutsideClick = (event) => {
      if (!usageTipsRef.current?.contains(event.target)) {
        setUsageTipsOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    window.addEventListener("blur", closeOnOutsideClick);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      window.removeEventListener("blur", closeOnOutsideClick);
    };
  }, [usageTipsOpen]);

  useEffect(() => {
    window.clearTimeout(iframeWatchdogRef.current);
    if (
      !isTabLoaded ||
      !iframeUrl ||
      directEmbedUrl ||
      unsupportedUrl ||
      proxyReadyRef.current
    ) {
      return undefined;
    }

    proxyReadyRef.current = false;
    iframeWatchdogRef.current = window.setTimeout(() => {
      if (proxyReadyRef.current) return;
      setUnsupportedUrl(iframeUrl);
      setDirectEmbedUrl("");
      setIsFrameLoading(false);
    }, 4000);

    return () => window.clearTimeout(iframeWatchdogRef.current);
  }, [directEmbedUrl, iframeUrl, isTabLoaded, reloadKey, unsupportedUrl]);

  const resetIdleTimer = () => {
    if (!isTabLoadedRef.current) return;

    window.clearTimeout(idleTimeoutRef.current);
    idleTimeoutRef.current = window.setTimeout(() => {
      isTabLoadedRef.current = false;
      setIsTabLoaded(false);
      setIsFrameLoading(false);
    }, IDLE_UNLOAD_DELAY);
  };

  useEffect(() => {
    const handleMessage = async (event) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      if (event.origin !== "null" && event.origin !== PROXY_ORIGIN) return;
      if (String(event.data?.tabId) !== String(id)) return;

      if (event.data?.type === "BROWSER_TAB_ACTIVITY") {
        resetIdleTimer();
        return;
      }

      if (event.data?.type === "BROWSER_TAB_READY") {
        proxyReadyRef.current = true;
        window.clearTimeout(iframeWatchdogRef.current);
        setIsFrameLoading(false);
        return;
      }

      if (event.data?.type === "BROWSER_TAB_UNSUPPORTED") {
        const nextUrl = event.data?.url;
        if (!isSafeHttpUrl(nextUrl)) return;
        setIframeUrl(nextUrl);
        setSearchValue(nextUrl);
        setActiveUrl(nextUrl);
        setUnsupportedUrl(nextUrl);
        setDirectEmbedUrl("");
        setIsFrameLoading(false);
        setNavigationError("");
        return;
      }

      if (event.data?.type !== "BROWSER_TAB_NAVIGATE") return;

      resetIdleTimer();
      const nextUrl = event.data?.url;
      if (!isSafeHttpUrl(nextUrl)) return;

      setSearchValue(nextUrl);
      setActiveUrl(nextUrl);
      setUnsupportedUrl("");
      setNavigationError("");
      setIsFrameLoading(Boolean(token));
      proxyReadyRef.current = false;
      window.clearTimeout(iframeWatchdogRef.current);

      if (nextUrl !== latestUrlRef.current) {
        internalNavUrlsRef.current.add(nextUrl);
      }

      try {
        if (latestOnNavigateRef.current) {
          await latestOnNavigateRef.current(id, nextUrl);
        }
      } catch (error) {
        internalNavUrlsRef.current.delete(nextUrl);
        setNavigationError(error.message || "Could not save this URL.");
      }

      try {
        const frameTarget = await resolveFrameTarget(nextUrl, id, token);
        setIframeUrl(nextUrl);
        setDirectEmbedUrl(
          frameTarget.type === "direct" ? frameTarget.url : ""
        );
        setUnsupportedUrl(
          frameTarget.type === "unsupported" ? frameTarget.url : ""
        );
        setIsFrameLoading(frameTarget.type !== "unsupported");
      } catch (error) {
        setDirectEmbedUrl("");
        setIframeUrl(nextUrl);
        setNavigationError(error.message || "Could not inspect this website.");
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [id, token]);

  const navigate = async (event) => {
    event.preventDefault();
    const nextUrl = resolveSearchUrl(searchValue);
    if (!nextUrl || !data?.onNavigate) return;

    setIsNavigating(true);
    setNavigationError("");
    window.clearTimeout(iframeWatchdogRef.current);
    proxyReadyRef.current = false;
    try {
      await data.onNavigate(id, nextUrl);
      let frameTarget;
      try {
        frameTarget = await resolveFrameTarget(nextUrl, id, token);
      } catch (error) {
        frameTarget = { type: "proxy", url: nextUrl };
        setNavigationError(error.message || "Could not inspect this website.");
      }
      internalNavUrlsRef.current.delete(nextUrl);
      setSearchValue(nextUrl);
      setActiveUrl(nextUrl);
      setDirectEmbedUrl(
        frameTarget.type === "direct" ? frameTarget.url : ""
      );
      setUnsupportedUrl(
        frameTarget.type === "unsupported" ? frameTarget.url : ""
      );
      setIsFrameLoading(frameTarget.type !== "unsupported");
      if (token) {
        isTabLoadedRef.current = true;
        setIsTabLoaded(true);
        setIsFrameLoading(true);
        resetIdleTimer();
      }

      if (nextUrl === iframeUrl) {
        setReloadKey((key) => key + 1);
      } else {
        setIframeUrl(nextUrl);
      }
    } catch (error) {
      setNavigationError(error.message || "Could not load this website.");
    } finally {
      setIsNavigating(false);
    }
  };

  const refreshFrame = async () => {
    if (!iframeUrl || !token) return;
    setNavigationError("");
    setUnsupportedUrl("");
    setIsFrameLoading(true);
    window.clearTimeout(iframeWatchdogRef.current);
    proxyReadyRef.current = false;
    try {
      const frameTarget = await resolveFrameTarget(iframeUrl, id, token);
      setDirectEmbedUrl(
        frameTarget.type === "direct" ? frameTarget.url : ""
      );
      setUnsupportedUrl(
        frameTarget.type === "unsupported" ? frameTarget.url : ""
      );
      setIsFrameLoading(frameTarget.type !== "unsupported");
      isTabLoadedRef.current = true;
      setIsTabLoaded(true);
      setReloadKey((key) => key + 1);
      resetIdleTimer();
    } catch (error) {
      setIsFrameLoading(false);
      setNavigationError(error.message || "Could not inspect this website.");
    }
  };

  const handleIframeLoad = () => {
    setIsFrameLoading(false);
  };

  const deleteTab = async () => {
    try {
      await data?.onDelete?.(id);
      setDeleteOpen(false);
    } catch (error) {
      setNavigationError(error.message || "Could not delete this tab.");
    }
  };

  return (
    <>
      <div
        className={`relative h-full w-full ${selected ? "z-10" : ""}`}
        onPointerDown={resetIdleTimer}
        onKeyDown={resetIdleTimer}
        onInput={resetIdleTimer}
        onWheel={resetIdleTimer}
      >
        <NodeResizer
          minWidth={300}
          minHeight={240}
          maxWidth={
            data?.galaxyWidth
              ? Math.max(300, Number(data.galaxyWidth) - 20)
              : 5000
          }
          maxHeight={
            data?.galaxyHeight
              ? Math.max(240, Number(data.galaxyHeight) - 56)
              : 3000
          }
          isVisible={selected}
          handleStyle={{
            width: 10,
            height: 10,
            border: "2px solid white",
            backgroundColor: "#6366f1",
            zIndex: 50,
          }}
          onResizeStart={() => setIsResizing(true)}
          onResizeEnd={(event, params) => {
            setIsResizing(false);
            data?.onResizeEnd?.(id, params);
          }}
        />

        <div
          className={`flex h-full w-full flex-col overflow-hidden rounded-xl border bg-white transition-colors ${
            selected
              ? "border-indigo-500 ring-2 ring-indigo-500/20"
              : "border-slate-200 shadow-sm"
          }`}
        >
          <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
            <div
              className="min-w-0 flex-1 cursor-grab truncate text-sm font-semibold text-slate-700 active:cursor-grabbing"
              title={hostnameTitle}
            >
              {hostnameTitle}
            </div>
            <div className="nodrag nopan relative flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={isTabLoaded ? "Reload website" : "Load website"}
                title={isTabLoaded ? "Reload website" : "Load website"}
                disabled={!iframeUrl || !token}
                onClick={refreshFrame}
              >
                <RotateCw
                  className={`size-4 ${isFrameLoading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>
              <div className="relative" ref={usageTipsRef}>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-amber-50 hover:text-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  aria-expanded={usageTipsOpen}
                  aria-controls={`browser-tab-usage-tips-${id}`}
                  onClick={() => setUsageTipsOpen((open) => !open)}
                >
                  <Info className="size-3.5 text-amber-500" aria-hidden="true" />
                  Usage tips
                </button>
                {usageTipsOpen && (
                  <div
                    id={`browser-tab-usage-tips-${id}`}
                    className="absolute right-0 top-full z-40 mt-2 w-64 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950 shadow-lg"
                    role="status"
                  >
                    Best for quick Wikipedia research and YouTube/Spotify embed
                    links. Reddit, logins, and restricted sites won&apos;t open
                    here.
                  </div>
                )}
              </div>
              <button
                type="button"
                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-label="Browser tab options"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <Ellipsis className="size-4" aria-hidden="true" />
              </button>
              {menuOpen && (
                <div
                  className="absolute right-8 top-0 z-30 min-w-32 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                  role="menu"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={isDefaultSize}
                    className="w-full rounded-md px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                    onClick={async () => {
                      try {
                        await data?.onDefaultResize?.(id, {
                          width: data.width,
                          height: data.height,
                          defaultWidth: data.defaultWidth,
                          defaultHeight: data.defaultHeight,
                        });
                        setMenuOpen(false);
                        setNavigationError("");
                      } catch (error) {
                        setNavigationError(
                          error.message || "Could not resize this tab."
                        );
                      }
                    }}
                  >
                    Default resize
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="w-full rounded-md px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    aria-expanded={moveMenuOpen}
                    onClick={() => setMoveMenuOpen((open) => !open)}
                  >
                    Move
                  </button>
                  {moveMenuOpen && (
                    <div
                      className="my-1 max-h-44 overflow-y-auto border-y border-slate-100 py-1"
                      role="group"
                      aria-label="Choose a destination"
                    >
                      <button
                        type="button"
                        disabled={!data?.galaxyId}
                        className="w-full rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-default disabled:text-slate-400"
                        onClick={async () => {
                          try {
                            await data?.onMoveToBoard?.(id);
                            setMoveMenuOpen(false);
                            setMenuOpen(false);
                            setNavigationError("");
                          } catch (error) {
                            setNavigationError(
                              error.message || "Could not move this tab."
                            );
                          }
                        }}
                      >
                        Board
                      </button>
                      {data?.galaxies?.map((galaxy) => (
                        <button
                          key={galaxy.id}
                          type="button"
                          disabled={String(data?.galaxyId) === String(galaxy.id)}
                          className="w-full truncate rounded-md px-2.5 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-100 disabled:cursor-default disabled:text-slate-400"
                          onClick={async () => {
                            try {
                              await data?.onMoveToGalaxy?.(id, galaxy.id);
                              setMoveMenuOpen(false);
                              setMenuOpen(false);
                              setNavigationError("");
                            } catch (error) {
                              setNavigationError(
                                error.message || "Could not move this tab."
                              );
                            }
                          }}
                        >
                          {galaxy.name || "Untitled galaxy"}
                        </button>
                      ))}
                      {!data?.galaxies?.length && (
                        <p className="px-2.5 py-2 text-xs text-slate-500">
                          No galaxies on this board
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-100 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                aria-label="Close and delete browser tab"
                onClick={() => setDeleteOpen(true)}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          <form
            className="nodrag nopan flex shrink-0 items-center gap-1.5 border-b border-slate-200 px-3 py-2"
            onSubmit={navigate}
          >
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <Input
                aria-label="Search Google or enter a website address"
                className="nodrag h-8 rounded-full bg-slate-50 pl-8 text-xs"
                value={searchValue}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Search (mostly Wikipedia) or paste YouTube / Spotify link..."
              />
            </div>
            <Button
              type="submit"
              size="icon-sm"
              variant="secondary"
              aria-label="Search or open address"
              className="nodrag shrink-0"
              disabled={isNavigating || !searchValue.trim()}
            >
              {isNavigating ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Search className="size-4" />
              )}
            </Button>
            {activeUrl && (
              <a
                href={activeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open website in a new tab"
                title="Open in new tab"
                className="nodrag inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            )}
          </form>

          <div className="nodrag nopan nowheel relative flex min-h-0 flex-1 flex-col bg-slate-50/70">
            {navigationError && (
              <p
                className="shrink-0 border-b border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                role="alert"
              >
                {navigationError}
              </p>
            )}

            {!iframeUrl ? (
              <div className="m-3 flex h-full min-h-28 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-5 text-center">
                <Globe2 className="mb-2 size-7 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-700">
                  Quick Research &amp; Embeds
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Search pulls lightweight reference links (mostly Wikipedia),
                  or paste a YouTube / Spotify link to play inline. Reddit and
                  login-heavy sites aren&apos;t supported.
                </p>
              </div>
            ) : !token ? (
              <div className="m-3 flex h-full min-h-28 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-5 text-center">
                <p className="text-sm font-medium text-slate-700">
                  Sign in to load this tab
                </p>
              </div>
            ) : !isTabLoaded ? (
              <div className="m-3 flex h-full min-h-28 flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-100 px-5 text-center text-slate-500">
                <Globe2 className="mb-2 size-7 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-600">
                  Tab unloaded to save memory
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Select the reload button above to load this website.
                </p>
              </div>
            ) : unsupportedUrl ? (
              <div className="m-3 flex h-full min-h-28 flex-col items-center justify-center rounded-lg border border-slate-200 bg-white px-6 text-center">
                <Globe2 className="mb-2 size-7 text-slate-400" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-800">
                Can&apos;t open this site here
                </p>
              <p className="mt-1 text-xs text-slate-500">
                Reddit, logins, and restricted apps aren&apos;t supported in
                canvas tabs.
                </p>
              <p className="mt-2 max-w-full truncate text-xs text-slate-500" title={unsupportedUrl}>
                {unsupportedUrl}
              </p>
              <button
                type="button"
                onClick={() => window.open(unsupportedUrl, "_blank", "noopener,noreferrer")}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              >
                <ExternalLink className="size-4" aria-hidden="true" />
                Open in New Tab
              </button>
              </div>
            ) : (
              <div className="relative min-h-0 flex-1 bg-white">
                <iframe
                  ref={iframeRef}
                  key={`${iframeUrl}-${reloadKey}`}
                  src={directEmbedUrl || proxySrc}
                  title={hostnameTitle}
                  sandbox={`allow-scripts allow-forms allow-popups ${
                    directEmbedUrl ? "allow-same-origin allow-popups-to-escape-sandbox" : ""
                  }`}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy={directEmbedUrl
                    ? "strict-origin-when-cross-origin"
                    : "no-referrer"}
                  onLoad={handleIframeLoad}
                  className={`h-full w-full border-0 bg-white ${
                    dragging || isResizing ? "pointer-events-none" : ""
                  }`}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete this browser tab?</DialogTitle>
            <DialogDescription>
              This removes the tab from your board. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {navigationError && (
            <p className="text-xs text-rose-600" role="alert">
              {navigationError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={deleteTab}>
              Delete tab
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default BrowserTab;
