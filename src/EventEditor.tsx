import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useT } from "./i18n";

export interface EventDraft {
  id?: string;
  title: string;
  location: string;
  allDay: boolean;
  date: string;
  startTime: string;
  endTime: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dateValue = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeValue = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function newDraft(day: Date): EventDraft {
  const now = new Date();
  const hour = day.toDateString() === now.toDateString() ? Math.min(now.getHours() + 1, 22) : 9;
  return { title: "", location: "", allDay: false, date: dateValue(day), startTime: `${pad(hour)}:00`, endTime: `${pad(hour + 1)}:00` };
}

export function draftFromEvent(e: { uid: string; title: string; location: string | null; allDay: boolean; start: number; end: number }): EventDraft {
  const start = new Date(e.start);
  const end = new Date(e.end);
  return {
    id: e.uid.replace(/^local:/, ""),
    title: e.title,
    location: e.location ?? "",
    allDay: e.allDay,
    date: dateValue(start),
    startTime: e.allDay ? "09:00" : timeValue(start),
    endTime: e.allDay ? "10:00" : timeValue(end),
  };
}

function toMs(date: string, time: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const [h, min] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
}

export function EventEditor({ draft, onClose }: { draft: EventDraft; onClose: () => void }) {
  const t = useT();
  const [form, setForm] = useState(draft);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof EventDraft>(key: K, value: EventDraft[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form.date) return setError(t("events.needDate"));
    const dayStart = toMs(form.date, "00:00");
    const start = form.allDay ? dayStart : toMs(form.date, form.startTime || "00:00");
    const end = form.allDay ? dayStart + 24 * 3600 * 1000 : toMs(form.date, form.endTime || form.startTime || "00:00");
    try {
      await invoke("local_event_save", { event: { id: form.id ?? "", title: form.title, location: form.location, allDay: form.allDay, start, end } });
      onClose();
    } catch (e) {
      setError(String(e));
    }
  };

  const remove = async () => {
    if (!form.id) return;
    try {
      await invoke("local_event_delete", { id: form.id });
      onClose();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="cw-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cw-modal" role="dialog" aria-label={t(form.id ? "events.edit" : "events.new")}>
        <div className="cw-modal-title">{t(form.id ? "events.edit" : "events.new")}</div>
        <input autoFocus value={form.title} placeholder={t("events.titlePlaceholder")} onChange={(e) => set("title", e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        <input value={form.location} placeholder={t("events.location")} onChange={(e) => set("location", e.target.value)} />
        <div className="cw-modal-row">
          <input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} />
          <label className="cw-modal-check">
            <input type="checkbox" checked={form.allDay} onChange={(e) => set("allDay", e.target.checked)} />
            {t("calendar.allDay")}
          </label>
        </div>
        {!form.allDay && (
          <div className="cw-modal-row">
            <input type="time" value={form.startTime} onChange={(e) => set("startTime", e.target.value)} />
            <span>–</span>
            <input type="time" value={form.endTime} onChange={(e) => set("endTime", e.target.value)} />
          </div>
        )}
        {error && <div className="cw-error">{error}</div>}
        <div className="cw-modal-actions">
          {form.id && (
            <button className="cw-danger" onClick={remove}>
              {t("events.delete")}
            </button>
          )}
          <span />
          <button onClick={onClose}>{t("events.cancel")}</button>
          <button className="cw-primary" onClick={save}>
            {t("events.save")}
          </button>
        </div>
      </div>
    </div>
  );
}
