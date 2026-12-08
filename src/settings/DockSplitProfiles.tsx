import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Users } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { useT } from "../i18n";

export function DockSplitProfiles() {
  const t = useT();
  const [on, setOn] = useState(() => localStorage.getItem("nectar-dock-split-profiles") === "true");

  const toggle = () => {
    const next = String(!on);
    setOn(!on);
    localStorage.setItem("nectar-dock-split-profiles", next);
    invoke("save_setting", { key: "nectar-dock-split-profiles", value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={Users} label={t("dock.splitProfiles")} desc={t("dock.splitProfiles.desc")}>
      <label className="toggle-switch">
        <input type="checkbox" checked={on} onChange={toggle} />
        <span className="slider"></span>
      </label>
    </SettingRow>
  );
}
