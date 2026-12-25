import { AnimatePresence, motion } from "framer-motion";
import { useT } from "../i18n";
import type { NewYearMoment } from "../newYear";

export function NotchNewYear({ moment, onAnswer }: { moment: NewYearMoment; onAnswer: (keep: boolean) => void }) {
  const t = useT();
  return (
    <motion.div className="ny-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>
      <AnimatePresence initial={false}>
        {moment.phase === null ? (
          <motion.div
            key="ask"
            className="ny-ask"
            dir="auto"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2, delay: 0.15 }}
          >
            <div>
              <strong>{t("newyear.keep")}</strong>
              <small>{t("newyear.keep.desc")}</small>
            </div>
            <button onClick={() => onAnswer(false)}>{t("newyear.no")}</button>
            <button className="main" onClick={() => onAnswer(true)}>{t("newyear.yes")}</button>
          </motion.div>
        ) : moment.phase === "countdown" ? (
          <motion.b
            key={moment.left}
            className="ny-count"
            initial={{ opacity: 0, scale: 1.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
          >
            {moment.left}
          </motion.b>
        ) : (
          <motion.div
            key="party"
            className="ny-party"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={{ type: "spring", stiffness: 320, damping: 20 }}
          >
            <span>{t("newyear.greeting")}</span>
            <b>{moment.year}</b>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
