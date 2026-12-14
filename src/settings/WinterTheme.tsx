import { useState } from "react";
import { Snowflake } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { saveWinterSetting } from "./winterSetting";
import { useT } from "../i18n";

export function WinterTheme({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const t = useT();
  const [snow, setSnow] = useState(() => localStorage.getItem("nectar-winter-snow") !== "false");

  const toggleSnow = () => {
    setSnow(!snow);
    saveWinterSetting("nectar-winter-snow", !snow);
  };

  return (
    <>
      <label className="winter-card">
        <span className="winter-preview" aria-hidden="true">
          <span className="winter-preview-notch" />
          <span className="winter-preview-dock" />
        </span>
        <span className="winter-card-text">
          <strong>{t("appearance.winter")}</strong>
          <span>{t("appearance.winter.desc")}</span>
        </span>
        <span className="toggle-switch">
          <input type="checkbox" checked={on} onChange={onToggle} aria-label={t("appearance.winter")} />
          <span className="slider"></span>
        </span>
      </label>
      {on && (
        <SettingRow icon={Snowflake} label={t("appearance.snow")} desc={t("appearance.snow.desc")}>
          <label className="toggle-switch">
            <input type="checkbox" checked={snow} onChange={toggleSnow} />
            <span className="slider"></span>
          </label>
        </SettingRow>
      )}
    </>
  );
}
