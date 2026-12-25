import { openUrl } from "@tauri-apps/plugin-opener";
import { useT } from "../i18n";
import wordmark from "../assets/sonder/wordmark.svg";
import person from "../assets/sonder/person.svg";
import rivoli from "../assets/sonder/rivoli.svg";
import postmortem from "../assets/sonder/postmortem.svg";

const STUDIO = "https://github.com/sonder-studio";
const SITE = "https://madebysonder.eu";

const PROJECTS = [
  { key: "rivoli", name: "Rivoli", icon: rivoli, url: `${STUDIO}/Rivoli` },
  { key: "postmortem", name: "Postmortem", icon: postmortem, url: `${STUDIO}/postmortem` },
];

interface Props {
  onLater: () => void;
  onNever: () => void;
}

export function NotchMoved({ onLater, onNever }: Props) {
  const t = useT();
  const open = (url: string) => openUrl(url).catch(console.error);

  return (
    <div className="moved-card" dir="auto" onClick={(e) => e.stopPropagation()}>
      <div className="moved-head">
        <span className="moved-tagline" dir="ltr">everyone is someone</span>
        <img className="moved-wordmark" src={wordmark} alt="Sonder" />
        <img className="moved-person" src={person} alt="" />
      </div>
      <div className="moved-body">
        <div className="moved-title">{t("moved.title")}</div>
        <p className="moved-text">{t("moved.text")}</p>
        {PROJECTS.map((p) => (
          <div className="moved-row" key={p.key}>
            <img src={p.icon} alt="" />
            <div>
              {p.name}
              <small>{t(`moved.${p.key}`)}</small>
            </div>
            <button className="moved-btn" onClick={() => open(p.url)}>{t("moved.view")}</button>
          </div>
        ))}
        <div className="moved-foot">
          <button className="moved-never" onClick={onNever}>{t("moved.never")}</button>
          <button className="moved-btn" onClick={onLater}>{t("moved.later")}</button>
          <button className="moved-btn main" onClick={() => { open(SITE); onNever(); }}>{t("moved.visit")}</button>
        </div>
      </div>
    </div>
  );
}
