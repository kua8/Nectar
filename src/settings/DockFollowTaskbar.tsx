import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Pin } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { useT } from "../i18n";

export function DockFollowTaskbar() {
  const t = useT();
  const [on, setOn] = useState(() => localStorage.getItem("nectar-dock-follow-taskbar") === "true");

  const toggle = () => {
    const next = String(!on);
    setOn(!on);
    localStorage.setItem("nectar-dock-follow-taskbar", next);
    invoke("save_setting", { key: "nectar-dock-follow-taskbar", value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={Pin} label={t("dock.followTaskbar")} desc={t("dock.followTaskbar.desc")}>
      <label className="toggle-switch">
        <input type="checkbox" checked={on} onChange={toggle} />
        <span className="slider"></span>
      </label>
    </SettingRow>
  );
}
