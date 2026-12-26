import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useSettingsSync } from "./hooks/useSettingsSync";
import { cache, loadApps, loadRecent, loadUser, startStyleOf, warmStartMenu } from "./startData";
import { StartFull } from "./StartFull";
import { StartSearchBar } from "./StartSearchBar";

// Long enough for the closing animation, the window is hidden after it.
const CLOSE_MS = 150;

function useStartLists(open: boolean) {
  const [apps, setApps] = useState(cache.apps);
  const [recent, setRecent] = useState(cache.recent);
  const [user, setUser] = useState(cache.user);
  useEffect(() => {
    if (!open) return;
    loadApps().then(setApps).catch(() => {});
    loadRecent().then(setRecent).catch(() => {});
    loadUser().then(setUser).catch(() => {});
  }, [open]);
  return useMemo(() => ({ apps, recent, user }), [apps, recent, user]);
}

export type StartLists = ReturnType<typeof useStartLists>;

/** The window behind the full screen and search bar styles. Hidden until the Windows key or the Start button. */
export function StartScreen() {
  const [style, setStyle] = useState(() => startStyleOf(localStorage.getItem("nectar-start-menu")));
  const [scale, setScale] = useState(() => parseFloat(localStorage.getItem("nectar-scale") || "1") || 1);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const hideTimer = useRef<number | undefined>(undefined);
  const lists = useStartLists(open);

  useSettingsSync({
    "nectar-start-menu": (v) => setStyle(startStyleOf(v)),
    "nectar-scale": (v) => setScale(Number(v) || 1),
  });

  /** `opened` is true when something was launched, so focus stays with it. */
  const close = useCallback((opened: boolean) => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      invoke("start_screen_hide", { restore: !opened }).catch(() => {});
    }, CLOSE_MS);
  }, []);

  const show = () => {
    window.clearTimeout(hideTimer.current);
    openRef.current = true;
    setOpen(true);
    invoke("start_screen_show", { scale: parseFloat(localStorage.getItem("nectar-scale") || "1") || 1 }).catch(() => close(false));
  };
  const showRef = useRef(show);
  showRef.current = show;

  useEffect(() => {
    const page = getCurrentWebviewWindow();
    const report = (ready: boolean) => invoke("start_menu_report_ready", { ready }).catch(() => {});
    const toggle = page.listen<{ id: number; until: number }>("start-menu-toggle", (event) => {
      if (Date.now() > event.payload.until) {
        report(true);
        return;
      }
      invoke("start_menu_ack", { id: event.payload.id }).catch(() => {});
      if (openRef.current) close(false);
      else showRef.current();
    });
    toggle.then(() => report(true));
    const closing = page.listen("start-screen-close", () => close(false));
    const reset = listen("settings-reset", () => window.location.reload());
    const onBlur = () => {
      // Taking the keyboard blurs the page for a moment, only a real switch closes the menu.
      window.setTimeout(async () => {
        if (openRef.current && !(await invoke<boolean>("start_menu_has_focus").catch(() => false))) close(true);
      }, 50);
    };
    window.addEventListener("blur", onBlur);
    warmStartMenu();
    return () => {
      report(false);
      window.removeEventListener("blur", onBlur);
      [toggle, closing, reset].forEach((unlisten) => unlisten.then((f) => f()));
    };
  }, [close]);

  return (
    <AnimatePresence>
      {open && (style === "search"
        ? <StartSearchBar key="search" scale={scale} lists={lists} onClose={close} />
        : <StartFull key="full" scale={scale} lists={lists} onClose={close} />)}
    </AnimatePresence>
  );
}
