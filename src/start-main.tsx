import "./platform";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { StartScreen } from "./StartScreen";
import { initTheme } from "./theme";
import "./surfaces.css";
import "./StartScreen.css";

document.addEventListener("contextmenu", (e) => e.preventDefault());
initTheme();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <StartScreen />
  </StrictMode>,
);
