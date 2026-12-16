import { useState, useEffect, useLayoutEffect, useMemo, useRef, memo } from 'react';
import { motion, AnimatePresence, Reorder, useIsPresent } from 'framer-motion';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import './Dock.css';
import './surfaces.css';
import { SurfaceShape } from "./components/SurfaceShape";
import { initTheme } from './theme';
import { useSettingsSync } from './hooks/useSettingsSync';
import { useT } from './i18n';
import { PlayIcon, PauseIcon, SkipBackIcon, SkipForwardIcon } from './icons';
import { setVisibleInterval } from "./hooks/visibleInterval";
import { appAttention } from "./attention";

interface AppInfo {
  name: string;
  path: string;
  icon: string | null;
  is_running: boolean;
  is_pinned?: boolean;
  hwnd?: number;
  executable?: string;
  all_hwnds?: [number, string][];
  args?: string;
}

// Browser hosts (Edge/Chrome/Brave/ApplicationFrameHost) run every PWA/UWP window, so the
// title is part of the identity or two PWAs would merge into one item.
const HOST_PROCESSES = ['msedge.exe', 'chrome.exe', 'brave.exe', 'applicationframehost.exe'];
export function isBrowserHost(path: string) {
  const p = path.toLowerCase();
  return HOST_PROCESSES.some(host => p.includes(host));
}

// Stable identity for a dock item.
export function appIdentity(p: string, executable?: string, name?: string) {
  if (!p) return "";
  const normalized = p.toLowerCase().replace(/\\/g, '/');
  // Shell application ids (AUMIDs) and bare names are unique on their own.
  if (!normalized.includes('/')) return normalized;
  if (name && isBrowserHost(normalized)) {
    return `${normalized}:${name.toLowerCase()}`;
  }
  if (executable) return `${normalized}:${executable.toLowerCase()}`;
  return normalized;
}

export function webAppId(args?: string): string | undefined {
  return args?.match(/--app-id=([a-p]{32})/)?.[1];
}

export function profileDirectory(args?: string): string | undefined {
  const m = args?.match(/--profile-directory=(?:"([^"]+)"|(\S+))/);
  return m ? (m[1] ?? m[2]) : undefined;
}

// AUMID -> package family, e.g. "microsoft.windowsterminal_8wekyb3d8bbwe"
export function packageFamilyFromAumid(path: string): string | undefined {
  const m = path.match(/^(?:shell:appsfolder\\)?([a-z0-9.-]+_[a-z0-9]{13})!/i);
  return m?.[1].toLowerCase();
}

// WindowsApps exe path -> the same package family
export function packageFamilyFromWindowsAppsPath(path: string): string | undefined {
  const m = path.match(/[\\/]windowsapps[\\/]([a-z0-9.-]+)_[^\\/]*__([a-z0-9]{13})[\\/]/i);
  return m ? `${m[1]}_${m[2]}`.toLowerCase() : undefined;
}

const itemKey = (app: AppInfo) => appIdentity(app.path, app.executable, app.name);

// Fuzzy identity: a running window and its installed or pinned entry can have different
// paths (exe, .lnk, AUMID), so exact keys miss.
export function isSameApp(a: AppInfo, b: AppInfo): boolean {
  if (!a.path || !b.path) return false;
  if (itemKey(a) === itemKey(b)) return true;
  // Browser hosts run many apps under one exe, only the full identity can match those.
  if (isBrowserHost(a.path) || isBrowserHost(b.path)) return false;
  const aId = isIdentifier(a.path);
  const bId = isIdentifier(b.path);
  // Two opaque shell ids match only exactly (checked above).
  if (aId && bId) return false;
  if (aId !== bId) {
    // One side is an AUMID, the other a file path. AUMIDs contain the product name, so match
    // on overlapping display names plus the exe stem inside the id.
    const fileSide = aId ? b : a;
    const idLower = (aId ? a : b).path.toLowerCase();
    const na = a.name.toLowerCase();
    const nb = b.name.toLowerCase();
    if (na !== nb && !na.includes(nb) && !nb.includes(na)) return false;
    const stem = (fileSide.executable?.toLowerCase() || fileOf(fileSide.path)).replace(
      /\.(exe|lnk)$/,
      ""
    );
    return stem.length >= 3 && idLower.includes(stem);
  }
  if (appIdentity(a.path) === appIdentity(b.path)) return true;
  const normExe = (s: string) => (s.endsWith(".exe") ? s : `${s}.exe`);
  const aExe = a.executable?.toLowerCase() || fileOf(a.path);
  const bExe = b.executable?.toLowerCase() || fileOf(b.path);
  if (!aExe || !bExe) return false;
  return normExe(aExe) === normExe(bExe);
}

const fileOf = (p: string) =>
  (p.split("/").pop()?.split("\\").pop()?.toLowerCase() || "").replace(/\.lnk$/, "");

// AUMIDs identify one app. Two PWAs in the same browser must never match on the shared exe name.
const isIdentifier = (p: string) => !p.includes('/') && !p.includes('\\');

const isNectarWindow = (app: { name: string; path: string }) =>
  app.path.toLowerCase().includes('nectar.exe') || app.name.toLowerCase() === 'nectar';

const NECTAR_MENU_IDS = ["calendar", "settings", "taskmgr", "restart", "clearicons", "quit"];

function parseMenuItems(val: unknown): string[] {
  try {
    const parsed = typeof val === "string" ? JSON.parse(val) : val;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => NECTAR_MENU_IDS.includes(id)) : NECTAR_MENU_IDS;
  } catch {
    return NECTAR_MENU_IDS;
  }
}

interface HiddenApp { id: string; name: string }

function parseHiddenApps(val: unknown): HiddenApp[] {
  try {
    const parsed = typeof val === "string" ? JSON.parse(val) : val;
    return Array.isArray(parsed)
      ? parsed.filter((h): h is HiddenApp => !!h && typeof h.id === "string" && typeof h.name === "string")
      : [];
  } catch {
    return [];
  }
}

function parseDrives(val: string | null): string[] {
  try {
    const parsed = JSON.parse(val ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((d): d is string => typeof d === "string") : [];
  } catch {
    return [];
  }
}

const solidIconCache = new Map<string, boolean>();

function hasOpaqueCorners(img: HTMLImageElement): boolean {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    return [[0, 0], [15, 0], [0, 15], [15, 15]].every(([x, y]) => data[(y * 16 + x) * 4 + 3] > 235);
  } catch {
    return false;
  }
}

function DockAppIcon({ src, alt, nectar }: { src: string | undefined; alt: string; nectar: boolean }) {
  const [solid, setSolid] = useState(() => (src ? solidIconCache.get(src) ?? false : false));
  return (
    <img
      src={src}
      alt={alt}
      className={nectar ? 'nectar-icon-img' : solid ? 'solid-icon' : ''}
      draggable={false}
      onLoad={(e) => {
        if (nectar || !src) return;
        if (!solidIconCache.has(src)) solidIconCache.set(src, hasOpaqueCorners(e.currentTarget));
        setSolid(solidIconCache.get(src) ?? false);
      }}
    />
  );
}

// Start button icon: a public asset, or the data URI of an uploaded icon ("custom:" prefix).
function resolveStartIcon(startIcon: string): string {
  if (startIcon === "windows") return "/windows.svg";
  if (startIcon.startsWith("custom:")) return startIcon.slice("custom:".length);
  return "/nectar.png";
}

// Stable module-level constants so object references never change between renders,
// preventing Framer Motion from re-triggering animations on every re-render.
const ITEM_ENTRY_TRANSITION = {
  opacity: { duration: 0.15, delay: 0.15 },
  scale: { type: 'spring' as const, stiffness: 400, damping: 25, delay: 0.15 }
};
const DOCK_SPRING = { type: "spring", stiffness: 250, damping: 28, mass: 0.8 } as const;
const ITEM_INITIAL = { opacity: 0, scale: 0 };
const ITEM_ANIMATE = { opacity: 1, scale: 1 };
const ITEM_EXIT = { opacity: 0, scale: 0 };
// Without an explicit transition framer-motion's default spring makes the hover lift bounce.
const ICON_SPRING = { type: "spring", stiffness: 500, damping: 38 } as const;
const ICON_VARIANTS = {
  idle: { y: 0, scale: 1, transition: ICON_SPRING },
  hover: { y: -5, scale: 1.1, transition: ICON_SPRING },
  drag: { y: -10, scale: 1.1, opacity: 0.8, transition: ICON_SPRING },
  tap: { scale: 0.95, transition: ICON_SPRING }
};

function SearchIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4.5" width="18" height="16" rx="3" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="8" y1="2.5" x2="8" y2="6.5" />
      <line x1="16" y1="2.5" x2="16" y2="6.5" />
    </svg>
  );
}

function ChevronUpIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 15 12 9 18 15" />
    </svg>
  );
}

function TaskViewIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="14" height="11" rx="2.5" />
      <path d="M7 19.5h12a2.5 2.5 0 0 0 2.5-2.5V9.5" />
    </svg>
  );
}

function RecycleIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16" />
      <path d="M9 7V4.5h6V7" />
      <path d="M6 7l1 13h10l1-13" />
      <line x1="10" y1="11" x2="10" y2="16" />
      <line x1="14" y1="11" x2="14" y2="16" />
    </svg>
  );
}

function DriveIcon({ letter }: { letter: string }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="7" width="19" height="10" rx="3" />
      <text x="12" y="14.6" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="currentColor" stroke="none">{letter}</text>
    </svg>
  );
}

// One dot per open window, capped at three.
interface AppMediaSession {
  app_id: string;
  title: string;
  artist: string;
  is_playing: boolean;
}

function sessionForApp(app: AppInfo, sessions: AppMediaSession[]): AppMediaSession | undefined {
  const exe = (app.executable || app.path.split(/[\\/]/).pop() || "").toLowerCase().replace(/\.exe$/, "");
  if (!exe) return undefined;
  return sessions.find((s) => s.app_id.toLowerCase().replace(/\.exe$/, "").includes(exe));
}

// Window titles of an item, joined; unread counts live in them.
const windowTitles = (app: AppInfo) => app.all_hwnds?.map(([, title]) => title).join("\n") ?? "";

// Shown on apps that want attention, with the unread count when the app gives one.
function AttentionBadge({ count }: { count: number }) {
  return (
    <span className={`attention-badge${count > 0 ? " has-count" : ""}`}>
      {count > 99 ? "99+" : count > 0 ? count : null}
    </span>
  );
}

function WindowDots({ count, mode }: { count: number; mode: string }) {
  if (mode === "dots") {
    return (
      <div className="window-dots dots">
        {Array.from({ length: Math.min(Math.max(count, 1), 4) }, (_, i) => (
          <div key={i} className="window-dot" />
        ))}
      </div>
    );
  }
  return (
    <div className={`window-dots${mode === "bar" && count > 1 ? " multi" : ""}`}>
      <div className="active-indicator" />
    </div>
  );
}

let liveThumbnailGeneration = 0;

const PREVIEW_MAX_WIDTH = 260;
const PREVIEW_MAX_HEIGHT = 170;
const PREVIEW_DEFAULT_RATIO = 16 / 10;

function imageRatio(src: string): Promise<number> {
  if (!src) return Promise.resolve(PREVIEW_DEFAULT_RATIO);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : PREVIEW_DEFAULT_RATIO;
      resolve(Math.min(2.6, Math.max(0.5, ratio)));
    };
    img.onerror = () => resolve(PREVIEW_DEFAULT_RATIO);
    img.src = src;
  });
}

function previewBox(ratio: number) {
  const width = Math.round(Math.min(PREVIEW_MAX_WIDTH, PREVIEW_MAX_HEIGHT * ratio));
  return { width, height: Math.round(width / ratio) };
}

interface DockPreviewTooltipProps {
  app: AppInfo;
  previews: { hwnd: number; title: string; image: string; ratio: number }[];
  onClosePreview: (e: React.MouseEvent, hwnd: number) => void;
  renderMedia: (app: AppInfo) => React.ReactNode;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  zoom: number;
}

const MORPH_MS = 220;

function DockPreviewTooltip({
  app,
  previews,
  onClosePreview,
  renderMedia,
  onMouseEnter,
  onMouseLeave,
  zoom,
}: DockPreviewTooltipProps) {
  const t = useT();
  const morphedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  const isPresent = useIsPresent();

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    let delta = 0;
    if (rect.left < margin) delta = margin - rect.left;
    else if (rect.right > window.innerWidth - margin) delta = window.innerWidth - margin - rect.right;
    if (Math.abs(delta) > 0.5) setShift((s) => s + delta / (zoom || 1));
  }, [previews, zoom]);
  const [liveHwnds, setLiveHwnds] = useState<Set<number>>(() => new Set());
  const maxItemsWidth = (window.innerWidth - 16) / (zoom || 1) - 18;
  const itemsWidth = previews.reduce((sum, p) => sum + Math.max(150, previewBox(p.ratio).width + 16), 0);
  const gaps = 6 * (previews.length - 1);
  const fit = Math.min(1, (maxItemsWidth - gaps) / itemsWidth);
  const surfaceRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Coming from another app's card, start at its place and size and glide to this one.
  useLayoutEffect(() => {
    const card = rootRef.current;
    if (!card) return;
    const old = [...document.querySelectorAll<HTMLElement>('.preview-tooltip')].find((e) => e !== card);
    if (!old) return;
    morphedRef.current = true;
    const from = old.getBoundingClientRect();
    // A frame later, once the card has been clamped to the screen.
    const frame = requestAnimationFrame(() => {
      const to = card.getBoundingClientRect();
      if (!to.width) return;
      const px = card.offsetWidth / to.width;
      const dx = (from.left + from.width / 2 - to.left - to.width / 2) * px;
      // The frame changes size; what's inside keeps its final size and fades in.
      const parts = [...card.children] as HTMLElement[];
      const widths = parts.map((el) => el.offsetWidth);
      parts.forEach((el, i) => {
        el.style.width = `${widths[i]}px`;
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MORPH_MS, easing: 'ease-in' });
      });
      card.classList.add('morphing');
      const size = { minWidth: 0, opacity: 1 };
      const glide = card.animate(
        [
          { ...size, translate: `${dx}px 0`, width: `${from.width * px}px`, height: `${from.height * px}px` },
          { ...size, translate: '0 0', width: `${card.offsetWidth}px`, height: `${card.offsetHeight}px` },
        ],
        { duration: MORPH_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
      glide.onfinish = () => {
        card.classList.remove('morphing');
        parts.forEach((el) => { el.style.width = ''; });
      };
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    const generation = ++liveThumbnailGeneration;
    let cancelled = false;
    let rafId: number | null = null;
    let t1: any = null;
    let t2: any = null;

    const syncThumbnails = async () => {
      if (cancelled) return;
      const dpr = window.devicePixelRatio || 1;
      const targets: { hwnd: number; x: number; y: number; width: number; height: number }[] = [];

      for (const p of previews) {
        const el = surfaceRefs.current.get(p.hwnd);
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            // Windows draws these with sharp corners, so they sit just inside the rounded frame.
            const inset = 2;
            targets.push({
              hwnd: p.hwnd,
              x: Math.round((r.left + inset) * dpr),
              y: Math.round((r.top + inset) * dpr),
              width: Math.round((r.width - inset * 2) * dpr),
              height: Math.round((r.height - inset * 2) * dpr),
            });
          }
        }
      }

      if (targets.length > 0) {
        try {
          const active = await invoke<number[]>('set_live_thumbnails', { targets, clientAreaOnly: false });
          if (!cancelled && active) {
            setLiveHwnds(new Set(active));
          }
        } catch {}
      }
    };

    // Live thumbnails are drawn by Windows and can't follow a card that is still moving.
    const wait = setTimeout(() => {
      rafId = requestAnimationFrame(() => {
        syncThumbnails();
        t1 = setTimeout(syncThumbnails, 75);
        t2 = setTimeout(syncThumbnails, 160);
      });
    }, morphedRef.current ? MORPH_MS : 0);

    return () => {
      cancelled = true;
      clearTimeout(wait);
      if (rafId) cancelAnimationFrame(rafId);
      if (t1) clearTimeout(t1);
      if (t2) clearTimeout(t2);
      if (generation === liveThumbnailGeneration) invoke('clear_live_thumbnails').catch(() => {});
    };
  }, [previews]);

  useEffect(() => {
    let raf = 0;
    const ramp = (from: number, to: number, done?: () => void) => {
      const start = performance.now();
      const step = (now: number) => {
        const p = Math.min(1, (now - start) / 150);
        invoke('set_live_thumbnails_opacity', { opacity: Math.round(from + (to - from) * p) }).catch(() => {});
        if (p < 1) raf = requestAnimationFrame(step);
        else done?.();
      };
      raf = requestAnimationFrame(step);
    };
    if (isPresent) {
      ramp(0, 255);
      return () => cancelAnimationFrame(raf);
    }
    // Replaced by another app's card: it takes over at once, and owns the thumbnails now.
    if (document.querySelectorAll('.preview-tooltip').length > 1) {
      if (rootRef.current) rootRef.current.style.visibility = 'hidden';
      return;
    }
    ramp(255, 0, () => {
      setLiveHwnds(new Set());
      invoke('clear_live_thumbnails').then(() => invoke('set_live_thumbnails_opacity', { opacity: 255 })).catch(() => {});
    });
    return () => cancelAnimationFrame(raf);
  }, [isPresent]);

  return (
    <motion.div
      ref={rootRef}
      style={{ ['--pv-shift' as string]: `${shift}px` }}
      className={`preview-tooltip ${previews.length > 1 ? 'multi' : ''}`}
      // Keep a preview click from also running the dock item's click.
      onClick={(e) => e.stopPropagation()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div
        className="preview-items"
        style={{ maxWidth: maxItemsWidth }}
        onWheel={(e) => { e.currentTarget.scrollLeft += e.deltaY; }}
      >
        <AnimatePresence initial={false}>
        {previews.map((prev, idx) => {
          const isLive = liveHwnds.has(prev.hwnd);
          const full = previewBox(prev.ratio);
          const box = { width: Math.round(Math.max(94, full.width * fit)), height: 0 };
          box.height = Math.round(box.width / prev.ratio);
          return (
            <motion.div
              key={prev.hwnd}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="preview-item"
              style={{ width: Math.max(fit < 1 ? 110 : 150, box.width + 16) }}
              onClick={() => invoke('focus_window', { hwnd: prev.hwnd })}
            >
              <div
                className={`preview-surface ${isLive ? "has-live" : ""}`}
                style={{ width: box.width, height: box.height, aspectRatio: "auto", alignSelf: "center" }}
                ref={(el) => {
                  if (el) surfaceRefs.current.set(prev.hwnd, el);
                  else surfaceRefs.current.delete(prev.hwnd);
                }}
              >
                <div className="preview-live-mount" />
                {prev.image ? (
                  <img
                    src={prev.image}
                    alt={`Preview ${idx}`}
                    className={`preview-thumb-img ${isLive ? 'is-live' : ''}`}
                  />
                ) : (
                  !isLive && (
                    <div className="preview-fallback">
                      {app.icon ? (
                        <img src={app.icon} alt="" />
                      ) : (
                        <svg
                          className="preview-fallback-glyph"
                          width="48"
                          height="48"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="3" y="5" width="18" height="14" rx="2" />
                          <line x1="3" y1="9" x2="21" y2="9" />
                        </svg>
                      )}
                    </div>
                  )
                )}
              </div>
              <div className="preview-label">
                {app.icon && <img src={app.icon} alt="" />}
                <span>{prev.title || app.name}</span>
              </div>
              <button
                className="preview-close-btn"
                onClick={(e) => onClosePreview(e, prev.hwnd)}
                aria-label={t("dockmenu.closeWindow")}
              >
                <svg
                  width="10"
                  height="10"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </motion.div>
          );
        })}
        </AnimatePresence>
      </div>
      {renderMedia(app)}
    </motion.div>
  );
}

const tourDockAction = () => { emit('tour-dock-action').catch(() => {}); };

const Dock = memo(function Dock() {
  const t = useT();
  useEffect(() => {
    return initTheme({ backdrop: true });
  }, []);

  const [pinnedApps, setPinnedApps] = useState<AppInfo[]>([]);
  const [activeApps, setActiveApps] = useState<AppInfo[]>([]);
  const iconsRef = useRef<Record<string, string>>({});
  const [, setIconsTick] = useState(0); 
  const [dockMode, setDockMode] = useState(() => {
    const raw = localStorage.getItem("nectar-dock-mode") || "smart";
    if (raw === "auto-hide") return "smart";
    return raw;
  });
  const [dockPreviewEnabled, setDockPreviewEnabled] = useState(() => localStorage.getItem("nectar-dock-preview-enabled") !== "false");
  const [previewDelay, setPreviewDelay] = useState(() => { const v = localStorage.getItem("nectar-dock-preview-delay"); return v === null ? 300 : Number(v) || 0; });
  const [hideDelay, setHideDelay] = useState(() => Number(localStorage.getItem("nectar-dock-hide-delay")) || 800);
  const [dockAttentionEnabled, setDockAttentionEnabled] = useState(() => localStorage.getItem("nectar-dock-attention-enabled") !== "false");
  const [attentionWindows, setAttentionWindows] = useState<Set<number>>(() => new Set());
  const [dockSearchEnabled, setDockSearchEnabled] = useState(() => localStorage.getItem("nectar-dock-search-enabled") !== "false");
  const [dockCalendarEnabled, setDockCalendarEnabled] = useState(() => localStorage.getItem("nectar-dock-calendar-enabled") !== "false");
  const [legacyMode, setLegacyMode] = useState(() => localStorage.getItem("nectar-legacy-mode") === "true");
  const [dockTray, setDockTray] = useState(() => localStorage.getItem("nectar-dock-tray-enabled") !== "false");
  const [dockTaskView, setDockTaskView] = useState(() => localStorage.getItem("nectar-dock-taskview-enabled") === "true");
  const [dockShowDesktop, setDockShowDesktop] = useState(() => localStorage.getItem("nectar-dock-show-desktop-corner") === "true");
  const [dockRecycle, setDockRecycle] = useState(() => localStorage.getItem("nectar-dock-recycle-enabled") === "true");
  const [dockDrives, setDockDrives] = useState<string[]>(() => parseDrives(localStorage.getItem("nectar-dock-drives")));
  const [followTaskbar, setFollowTaskbar] = useState(() => localStorage.getItem("nectar-dock-follow-taskbar") === "true");
  const [perMonitorApps, setPerMonitorApps] = useState(() => localStorage.getItem("nectar-dock-per-monitor-apps") === "true");
  const [hiddenApps, setHiddenApps] = useState<HiddenApp[]>(() => parseHiddenApps(localStorage.getItem("nectar-dock-hidden-apps")));
  const [menuItems, setMenuItems] = useState<string[]>(() => parseMenuItems(localStorage.getItem("nectar-dock-menu-items")));
  const [dockIconOnly, setDockIconOnly] = useState(() => localStorage.getItem("nectar-dock-icon-only") === "true");
  const [windowIndicator, setWindowIndicator] = useState(() => localStorage.getItem("nectar-dock-indicator") ?? "bar");
  const [dockAdaptive, setDockAdaptive] = useState(() => localStorage.getItem("nectar-dock-adaptive") === "true");
  const [floatGap, setFloatGap] = useState(() => Number(localStorage.getItem("nectar-dock-float-gap")) || 0);
  const [startIcon, setStartIcon] = useState(() => localStorage.getItem("nectar-start-icon") || "default");
  const [isMaximized, setIsMaximized] = useState(false);
  const [dockMixedReorder, setDockMixedReorder] = useState(() => localStorage.getItem("nectar-dock-mixed-reorder") === "true");
  const [mixedOrder, setMixedOrder] = useState<string[]>([]);
  const [previewData, setPreviewData] = useState<{ id: string, previews: { hwnd: number, title: string, image: string, ratio: number }[] } | null>(null);
  const [isDockHovered, setIsDockHovered] = useState(false);
  const [isEdgeHovered, setIsEdgeHovered] = useState(false);
  const [isOverlapped, setIsOverlapped] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isShellSurfaceFocused, setIsShellSurfaceFocused] = useState(false);
  const [showAddPopup, setShowAddPopup] = useState(false);
  const [renameApp, setRenameApp] = useState<AppInfo | null>(null);
  const [dockNames, setDockNames] = useState<Record<string, string>>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("nectar-dock-names") ?? "{}");
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  });
  const popupOpen = showAddPopup || !!renameApp;
  const displayName = (app: AppInfo) =>
    dockNames[itemKey(app)] || (app.path === 'nectar-settings' && app.name === 'Settings' ? t('settings.title') : app.name);
  const saveName = (app: AppInfo, name: string) => {
    const key = itemKey(app);
    const next = { ...dockNames };
    const trimmed = name.trim();
    if (trimmed && trimmed !== app.name) next[key] = trimmed;
    else delete next[key];
    setDockNames(next);
    const value = JSON.stringify(next);
    localStorage.setItem("nectar-dock-names", value);
    invoke("save_setting", { key: "nectar-dock-names", value }).catch(console.error);
    setRenameApp(null);
    invoke('set_menu_open', { open: false, rect: null }).catch(() => {});
  };
  const [contextMenu, setContextMenu] = useState<{ x: number, y: number, app: AppInfo | null } | null>(null);
  const [contextMenuHeight, setContextMenuHeight] = useState(0);
  const [contextMenuWidth, setContextMenuWidth] = useState(0);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [hoveredApp, setHoveredApp] = useState<string | null>(null);
  const [pressedApp, setPressedApp] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isImpacted, setIsImpacted] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [startupAnimating, setStartupAnimating] = useState(false);
  const [customIcons, setCustomIcons] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const iconPickerTargetRef = useRef<string | null>(null);
  const toastTimerRef = useRef<any>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const [popupBottom, setPopupBottom] = useState(56);
  const [scale, setScale] = useState(() => parseFloat(localStorage.getItem("nectar-scale") || "1.0"));
  const [viewportWidth, setViewportWidth] = useState(() => window.innerWidth);
  const pinnedItemsRef = useRef<AppInfo[]>([]);
  const handleAppClickRef = useRef<(app: AppInfo) => void>(() => {});

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);



  // Measure the dock pill when the popup opens. The card tucks ~14px behind it,
  // so the seam stays fused even if the measurement is slightly off.
  useEffect(() => {
    if (popupOpen) {
      // From the dock's top edge, so a floating dock's gap counts too.
      const rect = dockRef.current?.getBoundingClientRect();
      if (rect && rect.height > 0) setPopupBottom((window.innerHeight - rect.top) / (scale || 1) - 14);
    }
  }, [popupOpen, scale]);

  const isCurrentlyHovered = isDockHovered || isEdgeHovered;
  const [interactionState, setInteractionState] = useState<'active' | 'grace' | 'none'>('none');
  const isAnyInteraction = isCurrentlyHovered || !!contextMenu || popupOpen;
  
  const previewTimerRef = useRef<any>(null);
  const isPreviewHoveredRef = useRef(false);
  const [mediaSessions, setMediaSessions] = useState<AppMediaSession[]>([]);
  const hoveredAppRef = useRef<string | null>(null);

  useEffect(() => {
    if (isAnyInteraction) {
      setInteractionState('active');
    } else if (interactionState !== 'none') {
      setInteractionState('grace');
      const timer = setTimeout(() => setInteractionState('none'), hideDelay);
      return () => clearTimeout(timer);
    }
  }, [isAnyInteraction, hideDelay]);

  // Start/Search open on this monitor works like the Windows taskbar: the dock shows in every mode.
  const isHidden = !isShellSurfaceFocused && (
    ((dockMode === 'smart' || dockMode === 'peek') && isFullscreen) ||
    (!startupAnimating && (
      (dockMode === 'smart' && isOverlapped && interactionState === 'none') ||
      (dockMode === 'peek' && interactionState === 'none')
    )));

  // Adaptive mode (fixed dock): stretch to a full-width taskbar while a window is maximized.
  const isAdaptive = dockAdaptive && dockMode === 'fixed' && isMaximized && isExpanded && !isHidden;
  const gap = isAdaptive ? 0 : floatGap;
  const floating = gap > 0;
  // Nearly full width, 24px margin per side. Width is pre-scale, so (viewport - 48*scale) / scale.
  const adaptiveWidth = (viewportWidth - 48 * scale) / scale;

  useEffect(() => {
    let cleared = false;

    const checkVisibility = async (): Promise<boolean> => {
      try {
        const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
        const visible = await getCurrentWebviewWindow().isVisible();
        if (visible) {
          setStartupAnimating(true);
          setIsReady(true);
          setTimeout(() => setIsImpacted(true), 280);
          setTimeout(() => setIsExpanded(true), 350);
          setTimeout(() => setStartupAnimating(false), 1500);
          return true;
        }
      } catch (_) {}
      return false;
    };

    // Keep polling until visible — no time cap, since the dock can be
    let attempts = 0;
    const interval = setInterval(async () => {
      if (cleared) return;
      attempts++;
      if (attempts > 25 && attempts % 5 !== 0) return;
      if (await checkVisibility()) {
        clearInterval(interval);
        cleared = true;
      }
    }, 200);

    // Also attempt immediately
    checkVisibility().then(ok => { if (ok) { clearInterval(interval); cleared = true; } });

    return () => { clearInterval(interval); cleared = true; };
  }, []);

  useEffect(() => {
    let lastSent = "";
    const updateRect = () => {
      if (dockRef.current) {
        const rect = dockRef.current.getBoundingClientRect();
        const hasPreview = !!previewData;
        const tip = hasPreview ? document.querySelector('.preview-tooltip')?.getBoundingClientRect() : undefined;
        const left = Math.min(rect.x - (hasPreview ? 500 : 0), tip?.left ?? rect.x);
        const right = Math.max(rect.right + (hasPreview ? 500 : 0), tip?.right ?? rect.right);
        const next = {
          x: Math.round(left),
          y: Math.round(rect.y) - (hasPreview ? 320 : 0),
          width: Math.round(right - left),
          height: Math.round(rect.height) + (hasPreview ? 320 : 0)
        };
        // Only the shown, expanded dock defines the overlap footprint.
        const expanded = isExpanded && !isHidden && !hasPreview;
        const key = `${next.x},${next.y},${next.width},${next.height},${expanded}`;
        if (key === lastSent) return;
        lastSent = key;
        invoke('update_dock_rect', { rect: next, expanded }).catch(() => { lastSent = ""; });
      }
    };

    updateRect();
    window.addEventListener('resize', updateRect);
    const observer = new ResizeObserver(updateRect);
    if (dockRef.current) observer.observe(dockRef.current);

    const poll = setVisibleInterval(updateRect, 500);

    return () => {
      window.removeEventListener('resize', updateRect);
      observer.disconnect();
      clearInterval(poll);
    };
  }, [isHidden, isExpanded, previewData, scale]);

  const refreshDockMode = () => {
    invoke<string>('get_dock_mode_for_window').then(setDockMode).catch(() => {});
  };

  useEffect(() => {
    const init = async () => {
      const settings: any = await invoke('load_settings').catch(() => ({}));
      const getVal = (key: string, fallback: string | null = null) => {
        const val = settings[key];
        if (val !== undefined && val !== null) return String(val);
        const local = localStorage.getItem(key);
        if (local !== null) return local;
        return fallback;
      };

      refreshDockMode();

      setHideDelay(Number(getVal("nectar-dock-hide-delay", "800")) || 800);
      setPreviewDelay(Number(getVal("nectar-dock-preview-delay", "300")) || 0);

      const preview = getVal("nectar-dock-preview-enabled", "true");
      setDockPreviewEnabled(preview === "true");
      setDockAttentionEnabled(getVal("nectar-dock-attention-enabled", "true") !== "false");

      const searchEnabled = getVal("nectar-dock-search-enabled", "true");
      setDockSearchEnabled(searchEnabled === "true");

      const calendarEnabled = getVal("nectar-dock-calendar-enabled", "true");
      setDockCalendarEnabled(calendarEnabled === "true");

      setLegacyMode(getVal("nectar-legacy-mode", "false") === "true");
      setDockTray(getVal("nectar-dock-tray-enabled", "true") !== "false");
      setDockTaskView(getVal("nectar-dock-taskview-enabled", "false") === "true");
      setDockShowDesktop(getVal("nectar-dock-show-desktop-corner", "false") === "true");
      setDockRecycle(getVal("nectar-dock-recycle-enabled", "false") === "true");
      setDockDrives(parseDrives(getVal("nectar-dock-drives", "[]")));
      setHiddenApps(parseHiddenApps(getVal("nectar-dock-hidden-apps", "[]")));
      setMenuItems(parseMenuItems(getVal("nectar-dock-menu-items")));

      const iconOnly = getVal("nectar-dock-icon-only", "false");
      setDockIconOnly(iconOnly === "true");
      setWindowIndicator(getVal("nectar-dock-indicator", "bar") ?? "bar");

      const adaptive = getVal("nectar-dock-adaptive", "false");
      setDockAdaptive(adaptive === "true");
      setFloatGap(Number(getVal("nectar-dock-float-gap", "0")) || 0);

      const startIconVal = getVal("nectar-start-icon", "default") || "default";
      setStartIcon(startIconVal);

      const mixedReorder = getVal("nectar-dock-mixed-reorder", "false");
      setDockMixedReorder(mixedReorder === "true");

      const scaleVal = getVal("nectar-scale");
      if (scaleVal !== null) setScale(parseFloat(scaleVal));

      const pinned = await invoke<AppInfo[]>('load_pinned_apps');
      setPinnedApps(pinned.map(a => ({ ...a, is_pinned: true })));
      pinned.forEach(app => fetchIcon(app.path, isBrowserHost(app.path) ? app.name : undefined));


      // Load custom icons
      try {
        const icons = await invoke<Record<string, string>>('get_custom_icons');
        setCustomIcons(icons);
      } catch (_) {}
    };
    init();

    // Sent to one dock by label, a global listen() would get them for every dock.
    const thisWindow = getCurrentWebviewWindow();

    const unlistenOverlap = thisWindow.listen<boolean>("dock-overlap", (event) => {
      setIsOverlapped(event.payload);
    });

    const unlistenEdgeHover = thisWindow.listen<boolean>("dock-edge-hover", (event) => {
      setIsEdgeHovered(event.payload);
    });

    const unlistenFullscreen = thisWindow.listen<boolean>("dock-fullscreen", (event) => {
      setIsFullscreen(event.payload);
      if (event.payload) {
        setIsEdgeHovered(false);
        setIsDockHovered(false);
      }
    });

    const unlistenShellSurface = thisWindow.listen<boolean>("dock-shell-surface", (event) => {
      setIsShellSurfaceFocused(event.payload);
    });

    const unlistenMonitors = listen("monitors-changed", refreshDockMode);

    const unlistenMaximized = thisWindow.listen<boolean>("dock-maximized", (event) => {
      setIsMaximized(event.payload);
    });

    return () => {
      unlistenMaximized.then(f => f());
      unlistenOverlap.then(f => f());
      unlistenEdgeHover.then(f => f());
      unlistenFullscreen.then(f => f());
      unlistenShellSurface.then(f => f());
      unlistenMonitors.then(f => f());
    };
  }, []);

  useSettingsSync(
    {
      "nectar-dock-mode": refreshDockMode,
      "nectar-dock-mode-by-monitor": refreshDockMode,
      "nectar-dock-monitor-mode": refreshDockMode,
      "nectar-dock-monitor-id": refreshDockMode,
      "nectar-dock-per-monitor-apps": (v) => setPerMonitorApps(v === true || v === "true"),
      "nectar-dock-follow-taskbar": (v) => setFollowTaskbar(v === true || v === "true"),
      "nectar-dock-hide-delay": (v) => setHideDelay(Number(v) || 800),
      "nectar-dock-preview-delay": (v) => setPreviewDelay(Number(v) || 0),
      "nectar-dock-preview-enabled": setDockPreviewEnabled,
      "nectar-dock-attention-enabled": (v) => setDockAttentionEnabled(v !== false && v !== "false"),
      "nectar-dock-search-enabled": setDockSearchEnabled,
      "nectar-dock-calendar-enabled": setDockCalendarEnabled,
      "nectar-legacy-mode": setLegacyMode,
      "nectar-dock-tray-enabled": (v) => setDockTray(v !== false && v !== "false"),
      "nectar-dock-taskview-enabled": setDockTaskView,
      "nectar-dock-show-desktop-corner": setDockShowDesktop,
      "nectar-dock-recycle-enabled": setDockRecycle,
      "nectar-dock-drives": (v) => setDockDrives(parseDrives(v)),
      "nectar-dock-hidden-apps": (v) => setHiddenApps(parseHiddenApps(v)),
      "nectar-dock-menu-items": (v) => setMenuItems(parseMenuItems(v)),
      "nectar-dock-icon-only": setDockIconOnly,
      "nectar-dock-indicator": (v) => setWindowIndicator(String(v)),
      "nectar-dock-adaptive": setDockAdaptive,
      "nectar-dock-float-gap": (v) => setFloatGap(Number(v) || 0),
      "nectar-start-icon": setStartIcon,
      "nectar-dock-mixed-reorder": setDockMixedReorder,
      "nectar-scale": setScale,
    }
  );

  useEffect(() => {
    let pollSeq = 0;

    const poll = async () => {
      if (isDragging) return;
      const seq = ++pollSeq;
      const running = await invoke<AppInfo[]>('get_active_windows');
      // Drop out-of-order responses, an old poll must not bring back closed apps.
      if (seq !== pollSeq) return;
      setActiveApps(prev => {
        const same = prev.length === running.length && prev.every((p, i) => {
          const r = running[i];
          return p.path === r.path && p.name === r.name && p.hwnd === r.hwnd && p.is_running === r.is_running && windowTitles(p) === windowTitles(r);
        });
        return same ? prev : running;
      });

      setActiveOrder(prev => {
        const newPaths = running.map(r => appIdentity(r.path, r.executable, r.name));
        const existingPaths = prev.filter(p => newPaths.includes(p));
        const addedPaths = newPaths.filter(p => !prev.includes(p));
        return [...existingPaths, ...addedPaths];
      });

      running.forEach(app => fetchIcon(app.path, app.name, app.hwnd));
    };

    poll();

    const unlistenWindowChange = listen("windows-changed", () => {
      poll();
    });

    const unlistenSettingsReset = listen("settings-reset", () => {
      localStorage.clear();
      window.location.reload();
    });

    const unlistenIconCache = listen("icon-cache-cleared", () => {
      window.location.reload();
    });

    // Safety net: even if a window event is missed, converge on the real state
    const interval = setVisibleInterval(poll, 10000);

    // Windows that flashed for attention; the backend drops them once they're activated or closed
    invoke<number[]>('get_attention_windows').then(list => setAttentionWindows(new Set(list))).catch(() => {});
    const unlistenAttention = listen<number[]>("app-attention", (event) => {
      setAttentionWindows(new Set(event.payload));
    });

    return () => {
      clearInterval(interval);
      unlistenAttention.then(f => f());
      unlistenWindowChange.then(f => f());
      unlistenSettingsReset.then(f => f());
      unlistenIconCache.then(f => f());
    };
  }, [isDragging, perMonitorApps]);

  const [taskbarKeys, setTaskbarKeys] = useState<Set<string>>(new Set());

  // Reloads the pins when following is switched and whenever the taskbar's own list changes.
  const followedOnce = useRef(followTaskbar);
  useEffect(() => {
    const reload = async () => {
      const pinned = await invoke<AppInfo[]>('load_pinned_apps');
      const taskbar = followTaskbar ? await invoke<AppInfo[]>('taskbar_pin_list') : [];
      setTaskbarKeys(new Set(taskbar.map(itemKey)));
      setPinnedApps(pinned.map(a => ({ ...a, is_pinned: true })));
      pinned.forEach(app => fetchIcon(app.path, isBrowserHost(app.path) ? app.name : undefined));
    };
    if (followTaskbar || followedOnce.current) reload().catch(console.error);
    followedOnce.current = followTaskbar;
    if (!followTaskbar) return;
    const unlisten = listen("taskbar-pins-changed", () => { reload().catch(console.error); });
    return () => { unlisten.then(f => f()); };
  }, [followTaskbar]);

  const fetchIcon = async (path: string, name?: string, hwnd?: number, retryCount = 0) => {
    const isHost = isBrowserHost(path);
    const cacheKey = isHost && name ? `${path}:${name.toLowerCase()}` : (hwnd ? `${path}-${hwnd}` : path);
    
    if (iconsRef.current[cacheKey]) return;
    try {
      const icon = await invoke<string | null>('get_app_icon', { path, name: name || null, hwnd: hwnd || null });
      if (icon) {
        iconsRef.current[cacheKey] = icon;
        if (!isHost) iconsRef.current[path] = icon;
        setIconsTick(t => t + 1);
      } else if (retryCount < 3 && !hwnd) {
        setTimeout(() => fetchIcon(path, name, undefined, retryCount + 1), 3000 * (retryCount + 1));
      }
    } catch (e) {
      console.error(`Failed to fetch icon for ${path}:`, e);
      if (retryCount < 3 && !hwnd) {
        setTimeout(() => fetchIcon(path, name, undefined, retryCount + 1), 3000 * (retryCount + 1));
      }
    }
  };

  const handleClearIconCache = async () => {
    try {
      await invoke('clear_icon_cache');
      iconsRef.current = {};
      setIconsTick(t => t + 1);
      pinnedApps.forEach(app => fetchIcon(app.path, isBrowserHost(app.path) ? app.name : undefined));
    } catch (e) {
      console.error("Failed to clear icon cache:", e);
    }
  };

  const handleIconFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = iconPickerTargetRef.current;
    if (!file || !target) return;

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUri = reader.result as string;
      try {
        const newIcon = await invoke<string>('set_custom_icon', {
          cacheKey: target,
          iconData: dataUri
        });
        setCustomIcons(prev => ({ ...prev, [target]: newIcon }));
      } catch (err) {
        const msg = typeof err === 'string' ? err : t('dockmenu.iconError');
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        setToast(msg);
        toastTimerRef.current = setTimeout(() => setToast(null), 4000);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRemoveCustomIcon = async (app: AppInfo) => {
    try {
      await invoke('remove_custom_icon', { path: app.path, name: app.name || null });
      const isHost = isBrowserHost(app.path);
      const ck = isHost && app.name ? `${app.path}:${app.name.toLowerCase()}` : (app.hwnd ? `${app.path}-${app.hwnd}` : app.path);
      setCustomIcons(prev => {
        const next = { ...prev };
        delete next[ck];
        delete next[app.path];
        return next;
      });
      // Invalidate only this app's cached icon and re-fetch only this app
      delete iconsRef.current[ck];
      delete iconsRef.current[app.path];
      if (app.hwnd) delete iconsRef.current[`${app.path}-${app.hwnd}`];
      setIconsTick(t => t + 1);
      fetchIcon(app.path, app.name, app.hwnd);
    } catch (err) {
      console.error("Failed to remove custom icon:", err);
    }
  };

  const handleClosePreview = async (e: React.MouseEvent, hwnd: number) => {
    e.stopPropagation();
    setPreviewData(prev => {
      if (!prev) return null;
      const remaining = prev.previews.filter(p => p.hwnd !== hwnd);
      if (remaining.length === 0) {
        setHoveredApp(null);
        return null;
      }
      return { ...prev, previews: remaining };
    });
    try {
      await invoke('clear_live_thumbnails');
      await invoke('close_window', { hwnd });
    } catch (err) {
      console.error("Failed to close window:", err);
    }
  };

  const handleAppClick = async (app: AppInfo) => {
    try {
      if (app.path === 'start') {
        await invoke('open_app', { appName: 'start' });
      } else if (app.all_hwnds && app.all_hwnds.length > 1) {
        // Several windows: bring the most recent forward, then cycle.
        await invoke('focus_app_windows', { hwnds: app.all_hwnds.map(([hwnd]) => hwnd) });
      } else if (app.hwnd) {
        await invoke('focus_window', { hwnd: app.hwnd });
      } else {
        await invoke('open_app', { appName: app.path, args: app.args ?? null });
      }
    } catch (e) {
      console.error(`Failed to interact with ${app.name}:`, e);
    }
  };

  const handleNewInstance = async (app: AppInfo) => {
    if (!app || app.path === 'start') return;
    try {
      await invoke('launch_new_instance', { appPath: app.path, appName: app.name, args: app.args ?? null });
    } catch (e) {
      console.error(`Failed to launch a new instance of ${app.name}:`, e);
    }
  };

  // Middle-click opens a new instance like the taskbar. The mousedown preventDefault
  // stops the autoscroll cursor.
  const handleMiddleClick = (e: React.MouseEvent, app: AppInfo) => {
    if (e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    tourDockAction();
    handleNewInstance(app);
  };

  const togglePin = async (app: AppInfo) => {
    let newPinned;
    if (app.is_pinned) {
      newPinned = pinnedApps.filter(a => itemKey(a) !== itemKey(app));
    } else {
      // Same app pinned under another entry shape (running window vs shortcut) must not duplicate.
      if (pinnedApps.some(a => isSameApp(a, app))) return;
      newPinned = [...pinnedApps, { ...app, is_pinned: true, is_running: false, hwnd: undefined }];
      fetchIcon(app.path, app.name); 
    }
    setPinnedApps(newPinned);
    await invoke('save_pinned_apps', { apps: newPinned });
    closeMenu();
  };

  const menuRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);



  const handleContextMenu = (e: React.MouseEvent, app: AppInfo | null) => {
    e.stopPropagation();
    e.preventDefault();
    tourDockAction();
    setHoveredApp(null);
    setPreviewData(null);
    setContextMenuHeight(0);
    setContextMenuWidth(0);
    const dockRect = dockRef.current?.getBoundingClientRect();
    const target = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setContextMenu({
      x: app ? target.left + target.width / 2 : (dockRect ? dockRect.left + dockRect.width / 2 : e.clientX),
      y: dockRect ? dockRect.top : e.clientY,
      app,
    });
  };

  const closeMenu = () => {
    setContextMenu(null);
    setActiveSubmenu(null);
    invoke('set_menu_open', { open: false, rect: null }).catch(() => {});
  };

  const closePopup = () => {
    setShowAddPopup(false);
    setRenameApp(null);
    invoke('set_menu_open', { open: false, rect: null }).catch(() => {});
  };

  useLayoutEffect(() => {
    if (contextMenu && menuRef.current) {
      const measured = menuRef.current.getBoundingClientRect().height;
      if (measured > 0 && Math.abs(measured - contextMenuHeight) > 0.5) {
        setContextMenuHeight(measured);
      }
      const measuredWidth = menuRef.current.getBoundingClientRect().width;
      if (measuredWidth > 0 && Math.abs(measuredWidth - contextMenuWidth) > 0.5) {
        setContextMenuWidth(measuredWidth);
      }
    } else if (!contextMenu && (contextMenuHeight !== 0 || contextMenuWidth !== 0)) {
      setContextMenuHeight(0);
      setContextMenuWidth(0);
    }
  }, [contextMenu, contextMenuHeight, contextMenuWidth]);

  useEffect(() => {
    let open = false;
    let rect = null;

    if (contextMenu && menuRef.current) {
      const r = menuRef.current.getBoundingClientRect();
      rect = { 
        x: Math.round(r.x), 
        y: Math.round(r.y), 
        width: Math.round(r.width + (activeSubmenu ? 160 : 0)), 
        height: Math.round(r.height) 
      };
      open = true;
    } else if (popupOpen && popupRef.current) {
      const r = popupRef.current.getBoundingClientRect();
      rect = { 
        x: Math.round(r.x), 
        y: Math.round(r.y), 
        width: Math.round(r.width), 
        height: Math.round(r.height) 
      };
      open = true;
    }

    invoke('set_menu_open', { open, rect }).catch(() => {});

  }, [contextMenu, contextMenuHeight, contextMenuWidth, popupOpen, pinnedApps, activeApps, activeSubmenu, scale]);

  const dockItems = useMemo(() => {
    const runningMap = new Map();
    activeApps.forEach(a => {
      const id = appIdentity(a.path, a.executable, a.name);
      if (!runningMap.has(id)) runningMap.set(id, a);
    });
    
    const matchedRunningKeys = new Set<string>();

    const findRunningApp = (p: AppInfo) => {
      const pinWebApp = webAppId(p.args);
      if (pinWebApp) {
        const found = activeApps.find(a => webAppId(a.args) === pinWebApp);
        if (found) {
          matchedRunningKeys.add(appIdentity(found.path, found.executable, found.name));
          return found;
        }
      }

      // 1. Try exact match by identity
      const id = appIdentity(p.path, p.executable, p.name);
      let running = runningMap.get(id);
      if (running) {
        matchedRunningKeys.add(appIdentity(running.path, running.executable, running.name));
        return running;
      }

      // 2. Try match by path (without executable)
      const pathId = appIdentity(p.path);
      running = runningMap.get(pathId);
      if (running) {
        matchedRunningKeys.add(appIdentity(running.path, running.executable, running.name));
        return running;
      }

      // Windows carry a profile only while profiles are split; then a pin takes its own profile's windows.
      const pinProfile = profileDirectory(p.args) ?? 'Default';
      const sameProfile = (a: AppInfo) => !isBrowserHost(a.path) || (!pinWebApp && !webAppId(a.args) && (profileDirectory(a.args) ?? pinProfile) === pinProfile);

      // 3. Try fallback match by executable name if defined. File Explorer pinned from Start is stored by
      const pinExe = p.executable
        ?? (/^(shell:appsfolder\\)?microsoft\.windows\.explorer$/i.test(p.path) ? 'explorer.exe' : undefined);
      if (pinExe) {
        const targetExe = pinExe.toLowerCase();
        const found = activeApps.find(a => !isIdentifier(a.path) && a.executable?.toLowerCase() === targetExe && sameProfile(a));
        if (found) {
          matchedRunningKeys.add(appIdentity(found.path, found.executable, found.name));
          return found;
        }
      }

      // 4. Try fallback match by path's file name (e.g., if path is "msedge" and running app's executable is "msedge.exe")
      const pinFilename = p.path.split('/').pop()?.split('\\').pop()?.toLowerCase() || "";
      if (pinFilename) {
        const found = activeApps.find(a => {
          if (isIdentifier(a.path) || !sameProfile(a)) return false;
          const runExe = a.executable?.toLowerCase() || a.path.split('/').pop()?.split('\\').pop()?.toLowerCase() || "";
          return runExe === pinFilename || runExe === `${pinFilename}.exe` || `${runExe}.exe` === pinFilename;
        });
        if (found) {
          matchedRunningKeys.add(appIdentity(found.path, found.executable, found.name));
          return found;
        }
      }

      // 5. Store pins use the AUMID; match on package family when the window has none.
      const pinFamily = packageFamilyFromAumid(p.path);
      if (pinFamily) {
        const found = activeApps.find(a => (packageFamilyFromAumid(a.path) ?? packageFamilyFromWindowsAppsPath(a.path)) === pinFamily);
        if (found) {
          matchedRunningKeys.add(appIdentity(found.path, found.executable, found.name));
          return found;
        }
      }

      return undefined;
    };

    const pinned: AppInfo[] = [
      { name: 'Start', path: 'start', icon: null, is_running: false, is_pinned: true, hwnd: undefined, all_hwnds: undefined, executable: undefined },
      ...pinnedApps.map(p => {
        const running = findRunningApp(p);
        return { ...p, is_running: !!running, hwnd: running?.hwnd, all_hwnds: running?.all_hwnds };
      }).filter(p => !hiddenApps.some(h => h.id === appIdentity(p.path, p.executable, p.name)))
    ];

    const unpinned = activeOrder
      .map(id => activeApps.find(a => appIdentity(a.path, a.executable, a.name) === id))
      .filter((a): a is AppInfo => !!a && !matchedRunningKeys.has(appIdentity(a.path, a.executable, a.name)) && !hiddenApps.some(h => h.id === appIdentity(a.path, a.executable, a.name)));

    return [...pinned, ...unpinned];
  }, [pinnedApps, activeApps, activeOrder, hiddenApps]);

  const nectarOptionsMenu = () => {
    const on = (id: string) => menuItems.includes(id);
    const hasTop = ["calendar", "settings", "taskmgr", "restart", "clearicons"].some(on);
    if (!hasTop && !on("quit")) return null;
    return (
      <div
        className="menu-item has-submenu"
        onMouseEnter={() => setActiveSubmenu('nectar')}
        onMouseLeave={() => setActiveSubmenu(null)}
      >
        {t("dockmenu.options")}
        <span className="submenu-arrow">▶</span>
        <div className="submenu">
          {on("calendar") && <div className="menu-item" onClick={() => { invoke('open_calendar_window'); closeMenu(); }}>{t("dockmenu.openCalendar")}</div>}
          {on("settings") && <div className="menu-item" onClick={() => { invoke('open_settings_window'); closeMenu(); }}>{t("dockmenu.openSettings")}</div>}
          {on("taskmgr") && <div className="menu-item" onClick={() => { invoke('open_app', { appName: 'taskmgr' }); closeMenu(); }}>{t("dockmenu.taskManager")}</div>}
          {on("restart") && <div className="menu-item" onClick={() => invoke('restart_nectar')}>{t("general.restart")}</div>}
          {on("clearicons") && <div className="menu-item" onClick={() => { handleClearIconCache(); closeMenu(); }}>{t("dockmenu.clearIconCache")}</div>}
          {hasTop && on("quit") && <div className="menu-divider" />}
          {on("quit") && <div className="menu-item quit" onClick={() => invoke('quit_nectar')}>{t("general.quit")}</div>}
        </div>
      </div>
    );
  };

  const hideFromDock = (app: AppInfo) => {
    const id = appIdentity(app.path, app.executable, app.name);
    if (hiddenApps.some(h => h.id === id)) return;
    const next = [...hiddenApps, { id, name: app.name }];
    setHiddenApps(next);
    const value = JSON.stringify(next);
    localStorage.setItem("nectar-dock-hidden-apps", value);
    invoke("save_setting", { key: "nectar-dock-hidden-apps", value }).catch(console.error);
    closeMenu();
  };

  const startItem = useMemo(() => dockItems.find(i => i.path === 'start') as AppInfo, [dockItems]);

  const attentionBadge = (app: AppInfo) => {
    if (!dockAttentionEnabled || legacyMode || !app.is_running) return null;
    const { flashing, count } = appAttention(app, attentionWindows);
    return flashing || count > 0 ? <AttentionBadge count={count} /> : null;
  };
  const pinnedItems = useMemo(() => dockItems.filter(i => i.path !== 'start' && i.is_pinned), [dockItems]);
  const unpinnedItems = useMemo(() => dockItems.filter(i => !i.is_pinned), [dockItems]);

  // Latest state for the Win+Number listener, which subscribes only once.
  useEffect(() => {
    pinnedItemsRef.current = pinnedItems;
    handleAppClickRef.current = handleAppClick;
  });

  // Which launcher the search icon couldn't open (it fell back to Windows Search), shown for a few seconds
  const [searchNote, setSearchNote] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unlisten = getCurrentWebviewWindow().listen<string>("dock-search-note", (event) => {
      setSearchNote(event.payload);
      clearTimeout(timer);
      timer = setTimeout(() => setSearchNote(null), 4500);
    });
    return () => {
      clearTimeout(timer);
      unlisten.then(f => f());
    };
  }, []);

  useEffect(() => {
    // Backend claims Win+1-9 while the taskbar is hidden and tells us the slot, same as clicking that icon.
    const unlisten = getCurrentWebviewWindow().listen<number>("dock-win-number", (event) => {
      const app = pinnedItemsRef.current[event.payload];
      if (app) handleAppClickRef.current(app);
    });
    return () => { unlisten.then(f => f()); };
  }, []);

  const combinableItems = useMemo(() => dockItems.filter(i => i.path !== 'start'), [dockItems]);
  const mixedItems = useMemo(() => {
    if (!dockMixedReorder) return combinableItems;
    const known = combinableItems.filter(i => mixedOrder.includes(itemKey(i)));
    const unknown = combinableItems.filter(i => !mixedOrder.includes(itemKey(i)));
    known.sort((a, b) => mixedOrder.indexOf(itemKey(a)) - mixedOrder.indexOf(itemKey(b)));
    return [...known, ...unknown];
  }, [combinableItems, dockMixedReorder, mixedOrder]);

  // Keyed by identity, not path: web apps in one browser share an exe path.
  const handleReorder = (newKeys: string[]) => {
    const oldKeys = pinnedApps.map(itemKey);
    if (JSON.stringify(newKeys) !== JSON.stringify(oldKeys)) {
      const reordered = newKeys
        .map(key => pinnedApps.find(p => itemKey(p) === key))
        .filter((p): p is AppInfo => !!p);
      setPinnedApps(reordered);
    }
  };

  const handleDragEnd = () => {
    tourDockAction();
    setIsDragging(false);
    setPressedApp(null);
    invoke('save_pinned_apps', { apps: pinnedApps }).catch(console.error);
  };

  const handleUnpinnedReorder = (newPaths: string[]) => {
    setActiveOrder(newPaths);
  };

  const handleUnpinnedDragEnd = () => {
    setIsDragging(false);
    setPressedApp(null);
  };

  const handleMixedReorder = (newKeys: string[]) => {
    setMixedOrder(newKeys);
    const pinnedKeys = new Set(pinnedApps.map(itemKey));
    const newPinnedOrder = newKeys.filter(k => pinnedKeys.has(k));
    const oldPinnedOrder = pinnedApps.map(itemKey);
    if (JSON.stringify(newPinnedOrder) !== JSON.stringify(oldPinnedOrder)) {
      const reordered = newPinnedOrder
        .map(key => pinnedApps.find(p => itemKey(p) === key))
        .filter((p): p is AppInfo => !!p);
      setPinnedApps(reordered);
    }
  };

  const handleMixedDragEnd = (app: AppInfo) => {
    setIsDragging(false);
    setPressedApp(null);
    if (app.is_pinned) {
      invoke('save_pinned_apps', { apps: pinnedApps }).catch(console.error);
    }
  };

  useEffect(() => {
    // Only report true dock-window hover, not the edge-hover from Rust,
    // to avoid a feedback loop that keeps the dock open.
    invoke('set_dock_hovered', { hovered: isDockHovered }).catch(() => {});
  }, [isDockHovered]);

  useEffect(() => {
    invoke('set_dock_dragging', { dragging: isDragging }).catch(() => {});
  }, [isDragging]);

  useEffect(() => {
    const handleBlur = () => {
      closeMenu();
      closePopup();
    };
    window.addEventListener('blur', handleBlur);
    return () => window.removeEventListener('blur', handleBlur);
  }, []);

  const hoveredPreviewSig = useMemo(() => {
    const item = hoveredApp ? dockItems.find(a => itemKey(a) === hoveredApp) : undefined;
    if (!item) return "";
    return `${item.is_running ? 1 : 0}:${item.all_hwnds?.map(([h]) => h).join(",") ?? item.hwnd ?? ""}`;
  }, [hoveredApp, dockItems]);

  const previewOrderRef = useRef(new Map<number, number>());

  useEffect(() => {
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
    isPreviewHoveredRef.current = false;
    hoveredAppRef.current = hoveredApp;

    if (!hoveredApp) {
      const timer = setTimeout(() => setPreviewData(null), 100);
      return () => clearTimeout(timer);
    }

    if (hoveredApp && !isDragging && !contextMenu) {
      const app = dockItemsRef.current.find(a => itemKey(a) === hoveredApp);
      if (app && app.is_running) {
        const hwndsToCapture = app.all_hwnds || (app.hwnd ? [[app.hwnd, app.name]] : []);
        const pixelScale = (window.devicePixelRatio || 1) * (scale || 1);

        previewTimerRef.current = setTimeout(async () => {
          try {
            const results = await Promise.all(
              hwndsToCapture.map(async ([hwnd, title]) => {
                for (let attempt = 0; attempt < 3; attempt++) {
                  if (attempt > 0) {
                    await new Promise((r) => setTimeout(r, 120));
                    if (hoveredAppRef.current !== itemKey(app)) break;
                  }
                  try {
                    const res = await invoke<[string, number] | null>("capture_window_thumbnail", { hwnd, maxWidth: Math.ceil(PREVIEW_MAX_WIDTH * pixelScale), maxHeight: Math.ceil(PREVIEW_MAX_HEIGHT * pixelScale) });
                    if (res && res[0]) {
                      const [image, lastFocused] = res;
                      return { hwnd, title, image, lastFocused };
                    }
                  } catch {}
                }
                return { hwnd, title, image: "", lastFocused: 0 };
              })
            );

            const captured = results
              .filter((r): r is { hwnd: number, title: string, image: string, lastFocused: number } => r !== null)
              .map(({ hwnd, title, image }) => ({ hwnd, title, image }));
            const order = previewOrderRef.current;
            for (const c of [...captured].sort((a, b) => a.hwnd - b.hwnd)) {
              if (!order.has(c.hwnd)) order.set(c.hwnd, order.size);
            }
            captured.sort((a, b) => (order.get(a.hwnd) ?? 0) - (order.get(b.hwnd) ?? 0));
            const sized = await Promise.all(captured.map(async (c) => ({ ...c, ratio: await imageRatio(c.image) })));

            const currentHovered = hoveredAppRef.current;
            if (sized.length > 0 && currentHovered === itemKey(app)) {
              setPreviewData({ id: itemKey(app), previews: sized });
              tourDockAction();
            } else if (currentHovered === itemKey(app)) {
              setPreviewData(null);
            }
          } catch (e) {
            console.error("Failed to capture thumbnails:", e);
            setPreviewData(null);
          }
        // Moving on from an open preview doesn't wait again.
        }, document.querySelector('.preview-tooltip') ? 30 : previewDelay);
      } else {
        setPreviewData(null);
      }
    }

    return () => {
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current);
    };
  }, [hoveredApp, isDragging, hoveredPreviewSig, contextMenu, previewDelay]);

  const dockItemsRef = useRef(dockItems);
  dockItemsRef.current = dockItems;

  useEffect(() => {
    let key: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      key = null;
      if (timer) clearTimeout(timer);
      timer = undefined;
    };
    const over = (x: number, y: number) => {
      const ratio = window.devicePixelRatio || 1;
      const el = document.elementFromPoint(x / ratio, y / ratio)?.closest('[data-app-key]');
      const next = el?.getAttribute('data-app-key') ?? null;
      if (next === key) return;
      clear();
      if (!next) return;
      key = next;
      tourDockAction();
      timer = setTimeout(() => {
        const app = dockItemsRef.current.find((a) => itemKey(a) === next);
        const hwnd = app?.hwnd ?? app?.all_hwnds?.[0]?.[0];
        if (app?.is_running && hwnd) invoke('bring_window_forward', { hwnd }).catch(() => {});
      }, 650);
    };
    const unlistenDrop = getCurrentWebviewWindow().onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === 'over') over(payload.position.x, payload.position.y);
      else clear();
    });
    const unlistenOver = listen<{ x: number; y: number }>('dock-file-drag', (event) => over(event.payload.x, event.payload.y));
    const unlistenEnd = listen('dock-file-drag-end', clear);
    invoke('setup_shelf_drop').catch(() => {});
    return () => {
      clear();
      unlistenDrop.then((f) => f());
      unlistenOver.then((f) => f());
      unlistenEnd.then((f) => f());
    };
  }, []);

  const previewAppId = dockPreviewEnabled ? previewData?.id : undefined;
  useEffect(() => {
    if (!previewAppId) {
      setMediaSessions([]);
      return;
    }
    const refresh = () => invoke<AppMediaSession[]>('get_app_media_sessions').then(setMediaSessions).catch(() => {});
    refresh();
    const timer = setVisibleInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [previewAppId]);

  const controlMedia = (e: React.MouseEvent, session: AppMediaSession, action: 'previous' | 'play_pause' | 'next') => {
    e.stopPropagation();
    invoke('app_media_control', { appId: session.app_id, action })
      .then(() => setTimeout(() => invoke<AppMediaSession[]>('get_app_media_sessions').then(setMediaSessions).catch(() => {}), 300))
      .catch(() => {});
  };

  const renderPreviewMedia = (app: AppInfo) => {
    const session = sessionForApp(app, mediaSessions);
    if (!session || !session.title) return null;
    return (
      <div className="preview-media" onClick={(e) => e.stopPropagation()}>
        <div className="preview-media-info">
          <span className="preview-media-title">{session.title}</span>
          {session.artist && <span className="preview-media-artist">{session.artist}</span>}
        </div>
        <div className="preview-media-controls">
          <button aria-label={t("media.previous")} onClick={(e) => controlMedia(e, session, 'previous')}><SkipBackIcon size={14} /></button>
          <button
            aria-label={session.is_playing ? t("media.pause") : t("media.play")}
            onClick={(e) => controlMedia(e, session, 'play_pause')}
          >
            {session.is_playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
          </button>
          <button aria-label={t("media.next")} onClick={(e) => controlMedia(e, session, 'next')}><SkipForwardIcon size={14} /></button>
        </div>
      </div>
    );
  };

  const renderShortcut = (id: string, label: string, delay: number, onClick: (rect: DOMRect, e: React.MouseEvent) => void, icon: React.ReactNode) => (
    <motion.div
      key={id}
      initial={{ opacity: 0, scale: 0 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ opacity: { duration: 0.15, delay }, scale: { type: "spring", stiffness: 400, damping: 25, delay } }}
      className="dock-icon-wrapper"
      onMouseEnter={() => setHoveredApp(id)}
      onMouseLeave={() => { setHoveredApp(null); setPressedApp(null); }}
    >
      {(!dockPreviewEnabled || hoveredApp === id) && <div className="tooltip">{label}</div>}
      <motion.div
        className="dock-icon"
        variants={ICON_VARIANTS}
        animate={pressedApp === id ? "tap" : (hoveredApp === id ? "hover" : "idle")}
        onPointerDown={() => setPressedApp(id)}
        onPointerUp={() => setPressedApp(null)}
        onPointerCancel={() => setPressedApp(null)}
        onClick={(e) => { e.stopPropagation(); onClick(e.currentTarget.getBoundingClientRect(), e); }}
      >
        {icon}
      </motion.div>
    </motion.div>
  );

  return (
    <div className={`dock-container ${isDragging ? 'dragging' : ''}`} onClick={closeMenu}>
      <div style={{ width: '100%', height: '100%', display: 'flex', justifyContent: 'center', alignItems: 'flex-end' }}>
        <motion.div
          ref={dockRef}
          layout={!startupAnimating}
          className={`dock ${isExpanded && !isHidden ? 'dock-expanded' : ''} ${isImpacted && !isExpanded && !isHidden ? 'dock-impacted' : ''} ${dockIconOnly ? 'dock-icon-only' : ''} ${isAdaptive ? 'dock-adaptive' : ''} ${floating ? 'dock-floating' : ''}`}
          onMouseEnter={() => setIsDockHovered(true)}
          onMouseLeave={() => { setIsDockHovered(false); setHoveredApp(null); setPressedApp(null); }}
        initial={{ y: -800, opacity: 1, width: 34, height: 34, borderTopLeftRadius: 17, borderTopRightRadius: 17, borderBottomLeftRadius: 17, borderBottomRightRadius: 17 }}
        animate={{
          y: !isReady ? -800 : (isHidden ? 100 + gap : 0),
          width: isExpanded && !isHidden ? (isAdaptive ? adaptiveWidth : 'auto') : 34,
          height: isExpanded && !isHidden ? 'auto' : 34,
          borderTopLeftRadius: (isImpacted || isExpanded) && !isHidden ? 18 : 17,
          borderTopRightRadius: (isImpacted || isExpanded) && !isHidden ? 18 : 17,
          borderBottomLeftRadius: (isImpacted || isExpanded) && !isHidden ? (floating ? 18 : 0) : 17,
          borderBottomRightRadius: (isImpacted || isExpanded) && !isHidden ? (floating ? 18 : 0) : 17,
          opacity: 1,
          scale: scale,
        }}
        transition={{
          y: { type: "spring", stiffness: 400, damping: 35, mass: 0.8 },
          // Critically damped so the dock grows and settles without wobbling
          width: DOCK_SPRING,
          height: DOCK_SPRING,
          layout: isDragging ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 35 },
          borderTopLeftRadius: DOCK_SPRING,
          borderTopRightRadius: DOCK_SPRING,
          borderBottomLeftRadius: DOCK_SPRING,
          borderBottomRightRadius: DOCK_SPRING,
          opacity: { type: "tween", duration: 0.2 },
          scale: { duration: 0 },
        }}
        style={{ originX: 0.5, originY: 1, minWidth: 34, marginBottom: gap }}
        onContextMenu={(e) => handleContextMenu(e, null)}
      >
        <SurfaceShape
          edge="bottom"
          flare={isExpanded && !isHidden && !floating ? 13 : 0}
          settling={startupAnimating}
          radius={(isImpacted || isExpanded) && !isHidden ? 18 : 17}
          edgeRadius={(isImpacted || isExpanded) && !isHidden ? (floating ? 18 : 0) : 17}
        />
        {!isHidden && <span className="winter-cap" aria-hidden="true"><i /></span>}
        <AnimatePresence>
          {isExpanded && (
            <motion.div
              key="dock-content"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15, delay: startupAnimating ? 0.3 : 0 }}
              className="dock-reorder-container"
            >
              {startItem && (
                <motion.div
                  initial={{ opacity: 0, scale: 0 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ opacity: { duration: 0.15, delay: 0.15 }, scale: { type: "spring", stiffness: 400, damping: 25, delay: 0.15 } }}
                  className="dock-icon-wrapper"
                  onContextMenu={(e) => handleContextMenu(e, startItem)}
                  onMouseEnter={() => setHoveredApp(itemKey(startItem))}
                  onMouseLeave={() => { setHoveredApp(null); setPressedApp(null); }}
                >
                  {(!dockPreviewEnabled || (dockPreviewEnabled && hoveredApp === itemKey(startItem))) && (
                    <div className="tooltip">{t("dockmenu.start")}</div>
                  )}
                  <motion.div 
                    className="dock-icon"
                    variants={ICON_VARIANTS}
                    animate={pressedApp === itemKey(startItem) ? "tap" : (hoveredApp === itemKey(startItem) ? "hover" : "idle")}
                    onPointerDown={() => setPressedApp(itemKey(startItem))}
                    onPointerUp={() => setPressedApp(null)}
                    onPointerCancel={() => setPressedApp(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAppClick(startItem);
                    }}
                  >
                    <img src={resolveStartIcon(startIcon)} alt="Start" className={startIcon === "default" ? "nectar-icon-img" : "nectar-icon-img start-img"} style={startIcon.startsWith("custom:") ? { borderRadius: "8px" } : undefined} draggable={false} />
                  </motion.div>
                </motion.div>
              )}
              
              {dockSearchEnabled && (
                <motion.div
                  initial={{ opacity: 0, scale: 0 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ opacity: { duration: 0.15, delay: 0.18 }, scale: { type: "spring", stiffness: 400, damping: 25, delay: 0.18 } }}
                  className="dock-icon-wrapper"
                  onMouseEnter={() => setHoveredApp('search')}
                  onMouseLeave={() => { setHoveredApp(null); setPressedApp(null); }}
                >
                  {searchNote ? (
                    <div className="tooltip tooltip-note">{t(`dock.searchNote.${searchNote}`)}</div>
                  ) : (!dockPreviewEnabled || (dockPreviewEnabled && hoveredApp === 'search')) && (
                    <div className="tooltip">{t("dockmenu.search")}</div>
                  )}
                  <motion.div
                    className="dock-icon"
                    variants={ICON_VARIANTS}
                    animate={pressedApp === 'search' ? "tap" : (hoveredApp === 'search' ? "hover" : "idle")}
                    onPointerDown={() => setPressedApp('search')}
                    onPointerUp={() => setPressedApp(null)}
                    onPointerCancel={() => setPressedApp(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      invoke('open_app', { appName: 'search' }).catch((err) => console.error('Failed to open search:', err));
                    }}
                  >
                    <SearchIcon />
                  </motion.div>
                </motion.div>
              )}

              {dockCalendarEnabled && (
                <motion.div
                  initial={{ opacity: 0, scale: 0 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ opacity: { duration: 0.15, delay: 0.2 }, scale: { type: "spring", stiffness: 400, damping: 25, delay: 0.2 } }}
                  className="dock-icon-wrapper"
                  onMouseEnter={() => setHoveredApp('calendar')}
                  onMouseLeave={() => { setHoveredApp(null); setPressedApp(null); }}
                >
                  {(!dockPreviewEnabled || (dockPreviewEnabled && hoveredApp === 'calendar')) && (
                    <div className="tooltip">{t("dockmenu.calendar")}</div>
                  )}
                  <motion.div
                    className="dock-icon"
                    variants={ICON_VARIANTS}
                    animate={pressedApp === 'calendar' ? "tap" : (hoveredApp === 'calendar' ? "hover" : "idle")}
                    onPointerDown={() => setPressedApp('calendar')}
                    onPointerUp={() => setPressedApp(null)}
                    onPointerCancel={() => setPressedApp(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      invoke('open_calendar_window').catch((err) => console.error('Failed to open calendar:', err));
                    }}
                  >
                    <CalendarIcon />
                  </motion.div>
                </motion.div>
              )}

              {!legacyMode && dockTray && renderShortcut(
                'tray', t('dockmenu.hiddenIcons'), 0.21,
                (rect, e) => invoke('open_tray_from_button', {
                  dx: (rect.left + rect.width / 2 - e.clientX) * window.devicePixelRatio,
                  dy: (rect.top - e.clientY) * window.devicePixelRatio,
                }).catch((err) => console.error('Failed to open tray:', err)),
                <ChevronUpIcon />
              )}

              {!legacyMode && dockTaskView && renderShortcut(
                'taskview', t('dockmenu.taskView'), 0.22,
                () => invoke('open_app', { appName: 'taskview' }).catch((err) => console.error('Failed to open Task View:', err)),
                <TaskViewIcon />
              )}

              {!legacyMode && dockDrives.map((letter, i) => renderShortcut(
                `drive-${letter}`, t('dock.drive', { letter }), 0.24 + i * 0.02,
                () => invoke('open_dock_extra', { target: letter }).catch((err) => console.error('Failed to open drive:', err)),
                <DriveIcon letter={letter} />
              ))}

              {!legacyMode && dockRecycle && renderShortcut(
                'recycle', t('dockmenu.recycleBin'), 0.26 + dockDrives.length * 0.02,
                () => invoke('open_dock_extra', { target: 'recycle' }).catch((err) => console.error('Failed to open Recycle Bin:', err)),
                <RecycleIcon />
              )}

              {!dockMixedReorder ? (
              <>
              <Reorder.Group
                as="div"
                axis="x"
                values={pinnedItems.map(itemKey)}
                onReorder={handleReorder}
                className="dock-reorder-group"
              >
                {pinnedItems.map((app) => (
                  <Reorder.Item
                    as="div"
                    key={itemKey(app)}
                    value={itemKey(app)}
                    style={{ position: 'relative' }}
                    onDragStart={() => { setIsDragging(true); setHoveredApp(null); setPressedApp(null); }}
                    onDragEnd={handleDragEnd}
                    onContextMenu={(e) => handleContextMenu(e, app)}
                    onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
                    onAuxClick={(e) => handleMiddleClick(e, app)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isDragging) handleAppClick(app);
                    }}
                  >
                    <motion.div
                      className="dock-icon-wrapper"
                      data-app-key={itemKey(app)}
                      initial={ITEM_INITIAL}
                      animate={ITEM_ANIMATE}
                      exit={ITEM_EXIT}
                      transition={ITEM_ENTRY_TRANSITION}
                      onMouseEnter={() => setHoveredApp(itemKey(app))}
                      onMouseLeave={() => { if (!isPreviewHoveredRef.current) { setHoveredApp(null); setPressedApp(null); } }}
                    >
                <AnimatePresence>
                  {dockPreviewEnabled && previewData && previewData.id === itemKey(app) && hoveredApp !== null && (
                    <DockPreviewTooltip
                      app={app}
                      previews={previewData.previews}
                      onClosePreview={handleClosePreview}
                      renderMedia={renderPreviewMedia}
                      zoom={scale}
                      onMouseEnter={() => { isPreviewHoveredRef.current = true; }}
                      onMouseLeave={() => { isPreviewHoveredRef.current = false; setHoveredApp(null); setPressedApp(null); }}
                    />
                  )}
                </AnimatePresence>
                
                {/* Fallback to text tooltip if previews are disabled, app isn't running, or preview failed to load */}
                {(!dockPreviewEnabled || (dockPreviewEnabled && hoveredApp === itemKey(app) && !previewData)) && (
                  <div className="tooltip">{displayName(app)}</div>
                )}
                <motion.div 
                  className="dock-icon"
                  variants={ICON_VARIANTS}
                  animate={pressedApp === itemKey(app) ? "tap" : (isDragging && !app.is_pinned ? "idle" : (hoveredApp === itemKey(app) && !isDragging ? "hover" : "idle"))}
                  whileDrag="drag"
                  onPointerDown={() => setPressedApp(itemKey(app))}
                  onPointerUp={() => setPressedApp(null)}
                  onPointerCancel={() => setPressedApp(null)}
                >
                  {(() => {
                    const isHost = isBrowserHost(app.path);
                    const cacheKey = isHost ? `${app.path}:${app.name.toLowerCase()}` : (app.hwnd ? `${app.path}-${app.hwnd}` : app.path);
                    // Running host items skip the shared path fallback, or the browser's icon leaks onto its PWAs.
                    const allowPathFallback = !isHost || !app.is_running;
                    const icon = customIcons[cacheKey] || (allowPathFallback && customIcons[app.path]) || iconsRef.current[cacheKey] || (allowPathFallback && iconsRef.current[app.path]) || app.icon;
                    
                    const isNectarOrSettings = isNectarWindow(app);
                    
                    return (icon || isNectarOrSettings) ? (
                      <DockAppIcon src={isNectarOrSettings ? "/nectar.png" : (icon ?? undefined)} alt={app.name} nectar={isNectarOrSettings} />
                    ) : (
                      <div className="fallback-icon">{app.name[0]}</div>
                    );
                  })()}
                  {attentionBadge(app)}
                </motion.div>
                  {app.is_running && <WindowDots count={app.all_hwnds?.length ?? 1} mode={windowIndicator} />}
                    </motion.div>
                  </Reorder.Item>
                ))}
              </Reorder.Group>

              {pinnedItems.length > 0 && unpinnedItems.length > 0 && (
                <div className="dock-group-divider" />
              )}

              <Reorder.Group
                as="div"
                axis="x"
                values={unpinnedItems.map(itemKey)}
                onReorder={handleUnpinnedReorder}
                className="dock-reorder-group"
              >
                {unpinnedItems.map((app) => (
                  <Reorder.Item
                    as="div"
                    key={itemKey(app)}
                    value={itemKey(app)}
                    style={{ position: 'relative' }}
                    onDragStart={() => { setIsDragging(true); setHoveredApp(null); setPressedApp(null); }}
                    onDragEnd={handleUnpinnedDragEnd}
                    onContextMenu={(e) => handleContextMenu(e, app)}
                    onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
                    onAuxClick={(e) => handleMiddleClick(e, app)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isDragging) handleAppClick(app);
                    }}
                  >
                    <motion.div
                      className="dock-icon-wrapper"
                      data-app-key={itemKey(app)}
                      initial={{ opacity: 0, scale: 0 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0, transition: { duration: 0.12 } }}
                      transition={ITEM_ENTRY_TRANSITION}
                      onMouseEnter={() => setHoveredApp(itemKey(app))}
                      onMouseLeave={() => { if (!isPreviewHoveredRef.current) { setHoveredApp(null); setPressedApp(null); } }}
                    >
                      <AnimatePresence>
                        {dockPreviewEnabled && previewData && previewData.id === itemKey(app) && hoveredApp !== null && (
                          <DockPreviewTooltip
                            app={app}
                            previews={previewData.previews}
                            onClosePreview={handleClosePreview}
                            renderMedia={renderPreviewMedia}
                            zoom={scale}
                            onMouseEnter={() => { isPreviewHoveredRef.current = true; }}
                            onMouseLeave={() => { isPreviewHoveredRef.current = false; setHoveredApp(null); setPressedApp(null); }}
                          />
                        )}
                      </AnimatePresence>
                      {(!dockPreviewEnabled || (dockPreviewEnabled && hoveredApp === itemKey(app) && !previewData)) && (
                        <div className="tooltip">{displayName(app)}</div>
                      )}
                      <motion.div
                        className="dock-icon"
                        variants={ICON_VARIANTS}
                        animate={pressedApp === itemKey(app) ? "tap" : (isDragging && app.is_pinned ? "idle" : (hoveredApp === itemKey(app) && !isDragging ? "hover" : "idle"))}
                        whileDrag="drag"
                        onPointerDown={() => setPressedApp(itemKey(app))}
                        onPointerUp={() => setPressedApp(null)}
                        onPointerCancel={() => setPressedApp(null)}
                      >
                        {(() => {
                          const isHost = isBrowserHost(app.path);
                          const cacheKey = isHost ? `${app.path}:${app.name.toLowerCase()}` : (app.hwnd ? `${app.path}-${app.hwnd}` : app.path);
                        // Running host items skip the shared path fallback, or the browser's icon leaks onto its PWAs.
                    const allowPathFallback = !isHost || !app.is_running;
                    const icon = customIcons[cacheKey] || (allowPathFallback && customIcons[app.path]) || iconsRef.current[cacheKey] || (allowPathFallback && iconsRef.current[app.path]) || app.icon;
                          const isNectarOrSettings = isNectarWindow(app);
                          return (icon || isNectarOrSettings) ? (
                            <DockAppIcon src={isNectarOrSettings ? "/nectar.png" : (icon ?? undefined)} alt={app.name} nectar={isNectarOrSettings} />
                          ) : (
                            <div className="fallback-icon">{app.name[0]}</div>
                          );
                        })()}
                        {attentionBadge(app)}
                      </motion.div>
                      {app.is_running && <WindowDots count={app.all_hwnds?.length ?? 1} mode={windowIndicator} />}
                    </motion.div>
                  </Reorder.Item>
                ))}
              </Reorder.Group>
              </>
              ) : (
              <Reorder.Group
                as="div"
                axis="x"
                values={mixedItems.map(itemKey)}
                onReorder={handleMixedReorder}
                className="dock-reorder-group"
              >
                {mixedItems.map((app) => (
                  <Reorder.Item
                    as="div"
                    key={itemKey(app)}
                    value={itemKey(app)}
                    style={{ position: 'relative' }}
                    onDragStart={() => { setIsDragging(true); setHoveredApp(null); setPressedApp(null); }}
                    onDragEnd={() => handleMixedDragEnd(app)}
                    onContextMenu={(e) => handleContextMenu(e, app)}
                    onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
                    onAuxClick={(e) => handleMiddleClick(e, app)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isDragging) handleAppClick(app);
                    }}
                  >
                    <motion.div
                      className="dock-icon-wrapper"
                      data-app-key={itemKey(app)}
                      initial={ITEM_INITIAL}
                      animate={ITEM_ANIMATE}
                      exit={ITEM_EXIT}
                      transition={ITEM_ENTRY_TRANSITION}
                      onMouseEnter={() => setHoveredApp(itemKey(app))}
                      onMouseLeave={() => { if (!isPreviewHoveredRef.current) { setHoveredApp(null); setPressedApp(null); } }}
                    >
                      <AnimatePresence>
                        {dockPreviewEnabled && previewData && previewData.id === itemKey(app) && hoveredApp !== null && (
                          <DockPreviewTooltip
                            app={app}
                            previews={previewData.previews}
                            onClosePreview={handleClosePreview}
                            renderMedia={renderPreviewMedia}
                            zoom={scale}
                            onMouseEnter={() => { isPreviewHoveredRef.current = true; }}
                            onMouseLeave={() => { isPreviewHoveredRef.current = false; setHoveredApp(null); setPressedApp(null); }}
                          />
                        )}
                      </AnimatePresence>

                      {(!dockPreviewEnabled || (dockPreviewEnabled && hoveredApp === itemKey(app) && !previewData)) && (
                        <div className="tooltip">{displayName(app)}</div>
                      )}
                      <motion.div
                        className="dock-icon"
                        variants={ICON_VARIANTS}
                        animate={pressedApp === itemKey(app) ? "tap" : (hoveredApp === itemKey(app) && !isDragging ? "hover" : "idle")}
                        whileDrag="drag"
                        onPointerDown={() => setPressedApp(itemKey(app))}
                        onPointerUp={() => setPressedApp(null)}
                        onPointerCancel={() => setPressedApp(null)}
                      >
                        {(() => {
                          const isHost = isBrowserHost(app.path);
                          const cacheKey = isHost ? `${app.path}:${app.name.toLowerCase()}` : (app.hwnd ? `${app.path}-${app.hwnd}` : app.path);
                          // Running host items skip the shared path fallback, or the browser's icon leaks onto its PWAs.
                    const allowPathFallback = !isHost || !app.is_running;
                    const icon = customIcons[cacheKey] || (allowPathFallback && customIcons[app.path]) || iconsRef.current[cacheKey] || (allowPathFallback && iconsRef.current[app.path]) || app.icon;
                          const isNectarOrSettings = isNectarWindow(app);
                          return (icon || isNectarOrSettings) ? (
                            <DockAppIcon src={isNectarOrSettings ? "/nectar.png" : (icon ?? undefined)} alt={app.name} nectar={isNectarOrSettings} />
                          ) : (
                            <div className="fallback-icon">{app.name[0]}</div>
                          );
                        })()}
                        {attentionBadge(app)}
                      </motion.div>
                      {app.is_running && <WindowDots count={app.all_hwnds?.length ?? 1} mode={windowIndicator} />}
                    </motion.div>
                  </Reorder.Item>
                ))}
              </Reorder.Group>
              )}

              {dockShowDesktop && (
                <div
                  className="dock-show-desktop"
                  title={t('dockmenu.showDesktop')}
                  onClick={(e) => { e.stopPropagation(); invoke('show_desktop').catch(() => { }); }}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>

      {contextMenu && (
        <div
          style={{
            position: 'fixed',
            left: Math.min(
              Math.max(8, contextMenu.x - (contextMenuWidth || 160 * scale) / 2),
              Math.max(8, window.innerWidth - (contextMenuWidth || 160 * scale) - 8),
            ),
            top: Math.max(8, contextMenu.y - 10 - (contextMenuHeight || (contextMenu.app ? 200 : 100) * scale)),
            zIndex: 9999,
          }}
        >
        <div
          ref={menuRef}
          className="context-menu"
          style={{
            position: 'static',
            zoom: scale
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.app ? (
            <>
              {contextMenu.app.path === 'start' && (
                <>
                  <div className="menu-item" onClick={() => { closeMenu(); invoke('open_app', { appName: 'quicklinks' }); }}>
                    {t("dockmenu.quickActions")}
                  </div>
                </>
              )}
              {contextMenu.app.is_running && contextMenu.app.path !== 'start' && (
                <>
                  <div className="menu-item" onClick={() => { handleNewInstance(contextMenu.app!); closeMenu(); }}>
                    {t("dockmenu.newInstance")}
                  </div>
                  <div className="menu-divider" />
                </>
              )}
              {contextMenu.app.path !== 'start' && !(contextMenu.app.is_pinned && taskbarKeys.has(itemKey(contextMenu.app))) && <div className="menu-item" onClick={() => togglePin(contextMenu.app!)}>
                {contextMenu.app.is_pinned ? t("dockmenu.unpin") : t("dockmenu.pin")}
              </div>}
              {(contextMenu.app.is_pinned || contextMenu.app.is_running) && contextMenu.app.path !== 'start' && (
                <div className="menu-item" onClick={() => hideFromDock(contextMenu.app!)}>
                  {t("dockmenu.hide")}
                </div>
              )}
              {contextMenu.app.is_pinned && contextMenu.app.path !== 'start' && (
                <>
                  <div className="menu-divider" />
                  <div className="menu-item" onClick={() => {
                    const isHost = isBrowserHost(contextMenu.app!.path);
                    const ck = isHost ? `${contextMenu.app!.path}:${contextMenu.app!.name.toLowerCase()}` : contextMenu.app!.path;
                    iconPickerTargetRef.current = ck;
                    closeMenu();
                    setTimeout(() => {
                      document.getElementById('icon-file-input')?.click();
                    }, 50);
                  }}>
                    {t("dockmenu.changeIcon")}
                  </div>
                  {(() => {
                    const isHost = isBrowserHost(contextMenu.app!.path);
                    const ck = isHost ? `${contextMenu.app!.path}:${contextMenu.app!.name.toLowerCase()}` : contextMenu.app!.path;
                    return customIcons[ck] ? (
                      <div className="menu-item" onClick={() => {
                        handleRemoveCustomIcon(contextMenu.app!);
                        closeMenu();
                      }}>
                        {t("dockmenu.resetIcon")}
                      </div>
                    ) : null;
                  })()}
                </>
              )}
              {contextMenu.app.is_pinned && contextMenu.app.path !== 'start' && (
                <div className="menu-item" onClick={() => { setRenameApp(contextMenu.app!); closeMenu(); }}>
                  {t("dockmenu.rename")}
                </div>
              )}
              <div className="menu-divider" />
              <div className="menu-item" onClick={() => { setShowAddPopup(true); closeMenu(); }}>
                {t("dockmenu.addApp")}
              </div>
              {nectarOptionsMenu()}
              {contextMenu.app.is_running && (
                <>
                  <div className="menu-divider" />
                  <div className="menu-item quit" onClick={async () => {
                    if (contextMenu.app?.hwnd) {
                      await invoke('end_task', {
                        hwnd: contextMenu.app.hwnd,
                        allHwnds: contextMenu.app.all_hwnds?.map(([h]) => h) ?? null,
                      });
                      closeMenu();
                    }
                  }}>
                    {t("dockmenu.quitApp", { name: contextMenu.app.name })}
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <div className="menu-item" onClick={() => { setShowAddPopup(true); closeMenu(); }}>
                {t("dockmenu.addApp")}
              </div>
              {nectarOptionsMenu()}
            </>
          )}
        </div>
        </div>
      )}

      <input
        id="icon-file-input"
        type="file"
        accept=".png,.ico,.jpg,.jpeg,.svg,.bmp"
        style={{ display: 'none' }}
        onChange={handleIconFileSelect}
      />

      <AnimatePresence>
        {renameApp && (
          <RenamePopup
            containerRef={popupRef}
            app={renameApp}
            current={dockNames[itemKey(renameApp)] ?? ""}
            scale={scale}
            bottom={popupBottom}
            onSave={(name) => saveName(renameApp, name)}
            onClose={() => { setRenameApp(null); invoke('set_menu_open', { open: false, rect: null }).catch(() => {}); }}
          />
        )}
        {showAddPopup && (
          <AddAppPopup 
            containerRef={popupRef}
            onClose={closePopup} 
            onAdd={(app: AppInfo) => { togglePin(app); closePopup(); }}
            scale={scale}
            runningApps={activeApps}
            pinned={pinnedApps}
            bottom={popupBottom}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            className="dock-toast"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.2 }}
            style={{ zoom: scale }}
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

function RenamePopup({ app, current, containerRef, scale, bottom, onSave, onClose }: {
  app: AppInfo;
  current: string;
  containerRef: React.RefObject<HTMLDivElement | null>;
  scale: number;
  bottom: number;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [value, setValue] = useState(current || app.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    invoke('set_window_keyboard_focus', { enabled: true })
      .catch(() => {})
      .finally(() => { inputRef.current?.focus(); inputRef.current?.select(); });
    return () => {
      invoke('set_window_keyboard_focus', { enabled: false }).catch(() => {});
    };
  }, []);

  return (
    <div className="add-popup-anchor" style={{ zoom: scale, bottom }}>
      <motion.div
        ref={containerRef}
        className="add-app-popup rename-popup"
        style={{ transformOrigin: "bottom center" }}
        initial={{ opacity: 0, scaleY: 0 }}
        animate={{ opacity: 1, scaleY: 1 }}
        exit={{ opacity: 0, scaleY: 0, transition: { duration: 0.16, ease: "easeIn" } }}
        transition={{ opacity: { duration: 0.15 }, scaleY: { type: "spring", stiffness: 300, damping: 28, mass: 0.9 } }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="popup-search-row">
          <input
            ref={inputRef}
            type="text"
            className="popup-search-input"
            value={value}
            maxLength={40}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSave(value);
              if (e.key === "Escape") onClose();
            }}
          />
        </div>
        <div className="rename-actions">
          {current && <button type="button" className="rename-btn" onClick={() => onSave("")}>{t("dockmenu.renameReset")}</button>}
          <button type="button" className="rename-btn primary" onClick={() => onSave(value)}>{t("dockmenu.renameSave")}</button>
        </div>
      </motion.div>
    </div>
  );
}

function AddAppPopup({
  onClose,
  onAdd,
  containerRef,
  scale,
  runningApps,
  pinned,
  bottom
}: {
  onClose: () => void;
  onAdd: (app: AppInfo) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  scale: number;
  runningApps: AppInfo[];
  pinned: AppInfo[];
  bottom: number;
}) {
  const t = useT();
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [listIcons, setListIcons] = useState<Record<string, string>>({});
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(false);
  const browsingRef = useRef(false);

  const browseForProgram = async () => {
    browsingRef.current = true;
    try {
      const res = await invoke<[string, string] | null>("pick_program");
      if (res) onAdd({ name: res[0], path: res[1], icon: null, is_running: false });
    } catch (err) {
      console.error(err);
    } finally {
      browsingRef.current = false;
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    invoke('set_window_keyboard_focus', { enabled: true })
      .catch(() => {})
      .finally(() => inputRef.current?.focus());
    return () => {
      invoke('set_window_keyboard_focus', { enabled: false }).catch(() => {});
    };
  }, []);

  // Reset selection when search changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [debouncedSearch]);

  // Running apps that aren't pinned: already in memory, so the default view is instant.
  // Matching is fuzzy, a pinned .lnk and its running .exe are the same app.
  const runningSuggestions = useMemo(
    () => runningApps.filter((a) => a.path !== "start" && !pinned.some((p) => isSameApp(p, a))),
    [runningApps, pinned]
  );

  const sections = useMemo(() => {
    const s = debouncedSearch.trim().toLowerCase();
    // No query: running apps, then everything installed, minus what's pinned.
    // The backend already drops helper entries.
    if (!s) {
      const runningIds = new Set(runningSuggestions.map((a) => itemKey(a)));
      const rest = apps
        .filter(
          (a) =>
            a.path !== "start" &&
            !pinned.some((p) => isSameApp(p, a)) &&
            !runningIds.has(itemKey(a))
        )
        .slice(0, 60);
      const out: { title: string | null; items: AppInfo[] }[] = [];
      if (runningSuggestions.length > 0)
        out.push({ title: t("dockmenu.running"), items: runningSuggestions });
      if (rest.length > 0) out.push({ title: t("dockmenu.allApps"), items: rest });
      return out;
    }
    const starts: AppInfo[] = [];
    const contains: AppInfo[] = [];
    for (const a of apps) {
      // Search covers pinned apps too.
      if (a.path === "start") continue;
      const n = a.name.toLowerCase();
      if (n.startsWith(s)) starts.push(a);
      else if (n.includes(s)) contains.push(a);
    }
    const byName = (x: AppInfo, y: AppInfo) => x.name.localeCompare(y.name);
    starts.sort(byName);
    contains.sort(byName);
    return [{ title: null, items: [...starts, ...contains].slice(0, 50) }];
  }, [apps, debouncedSearch, pinned, runningSuggestions]);

  // Flat selectable list; section headers are not selectable.
  const flat = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const flatIndex = useMemo(() => new Map(flat.map((a, i) => [a, i])), [flat]);

  // Keep selection in range as results narrow.
  useEffect(() => {
    setSelectedIndex((i) => Math.min(i, Math.max(0, flat.length - 1)));
  }, [flat.length]);

  // Scroll on keyboard nav only, doing it on mount yanks the list.
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    if (!listRef.current) return;
    const row = listRef.current.querySelector(
      `[data-idx="${selectedIndex}"]`
    ) as HTMLElement | null;
    if (row) row.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await invoke<AppInfo[]>("get_installed_apps");
        setApps(res.sort((a, b) => a.name.localeCompare(b.name)));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, flat.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const target = flat[selectedIndex];
        if (!target) return;
        // Already on the dock: just dismiss, never pin twice.
        if (pinned.some((p) => isSameApp(p, target))) onClose();
        else onAdd(target);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      const popup = containerRef.current;
      if (popup && !popup.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleBlur = () => {
      if (!browsingRef.current) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("mousedown", handleMouseDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("mousedown", handleMouseDown, true);
    };
  }, [onClose, containerRef, flat, selectedIndex, onAdd, pinned]);

  // Fetch icons in parallel and apply them as one batch, one at a time looked like the list
  // shifting. Boxes are fixed size and images fade in.
  useEffect(() => {
    let active = true;
    // A batch at a time until every row has one. Failures are kept as "" so they aren't retried.
    const targets = flat.filter((a) => listIcons[a.path] === undefined).slice(0, 25);
    if (targets.length === 0) return;
    Promise.all(
      targets.map(async (app) => {
        try {
          const icon = await invoke<string | null>("get_app_icon", { path: app.path });
          return [app.path, icon] as const;
        } catch (err) {
          console.error(err);
          return [app.path, null] as const;
        }
      })
    ).then((pairs) => {
      if (!active) return;
      const batch: Record<string, string> = {};
      for (const [path, icon] of pairs) batch[path] = icon ?? "";
      setListIcons((prev) => ({ ...prev, ...batch }));
    });
    return () => {
      active = false;
    };
  }, [flat, listIcons]);

  return (
    <div className="add-popup-anchor" style={{ zoom: scale, bottom }}>
      <motion.div
        ref={containerRef}
        className="add-app-popup"
        style={{ transformOrigin: "bottom center" }}
        initial={{ opacity: 0, scaleY: 0 }}
        animate={{ opacity: 1, scaleY: 1 }}
        exit={{ opacity: 0, scaleY: 0, transition: { duration: 0.16, ease: "easeIn" } }}
        transition={{
          opacity: { duration: 0.15 },
          scaleY: { type: "spring", stiffness: 300, damping: 28, mass: 0.9 }
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="popup-search-row">
          <svg
            className="popup-search-icon"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            className="popup-search-input"
            placeholder={t("dockmenu.searchApps")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="popup-apps-scroll" ref={listRef}>
          {loading ? (
            <div aria-hidden>
              {Array.from({ length: 8 }, (_, i) => (
                <div className="popup-app-row popup-skeleton-row" key={i}>
                  <div className="popup-app-icon popup-skeleton-box" />
                  <div className="popup-skeleton-line" />
                </div>
              ))}
            </div>
          ) : flat.length > 0 ? (
            sections.map((sec) => (
              <div key={sec.title ?? "all"}>
                {sec.title && <div className="popup-section-label">{sec.title}</div>}
                {sec.items.map((app) => {
                  const gi = flatIndex.get(app) ?? 0;
                  const icon = listIcons[app.path];
                  const alreadyPinned = pinned.some((p) => isSameApp(p, app));
                  return (
                    <div
                      key={`${app.path}::${app.name}`}
                      data-idx={gi}
                      className={`popup-app-row${gi === selectedIndex ? " selected" : ""}${alreadyPinned ? " is-pinned" : ""}`}
                      onClick={() => (alreadyPinned ? onClose() : onAdd(app))}
                      onMouseEnter={() => setSelectedIndex(gi)}
                    >
                      <div className="popup-app-icon">
                        {icon ? (
                          <img
                            key={icon}
                            src={icon}
                            alt=""
                            draggable={false}
                            style={{ opacity: 0 }}
                            onLoad={(e) => {
                              e.currentTarget.style.opacity = "1";
                            }}
                          />
                        ) : (
                          <span className="popup-app-initial">{app.name[0]}</span>
                        )}
                      </div>
                      <span className="popup-app-name">{app.name}</span>
                      <span className="popup-app-pin">{alreadyPinned ? "✓" : "+"}</span>
                    </div>
                  );
                })}
              </div>
            ))
          ) : (
            <div className="popup-empty">
              {debouncedSearch.trim()
                ? t("dockmenu.noResults")
                : t("dockmenu.emptyHint")}
            </div>
          )}
        </div>
        <div className="popup-browse-row" onClick={browseForProgram}>
          {t("dockmenu.browseProgram")}
        </div>
      </motion.div>
    </div>
  );
}

export default Dock;
