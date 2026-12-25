import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { Bluetooth, Moon, Search, Sun, Timer, Volume2, Wifi } from "lucide-react";
import { SurfaceShape } from "./components/SurfaceShape";
import { EntryIcon, openEntry, searchEntries, useEntryIcons, type Entry } from "./startData";
import { commandExamples, parseCommand, type AudioSession, type Command } from "./startCommands";
import type { StartLists } from "./StartScreen";
import { dateLocale, useT } from "./i18n";

const COMMAND_ICONS = { volume: Volume2, brightness: Sun, timer: Timer, wifi: Wifi, bluetooth: Bluetooth, nightlight: Moon };

function useClock() {
  const read = () => new Date().toLocaleTimeString(dateLocale(), { hour: "numeric", minute: "2-digit", hour12: localStorage.getItem("nectar-time-format-24h") !== "true" });
  const [time, setTime] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => setTime(read()), 5000);
    return () => clearInterval(timer);
  }, []);
  return time;
}

export function StartSearchBar({ scale, lists, onClose }: { scale: number; lists: StartLists; onClose: (opened: boolean) => void }) {
  const t = useT();
  const time = useClock();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [sessions, setSessions] = useState<AudioSession[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const text = query.trim();

  useEffect(() => {
    inputRef.current?.focus();
    invoke<AudioSession[]>("get_audio_sessions").then(setSessions).catch(() => {});
  }, []);

  const found = useMemo(() => {
    if (!text) return [];
    const { apps, settings, files } = searchEntries(t, text, lists.apps, lists.recent, { apps: 4, settings: 2, files: 2 });
    return [...apps, ...settings, ...files];
  }, [text, lists.apps, lists.recent, t]);
  const command = useMemo(() => parseCommand(t, text, sessions), [t, text, sessions]);
  const rows: (Entry | Command)[] = command ? [command, ...appsNamedIn(text, lists), ...found.filter((e) => e.kind === "explorer")] : found;
  const icons = useEntryIcons(rows.flatMap((row): Entry[] => (row.kind === "command"
    ? row.path ? [{ kind: "file", key: row.path, name: "", file: { name: "", path: row.path, opened_ms: 0 } }] : []
    : [row])));

  useEffect(() => setSelected(0), [text]);

  const run = (row: Entry | Command) => {
    if (row.kind === "command") {
      row.run().catch(console.error);
      onClose(false);
    } else {
      openEntry(row);
      onClose(true);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (query) setQuery("");
      else onClose(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((i) => Math.max(0, Math.min(i + (e.key === "ArrowDown" ? 1 : -1), rows.length - 1)));
    } else if (e.key === "Enter" && rows[selected] && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      run(rows[selected]);
    }
  };

  const kindLabel = (row: Entry | Command) =>
    row.kind === "app" ? t("start.app") : row.kind === "setting" ? t("start.settings") : row.kind === "file" ? t("start.file") : null;

  return (
    <div className="start-screen start-bar-anchor" style={{ zoom: scale }} onKeyDown={onKeyDown} onMouseDown={(e) => { if (!panelRef.current?.contains(e.target as Node)) onClose(false); }}>
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-label={t("dockmenu.start")}
        className="start-bar"
        initial={{ y: "-100%" }}
        animate={{ y: 0 }}
        exit={{ y: "-100%", transition: { duration: 0.13, ease: "easeIn" } }}
        transition={{ type: "spring", stiffness: 520, damping: 42, mass: 0.7 }}
      >
        <SurfaceShape edge="top" flare={13} radius={24} />
        <label className="start-bar-input">
          <Search size={18} strokeWidth={2.2} />
          <input ref={inputRef} type="text" spellCheck={false} value={query} placeholder={t("start.search")} onChange={(e) => setQuery(e.target.value)} />
          <time>{time}</time>
        </label>
        {rows.length > 0 && (
          <div className="start-bar-rows">
            {rows.map((row, i) => (
              <button
                type="button"
                tabIndex={-1}
                key={`${row.kind}:${row.key}`}
                className={`start-entry${i === selected ? " selected" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => setSelected(i)}
                onClick={() => run(row)}
              >
                <span className="start-tile">{row.kind === "command" ? <CommandIcon command={row} image={row.path ? icons[row.path] : undefined} /> : <EntryIcon entry={row} icon={icons[row.key]} />}</span>
                <span className="start-name">{row.name}</span>
                {row.kind === "command" && row.value !== undefined && <span className="start-bar-level"><i style={{ width: `${row.value}%` }} /></span>}
                {i === selected ? <kbd>Enter</kbd> : <span className="start-bar-kind">{kindLabel(row)}</span>}
              </button>
            ))}
          </div>
        )}
        {(!text || command) && (
          <div className="start-bar-hints">
            <span>{t(text ? "start.alsoWorks" : "start.try")}</span>
            {commandExamples(t).map((example) => (
              <button type="button" tabIndex={-1} key={example} onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuery(example); inputRef.current?.focus(); }}>{example}</button>
            ))}
          </div>
        )}
      </motion.div>
    </div>
  );
}

/** For "spotify 30", the app itself is offered below the command. */
function appsNamedIn(text: string, lists: StartLists): Entry[] {
  const subject = text.split(/\s+/).slice(0, -1).join(" ").toLowerCase();
  const app = lists.apps.find((a) => a.name.toLowerCase() === subject) ?? lists.apps.find((a) => a.name.toLowerCase().startsWith(subject));
  return app ? [{ kind: "app", key: `${app.path}::${app.args ?? ""}::${app.name}`, name: app.name, app }] : [];
}

function CommandIcon({ command, image }: { command: Command; image?: string }) {
  if (image) return <img src={image} alt="" draggable={false} />;
  const Icon = COMMAND_ICONS[command.icon];
  return <Icon size={18} strokeWidth={1.8} />;
}
