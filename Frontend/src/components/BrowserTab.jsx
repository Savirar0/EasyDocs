import React, { useEffect, useState } from "react";
import { NodeResizer } from "@xyflow/react";
import {
  Ellipsis,
  ExternalLink,
  Globe2,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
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

function resolveSearchUrl(value) {
  const query = value.trim();
  if (!query) return "";

  const looksLikeUrl = /^https?:\/\//i.test(query) || /^[^\s.]+\.[^\s]+$/.test(query);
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

function BrowserTab({ id, data, selected }) {
  const title = data?.label || "New Browser Tab";
  const url = data?.url || "";
  const [searchValue, setSearchValue] = useState(url);
  const [menuOpen, setMenuOpen] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  const [navigationError, setNavigationError] = useState("");
  const [imageFailed, setImageFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [frameFailed, setFrameFailed] = useState(false);
  const isDefaultSize =
    Number(data?.width) === Number(data?.defaultWidth)
    && Number(data?.height) === Number(data?.defaultHeight);

  useEffect(() => {
    setSearchValue(url);
    setImageFailed(false);
    setFaviconFailed(false);
    setFrameFailed(false);
    setNavigationError("");
  }, [url, data?.previewImage, data?.faviconUrl]);

  const navigate = async (event) => {
    event.preventDefault();
    const nextUrl = resolveSearchUrl(searchValue);
    if (!nextUrl || !data?.onNavigate) return;

    setIsNavigating(true);
    setNavigationError("");
    try {
      await data.onNavigate(id, nextUrl);
    } catch (error) {
      setNavigationError(error.message || "Could not load this preview.");
    } finally {
      setIsNavigating(false);
    }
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
        className={`relative h-full w-full ${
          selected
            ? "z-10"
            : ""
        }`}
      >
        <NodeResizer
          minWidth={300}
          minHeight={240}
          maxWidth={data?.galaxyWidth
            ? Math.max(300, Number(data.galaxyWidth) - 20)
            : 5000}
          maxHeight={data?.galaxyHeight
            ? Math.max(240, Number(data.galaxyHeight) - 56)
            : 3000}
          isVisible={selected}
          handleStyle={{
            width: 10,
            height: 10,
            border: "2px solid white",
            backgroundColor: "#6366f1",
            zIndex: 50,
          }}
          onResizeEnd={(event, params) => data?.onResizeEnd?.(id, params)}
        />

        <div className={`flex h-full w-full flex-col overflow-hidden rounded-xl border bg-white transition-colors ${
          selected
            ? "border-indigo-500 ring-2 ring-indigo-500/20"
            : "border-slate-200 shadow-sm"
        }`}>
          <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
            <div className="min-w-0 flex-1 cursor-grab truncate text-sm font-semibold text-slate-700 active:cursor-grabbing" title={title}>
              {title}
            </div>
            <div className="nodrag nopan relative flex shrink-0 items-center gap-1">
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
                      setNavigationError(error.message || "Could not resize this tab.");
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
                  <div className="my-1 max-h-44 overflow-y-auto border-y border-slate-100 py-1" role="group" aria-label="Choose a destination">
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
                          setNavigationError(error.message || "Could not move this tab.");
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
                            setNavigationError(error.message || "Could not move this tab.");
                          }
                        }}
                      >
                        {galaxy.name || "Untitled galaxy"}
                      </button>
                    ))}
                    {!data?.galaxies?.length && (
                      <p className="px-2.5 py-2 text-xs text-slate-500">No galaxies on this board</p>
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
          className="nodrag nopan flex shrink-0 items-center gap-2 border-b border-slate-200 px-3 py-2"
          onSubmit={navigate}
          >
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <Input
              aria-label="Search DuckDuckGo or enter a website address"
              className="h-8 rounded-full bg-slate-50 pl-8 text-xs"
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
              placeholder="Search DuckDuckGo or enter a URL"
            />
          </div>
          <Button
            type="submit"
            size="icon-sm"
            variant="secondary"
            aria-label="Search or open address"
            disabled={isNavigating || !searchValue.trim()}
          >
            {isNavigating
              ? <LoaderCircle className="size-4 animate-spin" />
              : <Search className="size-4" />}
          </Button>
          </form>

          <div className="nodrag nopan min-h-0 flex-1 overflow-auto bg-slate-50/70 p-3">
          {navigationError && (
            <p className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {navigationError}
            </p>
          )}
          {url ? (
            <div className="flex min-h-full flex-col gap-3">
              {!frameFailed && (
                <div className="min-h-48 flex-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                  <iframe
                    key={url}
                    src={url}
                    title={title}
                    className="h-full min-h-48 w-full border-0 bg-white"
                    sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                    referrerPolicy="no-referrer"
                    onError={() => setFrameFailed(true)}
                  />
                </div>
              )}
              {frameFailed && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
                  The website could not be displayed inside this tab. Try opening it in a new tab.
                </p>
              )}
              <article className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
              {data?.previewImage && !imageFailed && (
                <img
                  src={data.previewImage}
                  alt=""
                  className="max-h-48 w-full bg-slate-100 object-cover"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setImageFailed(true)}
                />
              )}
              <div className="flex items-start gap-3 p-3">
                {data?.faviconUrl && !faviconFailed ? (
                  <img
                    src={data.faviconUrl}
                    alt=""
                    className="mt-0.5 size-5 shrink-0 rounded-sm"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setFaviconFailed(true)}
                  />
                ) : (
                  <Globe2 className="mt-0.5 size-5 shrink-0 text-slate-400" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="wrap-break-word text-sm font-semibold text-slate-800">
                    {data?.previewTitle || title}
                  </h2>
                  {data?.description && (
                    <p className="mt-1 line-clamp-4 wrap-break-word text-xs leading-relaxed text-slate-600">
                      {data.description}
                    </p>
                  )}
                  <p className="mt-2 truncate text-[11px] text-slate-400" title={url}>
                    {url}
                  </p>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nodrag mt-3 inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    Open website
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
              </article>
              <p className="px-1 text-[11px] text-slate-500">
                If the page stays blank, this site likely blocks embedded viewing. Use “Open website” instead.
              </p>
            </div>
          ) : (
            <div className="flex h-full min-h-28 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-5 text-center">
              <Globe2 className="mb-2 size-7 text-slate-400" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-700">Search or enter a website</p>
              <p className="mt-1 text-xs text-slate-500">
                A preview will appear here. Websites open in a new tab.
              </p>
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
            <p className="text-xs text-rose-600" role="alert">{navigationError}</p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>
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
