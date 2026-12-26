import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bluetooth, Gamepad2, Headphones, Keyboard, Mouse, Smartphone, type LucideIcon } from "lucide-react";
import { setVisibleInterval } from "../hooks/visibleInterval";

export interface BluetoothDeviceInfo {
  id: string;
  name: string;
  connected: boolean;
  battery: number | null;
  kind: string;
  low_energy: boolean;
}

const KIND_ICONS: Record<string, LucideIcon> = {
  audio: Headphones,
  gamepad: Gamepad2,
  keyboard: Keyboard,
  mouse: Mouse,
  phone: Smartphone,
};

export function BluetoothDeviceIcon({ kind, size, className }: { kind: string; size: number; className?: string }) {
  const Icon = KIND_ICONS[kind] ?? Bluetooth;
  return <Icon size={size} strokeWidth={2} className={className} />;
}

export type BatteryDevice = BluetoothDeviceInfo & { battery: number };

/** Connected devices that report a battery, lowest first. */
export function useBluetoothBatteries(active: boolean, opened: boolean): BatteryDevice[] {
  const [devices, setDevices] = useState<BatteryDevice[]>([]);
  useEffect(() => {
    if (!active) return;
    let stale = false;
    const load = () => {
      invoke<BluetoothDeviceInfo[]>("bluetooth_devices")
        .then((all) => {
          if (stale) return;
          setDevices(all.filter((d): d is BatteryDevice => d.connected && d.battery != null).sort((a, b) => a.battery - b.battery));
        })
        .catch(() => { if (!stale) setDevices([]); });
    };
    load();
    const timer = setVisibleInterval(load, 30000);
    return () => { stale = true; clearInterval(timer); };
  }, [active, opened]);
  return devices;
}
