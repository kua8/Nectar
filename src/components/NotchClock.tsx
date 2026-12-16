import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Stopwatch } from "../hooks/useStopwatch";
import { formatStopwatch, parseDuration } from "../clockFormat";
import { useT } from "../i18n";
import { setVisibleInterval } from "../hooks/visibleInterval";

type Tab = "timer" | "stopwatch" | "pomodoro";

const TAB_KEY = "nectar-clock-tab";
const PRESETS = [5, 15, 25, 50];
const FOCUS = [[25, 5], [50, 10]];

export function StopwatchReadout({ base, startedAt, precise }: { base: number; startedAt: number | null; precise: boolean }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null) return;
    const id = setVisibleInterval(() => setNow(Date.now()), precise ? 50 : 250);
    return () => clearInterval(id);
  }, [startedAt, precise]);

  const ms = base + (startedAt === null ? 0 : Math.max(0, Math.max(now, startedAt) - startedAt));
  return <>{formatStopwatch(ms, precise)}</>;
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

function readTab(): Tab {
  try {
    const saved = localStorage.getItem(TAB_KEY);
    return saved === "stopwatch" || saved === "pomodoro" ? saved : "timer";
  } catch {
    return "timer";
  }
}

interface Props {
  timerEnabled: boolean;
  stopwatchEnabled: boolean;
  pomodoroEnabled: boolean;
  pomodoro: { work: number; rest: number; onBreak: boolean } | null;
  solo: boolean;
  timerSeconds: number;
  isTimerRunning: boolean;
  formatTimerTime: (seconds: number) => string;
  onStartTimer: (seconds: number) => void;
  onStartFocus: (work: number, rest: number) => void;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  stopwatch: Stopwatch;
}

export function NotchClock({
  timerEnabled,
  stopwatchEnabled,
  pomodoroEnabled,
  pomodoro,
  solo,
  timerSeconds,
  isTimerRunning,
  formatTimerTime,
  onStartTimer,
  onStartFocus,
  onToggleTimer,
  onResetTimer,
  stopwatch,
}: Props) {
  const t = useT();
  const [savedTab, setSavedTab] = useState<Tab>(readTab);
  const [custom, setCustom] = useState("");
  const [invalid, setInvalid] = useState(false);
  const customRef = useRef<HTMLInputElement>(null);

  const setKeyboardFocus = (enabled: boolean) => invoke("set_window_keyboard_focus", { enabled }).catch(() => {});
  useEffect(() => () => void setKeyboardFocus(false), []);

  const tabs = ([["timer", timerEnabled], ["stopwatch", stopwatchEnabled], ["pomodoro", pomodoroEnabled]] as const)
    .filter(([, on]) => on)
    .map(([name]) => name);
  const tab: Tab = tabs.includes(savedTab) ? savedTab : tabs[0];

  const pickTab = (next: Tab) => {
    setSavedTab(next);
    remember(TAB_KEY, next);
  };

  const submitCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const seconds = parseDuration(custom);
    if (seconds === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setCustom("");
    onStartTimer(seconds);
  };

  const recentLaps = stopwatch.laps.slice(-3).map((total, i, list) => {
    const index = stopwatch.laps.length - list.length + i;
    const previous = index === 0 ? 0 : stopwatch.laps[index - 1];
    return { number: index + 1, split: total - previous };
  });

  return (
    <div className={`timer-column${solo ? " solo" : ""}`}>
      <div className="timer-section-new">
        {tabs.length > 1 && (
          <div className="clock-tabs" role="tablist">
            {tabs.map((name) => (
              <button key={name} role="tab" aria-selected={tab === name} className={tab === name ? "active" : ""} onClick={() => pickTab(name)}>
                {t(`clock.${name}`)}
              </button>
            ))}
          </div>
        )}

        {tab === "pomodoro" ? (
          <>
            <div className="timer-display-large">
              <span className="timer-time-large">{formatTimerTime(pomodoro ? timerSeconds : FOCUS[0][0] * 60)}</span>
            </div>
            <span className="sw-hint">{t(pomodoro?.onBreak ? "clock.breakPhase" : "clock.focusPhase")}</span>

            <div className="timer-controls-new">
              <button onClick={pomodoro ? onToggleTimer : () => onStartFocus(FOCUS[0][0] * 60, FOCUS[0][1] * 60)} className="timer-btn primary">
                {pomodoro && isTimerRunning ? t("clock.pause") : t("clock.start")}
              </button>
              <button onClick={onResetTimer} className="timer-btn secondary">
                {t("clock.reset")}
              </button>
            </div>

            <div className="timer-presets-new">
              {FOCUS.map(([work, rest]) => (
                <button key={work} onClick={() => onStartFocus(work * 60, rest * 60)} className="preset-btn-small" title={t("clock.focus", { work, rest })}>
                  {work}/{rest}
                </button>
              ))}
            </div>
          </>
        ) : tab === "timer" ? (
          <>
            <div className="timer-display-large">
              <span className="timer-time-large">{formatTimerTime(timerSeconds)}</span>
            </div>

            <div className="timer-controls-new">
              <button onClick={onToggleTimer} className="timer-btn primary">
                {isTimerRunning ? t("clock.pause") : t("clock.start")}
              </button>
              <button onClick={onResetTimer} className="timer-btn secondary">
                {t("clock.reset")}
              </button>
            </div>

            <div className="timer-presets-new">
              {PRESETS.map((mins) => (
                <button key={mins} onClick={() => onStartTimer(mins * 60)} className="preset-btn-small">
                  {mins}m
                </button>
              ))}
            </div>

            <form className={`timer-custom${invalid ? " invalid" : ""}`} onSubmit={submitCustom}>
              <input
                ref={customRef}
                onMouseDown={() => setKeyboardFocus(true).finally(() => customRef.current?.focus())}
                onBlur={() => setKeyboardFocus(false)}
                value={custom}
                onChange={(e) => {
                  setCustom(e.target.value.replace(/[^\d:]/g, ""));
                  setInvalid(false);
                }}
                inputMode="numeric"
                placeholder={t("clock.custom.placeholder")}
                spellCheck={false}
                aria-label={t("clock.custom.label")}
              />
              <button type="submit" disabled={!custom.trim()}>
                {t("clock.go")}
              </button>
            </form>
          </>
        ) : (
          <>
            <div className="timer-display-large">
              <span className="timer-time-large timer-time-precise">
                <StopwatchReadout base={stopwatch.base} startedAt={stopwatch.startedAt} precise />
              </span>
            </div>

            <div className="timer-controls-new">
              <button onClick={stopwatch.toggle} className="timer-btn primary">
                {stopwatch.running ? t("clock.pause") : t("clock.start")}
              </button>
              <button onClick={stopwatch.lap} className="timer-btn secondary" disabled={!stopwatch.running && stopwatch.base === 0}>
                {t("clock.lap")}
              </button>
              <button onClick={stopwatch.reset} className="timer-btn secondary">
                {t("clock.reset")}
              </button>
            </div>

            <div className="sw-laps">
              {recentLaps.length === 0 && <span className="sw-hint">{t("clock.laps.empty")}</span>}
              {recentLaps.map((lap) => (
                <div key={lap.number} className="sw-lap">
                  <span>{t("clock.lapNumber", { number: lap.number })}</span>
                  <span>{formatStopwatch(lap.split, true)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
