import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Gamepad2 } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { useT } from "../i18n";

export function GameMode() {
  const t = useT();
  const [on, setOn] = useState(() => localStorage.getItem("nectar-game-mode") === "true");

  const toggle = () => {
    const next = String(!on);
    setOn(!on);
    localStorage.setItem("nectar-game-mode", next);
    invoke("save_setting", { key: "nectar-game-mode", value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={Gamepad2} label={t("general.gameMode")} desc={t("general.gameMode.desc")}>
      <label className="toggle-switch">
        <input type="checkbox" checked={on} onChange={toggle} />
        <span className="slider"></span>
      </label>
    </SettingRow>
  );
}
