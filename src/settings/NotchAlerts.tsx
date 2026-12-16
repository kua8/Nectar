import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AppWindow, Headphones, Hourglass, ListMusic, type LucideIcon } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { useT } from "../i18n";

function Switch({ icon, id, label }: { icon: LucideIcon; id: string; label: "notch.trackPopup" | "notch.deviceAlerts" | "notch.pomodoro" | "notch.trayApps" }) {
  const t = useT();
  const [on, setOn] = useState(() => localStorage.getItem(id) === "true");

  const toggle = () => {
    const next = String(!on);
    setOn(!on);
    localStorage.setItem(id, next);
    invoke("save_setting", { key: id, value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={icon} label={t(label)} desc={t(`${label}.desc`)}>
      <label className="toggle-switch">
        <input type="checkbox" checked={on} onChange={toggle} />
        <span className="slider"></span>
      </label>
    </SettingRow>
  );
}

export function NotchPomodoro() {
  return <Switch icon={Hourglass} id="nectar-notch-pomodoro" label="notch.pomodoro" />;
}

export function NotchAlerts() {
  return (
    <>
      <Switch icon={ListMusic} id="nectar-notch-track-popup" label="notch.trackPopup" />
      <Switch icon={Headphones} id="nectar-notch-device-alerts" label="notch.deviceAlerts" />
      <Switch icon={AppWindow} id="nectar-notch-tray-apps" label="notch.trayApps" />
    </>
  );
}
