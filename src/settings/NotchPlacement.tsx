import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { MousePointerClick, MoveHorizontal } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { Dropdown } from "./Dropdown";
import { useT } from "../i18n";

const OFFSETS = ["-400", "-250", "-120", "0", "120", "250", "400"];

function useStored(key: string, fallback: string, allowed: string[]) {
  const [value, setValue] = useState(() => {
    const saved = localStorage.getItem(key);
    return saved && allowed.includes(saved) ? saved : fallback;
  });
  const change = (next: string) => {
    setValue(next);
    localStorage.setItem(key, next);
    invoke("save_setting", { key, value: next }).catch(() => { });
  };
  return [value, change] as const;
}

export function NotchPlacement() {
  const t = useT();
  const [openWith, setOpenWith] = useStored("nectar-notch-open", "hover", ["hover", "click"]);
  const [offset, setOffset] = useStored("nectar-notch-offset", "0", OFFSETS);

  return (
    <>
      <SettingRow icon={MousePointerClick} label={t("notch.openWith")} desc={t("notch.openWith.desc")}>
        <Dropdown
          value={openWith}
          onChange={setOpenWith}
          options={[
            { value: "hover", label: t("notch.openWith.hover") },
            { value: "click", label: t("notch.openWith.click") },
          ]}
        />
      </SettingRow>
      <SettingRow icon={MoveHorizontal} label={t("notch.position")} desc={t("notch.position.desc")}>
        <Dropdown
          value={offset}
          onChange={setOffset}
          options={OFFSETS.map((px) => ({
            value: px,
            label: px === "0" ? t("notch.position.center") : `${Number(px) < 0 ? "←" : "→"} ${Math.abs(Number(px))} px`,
          }))}
        />
      </SettingRow>
    </>
  );
}
