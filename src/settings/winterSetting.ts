import { invoke } from "@tauri-apps/api/core";

export function saveWinterSetting(key: "nectar-theme-newyear" | "nectar-theme-winter" | "nectar-winter-snow", on: boolean) {
  localStorage.setItem(key, String(on));
  invoke("save_setting", { key, value: String(on) }).catch(() => { });
}
