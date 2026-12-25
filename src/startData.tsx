import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { File, FolderSearch, Lock, LogOut, Moon, Power, RotateCcw, Settings2, User } from "lucide-react";
import type { AppInfo } from "./apps";
import { useT } from "./i18n";
import { useSolidIcon } from "./solidIcon";

export const PINS_KEY = "nectar-start-pins";

export type StartStyle = "nectar" | "fullscreen" | "search" | "windows";

export function startStyleOf(value: unknown): StartStyle {
  return value === "fullscreen" || value === "search" || value === "windows" ? value : "nectar";
}

export const SETTINGS_PAGES: [string, string][] = [
  ["display", "display"], ["nightlight", "nightlight"], ["sound", "sound"], ["notifications", "notifications"],
  ["power", "powersleep"], ["storage", "storagesense"], ["bluetooth", "bluetooth"], ["printers", "printers"],
  ["mouse", "mousetouchpad"], ["keyboard", "typing"], ["wifi", "network-wifi"], ["vpn", "network-vpn"],
  ["personalize", "personalization"], ["apps", "appsfeatures"], ["defaultApps", "defaultapps"], ["startupApps", "startupapps"],
  ["account", "yourinfo"], ["date", "dateandtime"], ["language", "regionlanguage"], ["update", "windowsupdate"],
];

export interface RecentFile {
  name: string;
  path: string;
  opened_ms: number;
}

export interface StartUser {
  name: string;
  picture: string | null;
}

export type Entry =
  | { kind: "app"; key: string; name: string; app: AppInfo }
  | { kind: "file"; key: string; name: string; file: RecentFile }
  | { kind: "setting"; key: string; name: string; uri: string }
  | { kind: "explorer"; key: string; name: string; query: string };

// Kept between openings so the menu is filled in the moment it appears.
export const cache: { apps: AppInfo[]; recent: RecentFile[]; user: StartUser | null; icons: Record<string, string> } = {
  apps: [], recent: [], user: null, icons: {},
};

export async function loadApps() {
  const list = await invoke<AppInfo[]>("get_installed_apps");
  // Icons are fetched for the rows on screen, the list itself stays small.
  cache.apps = list.filter((a) => a.path !== "start").map((a) => ({ ...a, icon: null })).sort((a, b) => a.name.localeCompare(b.name));
  return cache.apps;
}

export async function loadRecent() {
  cache.recent = await invoke<RecentFile[]>("start_menu_recent", { limit: 24 });
  return cache.recent;
}

export async function loadUser() {
  cache.user ??= await invoke<StartUser>("start_menu_user");
  return cache.user;
}

/** Run once after the dock is up, so the first opening doesn't wait for the lists. */
export function warmStartMenu() {
  Promise.all([loadApps(), loadRecent(), loadUser()]).catch(() => {});
}

export function matchRank(name: string, query: string): number {
  const n = name.toLowerCase();
  if (n.startsWith(query)) return 0;
  if (n.split(/[\s\-_.]+/).some((word) => word.startsWith(query))) return 1;
  return n.includes(query) ? 2 : -1;
}

export function ranked<T>(items: T[], name: (item: T) => string, query: string, limit: number): T[] {
  return items
    .map((item) => ({ item, rank: matchRank(name(item), query) }))
    .filter((r) => r.rank >= 0)
    .sort((a, b) => a.rank - b.rank || name(a.item).localeCompare(name(b.item)))
    .slice(0, limit)
    .map((r) => r.item);
}

export function timeAgo(ms: number): string {
  const minutes = Math.round((ms - Date.now()) / 60000);
  const format = new Intl.RelativeTimeFormat(document.documentElement.lang || undefined, { numeric: "auto" });
  if (minutes > -60) return format.format(Math.min(minutes, 0), "minute");
  if (minutes > -60 * 24) return format.format(Math.round(minutes / 60), "hour");
  return format.format(Math.round(minutes / (60 * 24)), "day");
}

export function loadPins(): AppInfo[] | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(PINS_KEY) ?? "null");
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.path === "string" && typeof p.name === "string") : null;
  } catch {
    return null;
  }
}

function IconImage({ src }: { src: string }) {
  const [solid, onLoad] = useSolidIcon(src);
  return <img src={src} alt="" draggable={false} onLoad={onLoad} style={solid ? { borderRadius: "23%" } : undefined} />;
}

export function EntryIcon({ entry, icon }: { entry: Entry; icon?: string }) {
  if (icon) return <IconImage src={icon} />;
  if (entry.kind === "setting") return <Settings2 size={18} strokeWidth={1.6} />;
  if (entry.kind === "explorer") return <FolderSearch size={18} strokeWidth={1.6} />;
  if (entry.kind === "file") return <File size={18} strokeWidth={1.6} />;
  return <span className="start-initial">{entry.name[0]}</span>;
}

export const appEntry = (app: AppInfo): Entry => ({ kind: "app", key: `${app.path}::${app.args ?? ""}::${app.name}`, name: app.name, app });
export const fileEntry = (file: RecentFile): Entry => ({ kind: "file", key: file.path, name: file.name, file });

export function searchEntries(t: (key: string, vars?: Record<string, string | number>) => string, text: string, apps: AppInfo[], recent: RecentFile[], limits = { apps: 8, settings: 4, files: 5 }) {
  const q = text.toLowerCase();
  const pages = SETTINGS_PAGES.map(([id, uri]) => ({ name: t(`start.settings.${id}`), uri }));
  return {
    apps: ranked(apps, (a) => a.name, q, limits.apps).map(appEntry),
    settings: ranked(pages, (p) => p.name, q, limits.settings).map((p): Entry => ({ kind: "setting", key: p.uri, name: p.name, uri: `ms-settings:${p.uri}` })),
    files: [
      ...ranked(recent, (f) => f.name, q, limits.files).map(fileEntry),
      { kind: "explorer", key: "explorer", name: t("start.searchFiles", { query: text }), query: text } as Entry,
    ],
  };
}

export function openEntry(entry: Entry) {
  if (entry.kind === "app") invoke("open_app", { appName: entry.app.path, args: entry.app.args ?? null }).catch(console.error);
  else if (entry.kind === "file") invoke("open_app", { appName: entry.file.path }).catch(console.error);
  else if (entry.kind === "setting") invoke("open_app", { appName: entry.uri }).catch(console.error);
  else invoke("start_menu_search_files", { query: entry.query }).catch(console.error);
}

/** Icons by entry key, fetched for the entries passed in and kept between openings. */
export function useEntryIcons(entries: Entry[]) {
  const [icons, setIcons] = useState(cache.icons);
  const iconPath = (entry: Entry) => (entry.kind === "app" ? entry.app.path : entry.kind === "file" ? entry.file.path : null);
  const targets = entries
    .map((e) => ({ key: e.key, path: iconPath(e), name: e.kind === "app" ? e.name : null, args: e.kind === "app" ? e.app.args : undefined }))
    .filter((e) => e.path && icons[e.key] === undefined)
    .slice(0, 24);
  const signature = targets.map((e) => e.key).join("|");
  useEffect(() => {
    if (targets.length === 0) return;
    let active = true;
    Promise.all(targets.map(async (e) => {
      const icon = await invoke<string | null>("get_app_icon", { path: e.path, name: e.args ? e.name : null }).catch(() => null);
      return [e.key, icon ?? ""] as const;
    })).then((pairs) => {
      cache.icons = { ...cache.icons, ...Object.fromEntries(pairs) };
      if (active) setIcons(cache.icons);
    });
    return () => { active = false; };
  }, [signature]);
  return icons;
}

export function StartUserButton({ user, onOpen }: { user: StartUser | null; onOpen: (entry: Entry) => void }) {
  return (
    <button type="button" className="start-user" onClick={() => onOpen({ kind: "setting", key: "yourinfo", name: "", uri: "ms-settings:yourinfo" })}>
      <span className="start-avatar">{user?.picture ? <img src={user.picture} alt="" draggable={false} /> : <User size={16} />}</span>
      {user?.name}
    </button>
  );
}

export function StartPower({ open, onToggle, onAction }: { open: boolean; onToggle: () => void; onAction: (action: string) => void }) {
  const t = useT();
  return (
    <div className="start-power">
      {open && (
        <div className="start-menu-popover start-power-list" role="menu">
          {([
            ["lock", Lock], ["sleep", Moon], ["signout", LogOut], ["restart", RotateCcw], ["shutdown", Power],
          ] as const).map(([id, Icon]) => (
            <button type="button" role="menuitem" key={id} onClick={() => onAction(id)}><Icon size={15} strokeWidth={1.8} />{t(`start.power.${id}`)}</button>
          ))}
        </div>
      )}
      <button type="button" className="start-power-button" onMouseDown={(e) => e.preventDefault()} aria-label={t("start.power")} aria-expanded={open} onClick={onToggle}>
        <Power size={17} strokeWidth={1.9} />
      </button>
    </div>
  );
}
