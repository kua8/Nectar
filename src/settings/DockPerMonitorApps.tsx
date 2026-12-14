import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AppWindow } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { useT } from "../i18n";

export function DockPerMonitorApps() {
  const t = useT();
  const [on, setOn] = useState(() => localStorage.getItem("nectar-dock-per-monitor-apps") === "true");

  const toggle = () => {
    const next = String(!on);
    setOn(!on);
    localStorage.setItem("nectar-dock-per-monitor-apps", next);
    invoke("save_setting", { key: "nectar-dock-per-monitor-apps", value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={AppWindow} label={t("dock.perMonitorApps")} desc={t("dock.perMonitorApps.desc")}>
      <label className="toggle-switch">
        <input type="checkbox" checked={on} onChange={toggle} />
        <span className="slider"></span>
      </label>
    </SettingRow>
  );
}
