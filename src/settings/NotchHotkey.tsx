import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Keyboard } from "lucide-react";
import { SettingRow } from "./SettingRow";
import { ShortcutRecorder } from "./ShortcutRecorder";
import { useT } from "../i18n";

function HotkeyRow({ settingKey, label }: { settingKey: string; label: string }) {
  const t = useT();
  const [value, setValue] = useState(() => localStorage.getItem(settingKey) || "");

  const commit = (next: string) => {
    setValue(next);
    localStorage.setItem(settingKey, next);
    invoke("save_setting", { key: settingKey, value: next }).catch(() => { });
  };

  return (
    <SettingRow icon={Keyboard} label={t(label)} desc={t(`${label}.desc`)}>
      <ShortcutRecorder value={value} onCommit={commit} />
    </SettingRow>
  );
}

export function NotchHotkey() {
  return (
    <>
      <HotkeyRow settingKey="nectar-notch-hotkey" label="notch.hotkey" />
      <HotkeyRow settingKey="nectar-notch-cycle-hotkey" label="notch.cycleHotkey" />
    </>
  );
}
