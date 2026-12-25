import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { SurfaceShape } from "./components/SurfaceShape";
import { isSameApp, type AppInfo } from "./apps";
import { EntryIcon, PINS_KEY, StartPower, StartUserButton, appEntry, cache, fileEntry, loadApps, loadPins, loadRecent, loadUser, openEntry, searchEntries, timeAgo, useEntryIcons, type Entry } from "./startData";
import { useT } from "./i18n";
import "./StartMenu.css";

const WIDTH = 640;
const HEIGHT = 580;
const PIN_COLUMNS = 7;
const PIN_COUNT = 14;

// Fills the grid when the dock has fewer pins than it holds.
const COMMON_APPS = [
  "microsoft.windows.explorer", "msedge", "microsoft.windowsstore", "immersivecontrolpanel", "microsoft.windows.photos",
  "windowscalculator", "windowsnotepad", "screensketch", "microsoft.paint", "windowsterminal", "windowscamera", "windowsalarms",
];

type View = "home" | "all" | "recent";

export function startMenuSize(scale: number, gap: number, dockWidth: number) {
  return {
    width: Math.min(Math.max(WIDTH, dockWidth), window.innerWidth / scale - 40),
    height: Math.min(HEIGHT, (window.innerHeight - gap) / scale - 6),
  };
}

function defaultPins(dockPins: AppInfo[], apps: AppInfo[]): AppInfo[] {
  const pins = dockPins.filter((p) => p.path !== "start").slice(0, PIN_COUNT);
  for (const id of COMMON_APPS) {
    if (pins.length >= PIN_COUNT) break;
    const app = apps.find((a) => `${a.path} ${a.executable ?? ""}`.toLowerCase().includes(id));
    if (app && !pins.some((p) => isSameApp(p, app) || p.name.toLowerCase() === app.name.toLowerCase())) pins.push(app);
  }
  return pins;
}

export function StartMenu({ scale, gap, dockHeight, dockWidth, dockPins, onClose, onPinToDock }: {
  scale: number;
  gap: number;
  dockHeight: number;
  dockWidth: number;
  dockPins: AppInfo[];
  /** `opened` is true when something was launched, so focus stays with it. */
  onClose: (opened: boolean) => void;
  onPinToDock: (app: AppInfo) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("home");
  const [apps, setApps] = useState(cache.apps);
  const [recent, setRecent] = useState(cache.recent);
  const [user, setUser] = useState(cache.user);
  const [savedPins, setSavedPins] = useState(loadPins);
  const [selected, setSelected] = useState(-1);
  const [powerOpen, setPowerOpen] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; app: AppInfo } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const openedRef = useRef(false);
  const { width, height } = startMenuSize(scale, gap, dockWidth);

  const close = useCallback((opened: boolean) => {
    openedRef.current = opened;
    onClose(opened);
  }, [onClose]);

  useEffect(() => {
    invoke("start_menu_focus").catch(() => {}).finally(() => inputRef.current?.focus());
    loadApps().then(setApps).catch(() => {});
    loadRecent().then(setRecent).catch(() => {});
    loadUser().then(setUser).catch(() => {});
    return () => { invoke("start_menu_blur", { restore: !openedRef.current }).catch(() => {}); };
  }, []);

  const pins = useMemo(() => (savedPins ?? defaultPins(dockPins, apps)).slice(0, PIN_COUNT), [savedPins, dockPins, apps]);
  const isPinned = (app: AppInfo) => pins.some((p) => isSameApp(p, app));

  const savePins = (next: AppInfo[]) => {
    const value = JSON.stringify(next.map(({ name, path, executable, args }) => ({ name, path, executable, args })));
    setSavedPins(next);
    localStorage.setItem(PINS_KEY, value);
    invoke("save_setting", { key: PINS_KEY, value }).catch(console.error);
  };

  const text = query.trim();
  const sections = useMemo<{ id: string; title: string; columns: number; items: Entry[]; more?: View }[]>(() => {
    if (text) {
      const found = searchEntries(t, text, apps, recent);
      return [
        { id: "apps", title: t("start.apps"), columns: 1, items: found.apps },
        { id: "settings", title: t("start.settings"), columns: 1, items: found.settings },
        { id: "files", title: t("start.files"), columns: 1, items: found.files },
      ];
    }
    if (view === "all") return [{ id: "all", title: t("dockmenu.allApps"), columns: 1, items: apps.map(appEntry) }];
    if (view === "recent") return [{ id: "all", title: t("start.recent"), columns: 1, items: recent.map(fileEntry) }];
    return [
      { id: "pinned", title: t("start.pinned"), columns: PIN_COLUMNS, items: pins.map(appEntry), more: "all" },
      { id: "recent", title: t("start.recent"), columns: 2, items: recent.slice(0, 4).map(fileEntry), more: recent.length > 4 ? "recent" : undefined },
    ];
  }, [text, view, apps, recent, pins, t]);

  const shown = sections.filter((s) => s.items.length > 0 || s.more);
  const flat = shown.flatMap((s) => s.items);

  useEffect(() => { setSelected(text ? 0 : -1); setMenu(null); }, [text, view]);
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [text, view]);

  const open = (entry: Entry) => {
    openEntry(entry);
    close(true);
  };

  const power = (action: string) => {
    invoke("start_menu_power", { action }).catch(console.error);
    close(false);
  };

  const back = () => {
    setQuery("");
    setView("home");
    inputRef.current?.focus();
  };

  // Up and Down step by row and carry on into the next section.
  const move = (dx: number, dy: number) => {
    setSelected((current) => {
      if (current < 0) return flat.length > 0 ? 0 : -1;
      if (dx) return Math.max(0, Math.min(current + dx, flat.length - 1));
      let start = 0;
      for (const [i, section] of shown.entries()) {
        const count = section.items.length;
        if (current >= start + count) { start += count; continue; }
        const next = current + dy * section.columns;
        if (next >= start && next < start + count) return next;
        const neighbour = shown[i + dy];
        if (!neighbour || neighbour.items.length === 0) return current;
        return dy > 0 ? start + count : start - 1;
      }
      return current;
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (menu || powerOpen) { setMenu(null); setPowerOpen(false); inputRef.current?.focus(); }
        else if (query || view !== "home") back();
        else close(false);
        return;
      }
      const onButton = document.activeElement instanceof HTMLButtonElement;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        move(0, e.key === "ArrowDown" ? 1 : -1);
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !query && view === "home") {
        e.preventDefault();
        move(e.key === "ArrowRight" ? 1 : -1, 0);
      } else if (e.key === "Enter" && !onButton && flat[selected]) {
        e.preventDefault();
        open(flat[selected]);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (panelRef.current?.contains(target)) {
        if (!target.closest(".start-menu-popover, .start-power")) { setMenu(null); setPowerOpen(false); }
        return;
      }
      // The Start button closes the menu itself, closing here too would open it again.
      if (!target.closest("[data-start-button]")) close(false);
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown, true);
    };
  });

  useLayoutEffect(() => {
    if (selected >= 0) bodyRef.current?.querySelector(`[data-index="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const icons = useEntryIcons(flat);

  const openMenu = (e: React.MouseEvent, entry: Entry) => {
    e.preventDefault();
    e.stopPropagation();
    const panel = panelRef.current?.getBoundingClientRect();
    if (entry.kind !== "app" || !panel) return;
    setPowerOpen(false);
    setMenu({
      x: Math.min((e.clientX - panel.left) / scale, width - 190),
      y: Math.min((e.clientY - panel.top) / scale, height - 100),
      app: entry.app,
    });
  };

  let index = -1;
  return (
    <div className="start-anchor" style={{ zoom: scale, bottom: gap / scale }}>
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-label={t("dockmenu.start")}
        className={`dock dock-expanded start-panel${gap > 0 ? " dock-floating" : ""}`}
        style={{ width }}
        initial={{ height: dockHeight }}
        animate={{ height }}
        exit={{ height: dockHeight, transition: { duration: 0.16, ease: "easeIn" } }}
        transition={{ type: "spring", stiffness: 420, damping: 40, mass: 0.8 }}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
        // Typing always goes to the search box, whatever was clicked.
        onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }}
      >
        <SurfaceShape edge="bottom" flare={gap > 0 ? 0 : 13} radius={24} edgeRadius={gap > 0 ? 18 : 0} />
        <span className="winter-cap" aria-hidden="true"><i /></span>
        <motion.div
          className="start-content"
          style={{ height: height - dockHeight }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.08 } }}
          transition={{ duration: 0.14, delay: 0.05 }}
        >
          <label className="start-search">
            <Search size={17} strokeWidth={2} />
            <input
              ref={inputRef}
              type="text"
              spellCheck={false}
              value={query}
              placeholder={t("start.search")}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          <div className="start-body" ref={bodyRef}>
            {shown.map((section) => (
              <section key={section.id}>
                <header className="start-heading">
                  {!text && view !== "home" ? (
                    <button type="button" className="start-back" onClick={back}><ChevronLeft size={16} />{section.title}</button>
                  ) : <span>{section.title}</span>}
                  {section.more && (
                    <button type="button" className="start-more" onClick={() => { setView(section.more!); inputRef.current?.focus(); }}>
                      {section.more === "all" ? t("dockmenu.allApps") : t("start.seeAll")}<ChevronRight size={14} />
                    </button>
                  )}
                </header>
                <div className={section.columns === PIN_COLUMNS ? "start-pins" : section.columns === 2 ? "start-recent" : "start-list"}>
                  {section.items.map((entry) => {
                    index += 1;
                    const at = index;
                    return (
                      <button
                        type="button"
                        tabIndex={-1}
                        key={entry.key}
                        data-index={at}
                        className={`start-entry${at === selected ? " selected" : ""}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => open(entry)}
                        onContextMenu={(e) => openMenu(e, entry)}
                      >
                        <span className="start-tile"><EntryIcon entry={entry} icon={icons[entry.key]} /></span>
                        <span className="start-text">
                          <span className="start-name">{entry.name}</span>
                          {entry.kind === "file" && <span className="start-time">{timeAgo(entry.file.opened_ms)}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          <footer className="start-footer">
            <StartUserButton user={user} onOpen={open} />
            <StartPower open={powerOpen} onToggle={() => { setMenu(null); setPowerOpen((o) => !o); }} onAction={power} />
          </footer>
        </motion.div>

        {menu && (
          <div className="start-menu-popover" role="menu" style={{ left: menu.x, top: menu.y }}>
            {isPinned(menu.app) ? (
              <button type="button" role="menuitem" onClick={() => { savePins(pins.filter((p) => !isSameApp(p, menu.app))); setMenu(null); inputRef.current?.focus(); }}>{t("start.unpin")}</button>
            ) : (
              <button type="button" role="menuitem" onClick={() => { savePins([menu.app, ...pins].slice(0, PIN_COUNT)); setMenu(null); inputRef.current?.focus(); }}>{t("start.pin")}</button>
            )}
            {!dockPins.some((p) => isSameApp(p, menu.app)) && (
              <button type="button" role="menuitem" onClick={() => { onPinToDock(menu.app); setMenu(null); inputRef.current?.focus(); }}>{t("dockmenu.pin")}</button>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}
