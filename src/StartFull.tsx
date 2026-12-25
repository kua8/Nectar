import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useIsPresent } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Search } from "lucide-react";
import { isSameApp, type AppInfo } from "./apps";
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from "./icons";
import { EntryIcon, StartPower, StartUserButton, appEntry, openEntry, searchEntries, timeAgo, useEntryIcons, type Entry } from "./startData";
import type { StartLists } from "./StartScreen";
import { useT } from "./i18n";

const ROW = 74;
const WHEEL_STEP = 60;

interface MediaSession {
  app_id: string;
  title: string;
  artist: string;
  is_playing: boolean;
}

const latestWindow = (app: AppInfo | undefined) => app?.all_hwnds?.[0]?.[0] ?? app?.hwnd;

function sessionOf(app: AppInfo, sessions: MediaSession[]) {
  const exe = (app.executable || app.path.split(/[\\/]/).pop() || "").toLowerCase().replace(/\.(exe|lnk)$/, "");
  return exe ? sessions.find((s) => s.app_id.toLowerCase().includes(exe)) : undefined;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Shows the window's live picture inside `stage`. Returns where it is in unscaled pixels, null without one and undefined while it is on its way. */
function useLivePicture(hwnd: number | undefined, stage: React.RefObject<HTMLDivElement | null>, scale: number) {
  const [shown, setShown] = useState<{ hwnd: number; box: Box | null } | null>(null);
  const opened = useRef(Date.now());
  useEffect(() => {
    if (!hwnd) {
      invoke("start_preview_hide").catch(() => {});
      return;
    }
    let active = true;
    let timer: number;
    const show = async () => {
      const area = stage.current?.getBoundingClientRect();
      if (!area) return;
      const ratio = window.devicePixelRatio || 1;
      const box = await invoke<Box | null>("start_preview_show", {
        hwnd,
        left: Math.round(area.left * ratio), top: Math.round(area.top * ratio),
        width: Math.round(area.width * ratio), height: Math.round(area.height * ratio),
      }).catch(() => null);
      if (!active) return;
      const css = (value: number) => value / ratio / scale;
      setShown({ hwnd, box: box && { left: css(box.left - area.left * ratio), top: css(box.top - area.top * ratio), width: css(box.width), height: css(box.height) } });
      // Follows the window when its size changes.
      timer = window.setTimeout(show, 1000);
    };
    // Waits for the menu to fade in, after that only long enough to skip past apps.
    timer = window.setTimeout(show, Math.max(60, 200 - (Date.now() - opened.current)));
    return () => { active = false; window.clearTimeout(timer); };
  }, [hwnd, scale]);
  useEffect(() => () => { invoke("start_preview_hide").catch(() => {}); }, []);
  if (!hwnd) return null;
  return shown?.hwnd === hwnd ? shown.box : undefined;
}

function useBackdropImage() {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    invoke<{ image: string } | null>("get_wallpaper_backdrop", { blur: 24 }).then((d) => setImage(d?.image ?? null)).catch(() => {});
  }, []);
  return image;
}

export function StartFull({ scale, lists, onClose }: { scale: number; lists: StartLists; onClose: (opened: boolean) => void }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const [running, setRunning] = useState<AppInfo[]>([]);
  const [sessions, setSessions] = useState<MediaSession[]>([]);
  const [powerOpen, setPowerOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const wheel = useRef(0);
  const backdrop = useBackdropImage();
  const text = query.trim();

  const loadSessions = () => invoke<MediaSession[]>("get_app_media_sessions").then(setSessions).catch(() => {});
  useEffect(() => {
    inputRef.current?.focus();
    invoke<AppInfo[]>("get_active_windows").then(setRunning).catch(() => {});
    loadSessions();
    const timer = setInterval(loadSessions, 2000);
    return () => clearInterval(timer);
  }, []);

  const entries = useMemo<Entry[]>(() => {
    if (!text) return lists.apps.map(appEntry);
    const found = searchEntries(t, text, lists.apps, lists.recent, { apps: 30, settings: 5, files: 5 });
    return [...found.apps, ...found.settings, ...found.files];
  }, [text, lists.apps, lists.recent, t]);

  // Starts on an app that is open, there is something to see for it.
  const firstOpen = useMemo(() => {
    for (const window of running) {
      const at = lists.apps.findIndex((app) => isSameApp(app, window));
      if (at >= 0) return at;
    }
    return 0;
  }, [running, lists.apps]);
  const selected = Math.min(picked ?? (text ? 0 : firstOpen), entries.length - 1);
  const current = entries[selected] as Entry | undefined;
  const currentWindow = current?.kind === "app" ? running.find((w) => isSameApp(current.app, w)) : undefined;
  const hwnd = latestWindow(currentWindow);
  const present = useIsPresent();
  // The picture is a window above this page, so it makes room for the power list.
  const picture = useLivePicture(present && !powerOpen ? hwnd : undefined, stageRef, scale);
  const media = current?.kind === "app" ? sessionOf(currentWindow ?? current.app, sessions) : undefined;

  const reach = Math.ceil(window.innerHeight / scale / ROW / 2) + 1;
  const from = Math.max(0, selected - reach);
  const visible = entries.slice(from, selected + reach + 1);
  const icons = useEntryIcons(visible);

  const step = (by: number) => setPicked(Math.max(0, Math.min(selected + by, entries.length - 1)));

  const open = (entry: Entry) => {
    const window = entry.kind === "app" ? latestWindow(running.find((w) => isSameApp(entry.app, w))) : undefined;
    if (window) invoke("focus_window", { hwnd: window }).catch(console.error);
    else openEntry(entry);
    onClose(true);
  };

  const control = (action: string) => {
    if (media) invoke("app_media_control", { appId: media.app_id, action }).then(() => setTimeout(loadSessions, 250)).catch(console.error);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 };
    if (e.key === "Escape") {
      e.preventDefault();
      if (powerOpen) setPowerOpen(false);
      else if (query) { setQuery(""); setPicked(null); }
      else onClose(false);
    } else if (steps[e.key]) {
      e.preventDefault();
      step(steps[e.key]);
    } else if (e.key === "Enter" && current && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      open(current);
    }
  };

  const scroll = (delta: number) => {
    wheel.current += delta;
    const steps = Math.trunc(wheel.current / WHEEL_STEP);
    if (!steps) return;
    wheel.current -= steps * WHEEL_STEP;
    step(Math.sign(steps) * Math.min(Math.abs(steps), 3));
  };

  // Clicks and the wheel over the live picture arrive from its own window.
  const overPicture = useRef({ scroll, click: () => {} });
  overPicture.current = { scroll, click: () => { if (current) open(current); } };
  useEffect(() => {
    const page = getCurrentWebviewWindow();
    const click = page.listen("start-preview-click", () => overPicture.current.click());
    const turn = page.listen<number>("start-preview-wheel", (e) => overPicture.current.scroll(e.payload));
    return () => { [click, turn].forEach((unlisten) => unlisten.then((f) => f())); };
  }, []);

  const kind = !current ? "" : current.kind === "file" ? `${t("start.file")} · ${timeAgo(current.file.opened_ms)}`
    : current.kind === "setting" ? t("start.settings") : current.kind === "app" ? t("start.app") : t("start.files");
  const openHint = <span className="start-full-open"><kbd>Enter</kbd>{t("start.open")}</span>;
  const mediaBar = media && (
    <div className="start-full-media">
      <span className="start-text">
        <span className="start-name">{media.title}</span>
        <span className="start-time">{media.artist}</span>
      </span>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => control("previous")}><SkipBackIcon /></button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => control("play_pause")}>{media.is_playing ? <PauseIcon /> : <PlayIcon />}</button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => control("next")}><SkipForwardIcon /></button>
    </div>
  );
  const details = (
    <>
      <footer><span className="start-name">{currentWindow?.all_hwnds?.[0]?.[1] || current?.name}</span>{openHint}</footer>
      {mediaBar}
    </>
  );

  return (
    <motion.div
      role="dialog"
      aria-label={t("dockmenu.start")}
      className="start-screen start-full"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.16 }}
      onKeyDown={onKeyDown}
      onWheel={(e) => scroll(e.deltaY)}
      onMouseDown={(e) => {
        const target = e.target as HTMLElement;
        if (!target.closest(".start-power")) setPowerOpen(false);
        if (!target.closest("button, label, .start-full-media")) onClose(false);
      }}
    >
      <div className="start-full-backdrop" style={backdrop ? { backgroundImage: `url("${backdrop}")` } : undefined} />
      <div className="start-full-content" style={{ zoom: scale }}>
        <header>
          <StartUserButton user={lists.user} onOpen={open} />
          <StartPower open={powerOpen} onToggle={() => setPowerOpen((o) => !o)} onAction={(action) => { invoke("start_menu_power", { action }).catch(console.error); onClose(false); }} />
        </header>

        <label className={`start-full-search${query ? " active" : ""}`}>
          <Search size={18} strokeWidth={2.2} />
          <input ref={inputRef} type="text" spellCheck={false} value={query} placeholder={t("start.typeToSearch")} onChange={(e) => { setQuery(e.target.value); setPicked(null); }} />
        </label>

        <div className="start-full-list">
          {visible.map((entry, i) => {
            const offset = from + i - selected;
            return (
              <button
                type="button"
                tabIndex={-1}
                key={entry.key}
                className={`start-full-row${offset === 0 ? " selected" : ""}`}
                style={{ transform: `translateY(${offset * ROW - ROW / 2}px)`, opacity: offset === 0 ? 1 : Math.max(0.06, 0.42 - Math.abs(offset) * 0.065) }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => open(entry)}
              >
                {offset === 0 && <span className="start-tile"><EntryIcon entry={entry} icon={icons[entry.key]} /></span>}
                <span className="start-name">{entry.name}</span>
              </button>
            );
          })}
        </div>

        <div className="start-full-stage" ref={stageRef}>
          {current && (picture ? (
            <>
              <div className="start-full-shadow" style={picture} />
              <div className="start-full-below" style={{ left: picture.left, top: picture.top + picture.height, width: picture.width }}>
                {details}
              </div>
            </>
          ) : picture === null && (
            <button type="button" tabIndex={-1} key={current.key} className="start-full-idle" onMouseDown={(e) => e.preventDefault()} onClick={() => open(current)}>
              <span className="start-full-icon">
                {icons[current.key] && <img className="glow" src={icons[current.key]} alt="" />}
                <EntryIcon entry={current} icon={icons[current.key]} />
              </span>
              <span className="start-full-kind">{kind}</span>
              {openHint}
            </button>
          ))}
          {current && picture === null && media && <div className="start-full-below idle">{mediaBar}</div>}
        </div>
      </div>
    </motion.div>
  );
}
