import { emitTo } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";

export interface AudioSession {
  pid: number;
  name: string;
  process_path: string | null;
}

export interface Command {
  kind: "command";
  key: string;
  name: string;
  icon: "volume" | "brightness" | "timer" | "wifi" | "bluetooth" | "nightlight";
  /** 0 to 100, drawn as a bar. */
  value?: number;
  path?: string | null;
  run: () => Promise<unknown>;
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const MAX_TIMER_MINUTES = 600;

// "Wi-Fi", "wifi" and "wi fi" are the same word here.
const plain = (text: string) => text.toLowerCase().replace(/[\s\-_.]+/g, "");
const isWord = (text: string, ...words: string[]) => words.some((word) => plain(word) === plain(text));

const timerAvailable = () =>
  localStorage.getItem("nectar-notch-enabled") !== "false"
  && (localStorage.getItem("nectar-timer-enabled") ?? localStorage.getItem("nectar-calendar-enabled")) !== "false";

function numberCommand(t: Translate, subject: string, value: number, sessions: AudioSession[]): Command | null {
  if (isWord(subject, "timer", t("start.word.timer"))) {
    if (!timerAvailable() || value < 1 || value > MAX_TIMER_MINUTES) return null;
    return { kind: "command", key: "timer", icon: "timer", name: t("start.cmd.timer", { value }), run: () => emitTo("main", "start-timer", value * 60) };
  }
  if (value > 100) return null;
  if (isWord(subject, "volume", t("start.word.volume"))) {
    return { kind: "command", key: "volume", icon: "volume", value, name: t("start.cmd.volume", { value }), run: () => invoke("set_volume", { volume: value / 100 }) };
  }
  if (isWord(subject, "brightness", t("start.word.brightness"))) {
    return { kind: "command", key: "brightness", icon: "brightness", value, name: t("start.cmd.brightness", { value }), run: () => invoke("set_brightness", { brightness: value }) };
  }
  const session = sessions.find((s) => plain(s.name).startsWith(plain(subject)));
  if (!session) return null;
  const pids = sessions.filter((s) => s.name === session.name).map((s) => s.pid);
  return {
    kind: "command", key: "app-volume", icon: "volume", value, path: session.process_path,
    name: t("start.cmd.appVolume", { name: session.name, value }),
    run: () => Promise.all(pids.map((pid) => invoke("set_app_volume", { pid, volume: value / 100 }))),
  };
}

function switchCommand(t: Translate, subject: string, on: boolean): Command | null {
  const command = (icon: Command["icon"], name: string, run: () => Promise<unknown>): Command =>
    ({ kind: "command", key: icon, icon, name: t(on ? "start.cmd.turnOn" : "start.cmd.turnOff", { name }), run });
  if (isWord(subject, "wifi", t("start.settings.wifi"))) return command("wifi", t("start.settings.wifi"), () => invoke("set_wifi_state", { enabled: on }));
  if (isWord(subject, "bluetooth")) return command("bluetooth", "Bluetooth", () => invoke("set_bluetooth_state", { enabled: on }));
  if (isWord(subject, "night light", t("start.settings.nightlight"))) return command("nightlight", t("start.settings.nightlight"), () => invoke("set_night_light", { on }));
  return null;
}

/** "spotify 30", "timer 10", "wifi off". English words work in every language. */
export function parseCommand(t: Translate, text: string, sessions: AudioSession[]): Command | null {
  const match = text.trim().match(/^(.*\S)\s+(\S+)$/);
  if (!match || !plain(match[1])) return null;
  const [, subject, last] = match;
  if (/^\d{1,3}%?$/.test(last)) return numberCommand(t, subject, parseInt(last, 10), sessions);
  if (isWord(last, "on", t("start.word.on"))) return switchCommand(t, subject, true);
  if (isWord(last, "off", t("start.word.off"))) return switchCommand(t, subject, false);
  return null;
}

export function commandExamples(t: Translate): string[] {
  return [
    ...(timerAvailable() ? [`${t("start.word.timer")} 10`] : []),
    `${t("start.word.volume")} 30`,
    `${t("start.settings.wifi")} ${t("start.word.off")}`,
    `${t("start.settings.nightlight")} ${t("start.word.on")}`,
  ].map((example) => example.toLocaleLowerCase(document.documentElement.lang || undefined));
}
