import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ChevronLeft, Lock, X, Check, Speaker, LogIn, Plus, Settings, CalendarDays, PanelTop, RotateCw, Power } from "lucide-react";
import { useT } from "../i18n";
import { setVisibleInterval } from "../hooks/visibleInterval";
import { SpeakerIcon } from "../icons";
import { BatteryIcon } from "./BatteryIcon";
import { BluetoothDeviceIcon, type BluetoothDeviceInfo } from "./BluetoothBattery";
import { isLinux } from "../platform";

interface WifiNetwork {
  ssid: string;
  signal: number;
  secured: boolean;
  connected: boolean;
  known: boolean;
}

interface OutputDevice {
  id: string;
  name: string;
  is_default: boolean;
}

interface TrayApp {
  path: string;
  name: string;
  icon: string | null;
}

interface Props {
  kind: "wifi" | "bluetooth" | "audio" | "tray" | "menu";
  onBack: () => void;
  onOpenWindowsSettings: () => void;
  onBluetoothOn?: () => void;
  lowBattery?: number;
  tip?: (text: string | undefined) => Record<string, unknown>;
}

const REFRESH_MS = 6000;

function SignalBars({ signal }: { signal: number }) {
  const t = useT();
  const level = signal >= 75 ? 4 : signal >= 50 ? 3 : signal >= 25 ? 2 : 1;
  return (
    <span className="cv-signal" aria-label={t("connections.signal", { percent: signal })}>
      {[1, 2, 3, 4].map((bar) => (
        <i key={bar} className={bar <= level ? "on" : ""} style={{ height: 3 + bar * 2.5 }} />
      ))}
    </span>
  );
}

interface AudioSession {
  pid: number;
  name: string;
  volume: number;
  is_muted: boolean;
}

function AppVolumes() {
  const t = useT();
  const [sessions, setSessions] = useState<AudioSession[] | null>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const load = () => {
      if (dragging.current) return;
      invoke<AudioSession[]>("get_audio_sessions").then(setSessions).catch(() => setSessions((prev) => prev ?? []));
    };
    load();
    const timer = setVisibleInterval(load, 2000);
    return () => clearInterval(timer);
  }, []);

  const setVolume = (pid: number, volume: number) => {
    setSessions((prev) => prev?.map((s) => (s.pid === pid ? { ...s, volume, is_muted: volume === 0 } : s)) ?? prev);
    invoke("set_app_volume", { pid, volume }).catch(() => {});
  };

  const toggleMute = (pid: number, muted: boolean) => {
    setSessions((prev) => prev?.map((s) => (s.pid === pid ? { ...s, is_muted: muted } : s)) ?? prev);
    invoke("set_app_mute", { pid, muted }).catch(() => {});
  };

  return (
    <>
      <div className="cv-section">{t("connections.audio.apps")}</div>
      {sessions?.length === 0 && <div className="cv-hint">{t("overlay.mixer.empty")}</div>}
      {sessions?.map((s) => (
        <div key={s.pid} className="cv-row cv-app-row">
          <span className="cv-name">{s.name}</span>
          <button
            type="button"
            className={`cv-mute${s.is_muted ? " muted" : ""}`}
            title={s.is_muted ? t("overlay.unmute") : t("overlay.mute")}
            aria-label={s.is_muted ? t("overlay.unmute") : t("overlay.mute")}
            aria-pressed={s.is_muted}
            onClick={(e) => { e.stopPropagation(); toggleMute(s.pid, !s.is_muted); }}
          >
            <SpeakerIcon size={14} muted={s.is_muted} />
          </button>
          <div className="cc-classic-slider-track">
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={s.is_muted ? 0 : s.volume}
              className="cc-classic-input"
              onChange={(e) => setVolume(s.pid, parseFloat(e.target.value))}
              onPointerDown={(e) => { e.stopPropagation(); dragging.current = true; }}
              onPointerUp={() => { dragging.current = false; }}
              onPointerCancel={() => { dragging.current = false; }}
              onClick={(e) => e.stopPropagation()}
            />
            <div className="cc-classic-fill" style={{ width: `${(s.is_muted ? 0 : s.volume) * 100}%` }} />
          </div>
        </div>
      ))}
    </>
  );
}

function ConnectionsList({ kind, onBack, onOpenWindowsSettings, onBluetoothOn, lowBattery = 20, tip = () => ({}) }: Props & { kind: Exclude<Props["kind"], "menu"> }) {
  const [networks, setNetworks] = useState<WifiNetwork[] | null>(null);
  const [devices, setDevices] = useState<BluetoothDeviceInfo[] | null>(null);
  const [trayApps, setTrayApps] = useState<TrayApp[] | null>(null);
  const [outputs, setOutputs] = useState<OutputDevice[] | null>(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState("");
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);

  useEffect(() => {
    if (passwordFor === null) return;
    invoke("set_window_keyboard_focus", { enabled: true }).catch(() => {});
    return () => {
      invoke("set_window_keyboard_focus", { enabled: false }).catch(() => {});
    };
  }, [passwordFor]);

  const refresh = useCallback(async () => {
    try {
      if (kind === "wifi") {
        invoke<boolean>("wifi_needs_sign_in").then(setNeedsSignIn).catch(() => {});
        setNetworks(await invoke<WifiNetwork[]>("wifi_scan"));
      }
      else if (kind === "tray") setTrayApps(await invoke<TrayApp[]>("tray_apps"));
      else if (kind === "audio") setOutputs(await invoke<OutputDevice[]>("get_audio_devices"));
      else setDevices(await invoke<BluetoothDeviceInfo[]>("bluetooth_devices"));
      setError("");
    } catch (e) {
      setError(String(e));
      if (kind === "wifi") setNetworks((prev) => prev ?? []);
      else if (kind === "tray") setTrayApps((prev) => prev ?? []);
      else if (kind === "audio") setOutputs((prev) => prev ?? []);
      else setDevices((prev) => prev ?? []);
    }
  }, [kind]);

  useEffect(() => {
    void refresh();
    const timer = setVisibleInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const t = useT();
  const run = async (label: string, action: () => Promise<unknown>) => {
    setBusy(label);
    setActionError("");
    try {
      await action();
    } catch (e) {
      setActionError(String(e));
    } finally {
      setBusy("");
      setTimeout(() => void refresh(), 1200);
    }
  };

  const connectDevice = (device: BluetoothDeviceInfo, connected: boolean) => {
    if (device.low_energy) {
      setActionError(t("connections.selfConnects"));
      return;
    }
    void run(device.id, async () => {
      const send = () => invoke<boolean>("bluetooth_set_connected", { id: device.id, name: device.name, connected });
      if (!connected) {
        if (!(await send())) throw t("connections.selfConnects");
        return;
      }
      if (!(await invoke<boolean>("get_bluetooth_state"))) {
        await invoke("set_bluetooth_state", { enabled: true });
        onBluetoothOn?.();
      }
      let handled = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        handled = (await send()) || handled;
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const paired = await invoke<BluetoothDeviceInfo[]>("bluetooth_devices");
        if (paired.some((d) => d.id === device.id && d.connected)) return;
      }
      throw t(handled ? "connections.connectFailed" : "connections.selfConnects");
    });
  };

  const joinNetwork = (network: WifiNetwork) => {
    if (network.connected) return;
    if (network.secured && !network.known) {
      setPasswordFor(network.ssid);
      setPassword("");
      return;
    }
    void run(network.ssid, () => invoke("wifi_connect", { ssid: network.ssid, password: null }));
  };

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordFor || !password) return;
    const ssid = passwordFor;
    const key = password;
    setPasswordFor(null);
    setPassword("");
    void run(ssid, () => invoke("wifi_connect", { ssid, password: key }));
  };

  const list = kind === "wifi" ? networks : kind === "audio" ? outputs : kind === "tray" ? trayApps : devices;
  const loading = list === null;
  const empty = list?.length === 0;
  const title = t(kind === "wifi" ? "connections.wifi.title" : kind === "audio" ? "connections.audio.title" : kind === "tray" ? "cc.tray" : "connections.bluetooth.title");
  const emptyText = t(kind === "wifi" ? "connections.wifi.empty" : kind === "audio" ? "connections.audio.empty" : kind === "tray" ? "connections.tray.empty" : "connections.bluetooth.empty");

  return (
    <div className="cv-root" onClick={(e) => e.stopPropagation()}>
      <div className="cv-header">
        <button className="cv-back" onClick={onBack} aria-label={t("common.back")}>
          <ChevronLeft size={16} />
        </button>
        <span className="cv-title">{title}</span>
        <button className="cv-link" onClick={onOpenWindowsSettings}>{t(kind === "tray" ? "connections.tray.native" : "connections.windowsSettings")}</button>
      </div>

      <div className={`cv-list${kind === "tray" ? " cv-grid" : ""}`}>
        {loading && <div className="cv-hint">{kind === "wifi" ? t("connections.scanning") : t("connections.loading")}</div>}
        {!loading && empty && !error && <div className="cv-hint">{emptyText}</div>}

        {kind === "audio" && outputs?.map((o) => (
          <div
            key={o.id}
            className={`cv-row${o.is_default ? " connected" : ""}${busy === o.id ? " busy" : ""}`}
            onClick={() => { if (!o.is_default) void run(o.id, () => invoke("set_default_audio_device", { id: o.id })); }}
          >
            <Speaker size={13} className="cv-bt-icon" />
            <span className="cv-name">{o.name}</span>
            {o.is_default ? <Check size={14} /> : <span className="cv-status">{busy === o.id ? t("connections.switching") : ""}</span>}
          </div>
        ))}

        {kind === "audio" && <AppVolumes />}

        {kind === "tray" && trayApps?.map((app) => (
          <div key={app.path} className="cv-row cv-tray" {...tip(app.name)} onClick={() => void run(app.path, () => invoke("open_tray_app", { path: app.path }))}>
            {app.icon ? <img className="cv-tray-icon" src={app.icon} alt="" /> : <span className="cv-tray-icon" />}
            <span className="cv-name">{app.name}</span>
          </div>
        ))}

        {kind === "wifi" && needsSignIn && (
          <div className="cv-row" onClick={() => void run("sign-in", () => invoke("wifi_open_sign_in"))}>
            <LogIn size={13} className="cv-bt-icon" />
            <span className="cv-name">{t("connections.signIn")}</span>
          </div>
        )}

        {kind === "wifi" && networks?.map((n) => (
          <div key={n.ssid}>
            <div
              className={`cv-row${n.connected ? " connected" : ""}${busy === n.ssid ? " busy" : ""}`}
              onClick={() => joinNetwork(n)}
            >
              <SignalBars signal={n.signal} />
              <span className="cv-name">{n.ssid}</span>
              {n.secured && <Lock size={11} className="cv-lock" />}
              <span className="cv-status">{busy === n.ssid ? t("connections.connecting") : n.connected ? t("connections.connected") : n.known ? t("connections.saved") : ""}</span>
              {n.connected && (
                <button className="cv-action" onClick={(e) => { e.stopPropagation(); void run(n.ssid, () => invoke("wifi_disconnect")); }}>
                  {t("connections.disconnect")}
                </button>
              )}
              {n.known && !n.connected && (
                <button
                  className="cv-icon-btn"
                  {...tip(t("connections.forget"))}
                  onClick={(e) => { e.stopPropagation(); void run(n.ssid, () => invoke("wifi_forget", { ssid: n.ssid })); }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
            {passwordFor === n.ssid && (
              <form className="cv-password" onSubmit={submitPassword}>
                <input
                  type="password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("connections.password")}
                  spellCheck={false}
                />
                <button type="submit" disabled={!password}>{t("connections.join")}</button>
              </form>
            )}
          </div>
        ))}

        {kind === "bluetooth" && !isLinux && (
          <div className="cv-row" onClick={() => void run("add-device", () => invoke("bluetooth_add_device"))}>
            <Plus size={13} className="cv-bt-icon" />
            <span className="cv-name">{t("connections.addDevice")}</span>
          </div>
        )}

        {kind === "bluetooth" && devices?.map((d) => (
          <div
            key={d.id}
            className={`cv-row${d.connected ? " connected" : ""}${busy === d.id ? " busy" : ""}`}
            onClick={() => { if (!d.connected && !isLinux && confirmRemove !== d.id) connectDevice(d, true); }}
          >
            <BluetoothDeviceIcon kind={d.kind} size={13} className="cv-bt-icon" />
            <span className="cv-name">{d.name}</span>
            {d.connected && d.battery != null && (
              <span className={`cv-battery${d.battery <= lowBattery ? " low" : ""}`}>
                <BatteryIcon charging={false} level={d.battery} threshold={lowBattery} />
                {d.battery}%
              </span>
            )}
            <span className="cv-status">{busy === d.id ? t("connections.connecting") : d.connected ? t("connections.connected") : t("connections.paired")}</span>
            {d.connected && !isLinux && !d.low_energy && (
              <button className="cv-action" onClick={(e) => { e.stopPropagation(); connectDevice(d, false); }}>
                {t("connections.disconnect")}
              </button>
            )}
            {confirmRemove === d.id ? (
              <button
                className="cv-action danger"
                onClick={(e) => { e.stopPropagation(); setConfirmRemove(null); void run(d.id, () => invoke("bluetooth_unpair", { id: d.id })); }}
              >
                {t("connections.removeConfirm")}
              </button>
            ) : (
              <button className="cv-icon-btn" {...tip(t("connections.removeDevice"))} onClick={(e) => { e.stopPropagation(); setConfirmRemove(d.id); }}>
                <X size={12} />
              </button>
            )}
          </div>
        ))}
      </div>

      {(actionError || error) && <div className="cv-error">{actionError || error}</div>}
    </div>
  );
}

const NOTCH_MODES = [["fixed", "common.fixed"], ["smart", "common.smart"], ["peek", "common.peek"]] as const;

function NectarMenu({ onBack }: { onBack: () => void }) {
  const t = useT();
  const [mode, setMode] = useState("");
  useEffect(() => {
    invoke<string>("get_notch_mode_for_window").then(setMode).catch(() => {});
  }, []);

  const choose = (next: string) => {
    setMode(next);
    invoke("set_notch_mode_for_window", { mode: next }).catch(() => {});
  };

  return (
    <div className="cv-root" onClick={(e) => e.stopPropagation()}>
      <div className="cv-header">
        <button className="cv-back" onClick={onBack} aria-label={t("common.back")}>
          <ChevronLeft size={16} />
        </button>
        <span className="cv-title">Nectar</span>
      </div>
      <div className="cv-list">
        <div className="cv-row" onClick={() => { void invoke("open_settings_window"); onBack(); }}>
          <Settings size={13} className="cv-bt-icon" />
          <span className="cv-name">{t("dockmenu.openSettings")}</span>
        </div>
        <div className="cv-row" onClick={() => { void invoke("open_calendar_window"); onBack(); }}>
          <CalendarDays size={13} className="cv-bt-icon" />
          <span className="cv-name">{t("dockmenu.openCalendar")}</span>
        </div>
        <div className="cv-row cv-mode-row">
          <PanelTop size={13} className="cv-bt-icon" />
          <span className="cv-name">{t("cc.layout.notch-mode")}</span>
          {NOTCH_MODES.map(([id, key]) => (
            <button key={id} className={`cv-chip${mode === id ? " on" : ""}`} onClick={() => choose(id)}>{t(key)}</button>
          ))}
        </div>
        <div className="cv-row" onClick={() => void invoke("restart_nectar")}>
          <RotateCw size={13} className="cv-bt-icon" />
          <span className="cv-name">{t("general.restart")}</span>
        </div>
        <div className="cv-row" onClick={() => void invoke("quit_nectar")}>
          <Power size={13} className="cv-bt-icon" />
          <span className="cv-name">{t("general.quit")}</span>
        </div>
      </div>
    </div>
  );
}

export function ConnectionsView(props: Props) {
  return props.kind === "menu" ? <NectarMenu onBack={props.onBack} /> : <ConnectionsList {...props} kind={props.kind} />;
}
