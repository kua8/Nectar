import { useT } from "../i18n";

export function NewYearTheme({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <label className="winter-card newyear-card">
      <span className="winter-preview" aria-hidden="true">
        <span className="winter-preview-notch" />
        <span className="winter-preview-dock" />
      </span>
      <span className="winter-card-text">
        <strong>{t("appearance.newyear")}</strong>
        <span>{t("appearance.newyear.desc")}</span>
      </span>
      <span className="toggle-switch">
        <input type="checkbox" checked={on} onChange={onToggle} aria-label={t("appearance.newyear")} />
        <span className="slider"></span>
      </span>
    </label>
  );
}
