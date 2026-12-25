import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { setLocale } from "./lib/i18n";
import { ensureFirstRunSettings } from "./lib/settings";
import { applyTheme, resolveTheme, systemPrefersDark } from "./lib/theme";
import "./styles/variables.css";
import "./styles/app.css";

const settings = ensureFirstRunSettings();
setLocale(settings.locale);
applyTheme(resolveTheme(settings.theme, systemPrefersDark()));

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
