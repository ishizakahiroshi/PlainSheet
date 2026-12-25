import { Minus, Square, X } from "lucide-react";
import type { ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import appIcon from "../../assets/icon.svg";
import { isTauriRuntime } from "../hooks/useFile";
import { t } from "../lib/i18n";

type TitleBarProps = {
  children: ReactNode;
};

export function TitleBar({ children }: TitleBarProps) {
  const showWindowControls = isTauriRuntime();

  return (
    <header className="titleBar" data-tauri-drag-region>
      <img
        className="titleBar__icon"
        src={appIcon}
        alt={t("appName")}
        width={20}
        height={20}
        draggable={false}
        data-tauri-drag-region
      />
      {children}
      <div className="titleBar__drag" data-tauri-drag-region />
      {showWindowControls && (
        <div className="titleBar__controls">
          <button
            type="button"
            className="titleBar__control"
            aria-label={t("windowMinimize")}
            onClick={() => void getCurrentWindow().minimize()}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="titleBar__control"
            aria-label={t("windowMaximize")}
            onClick={() => void getCurrentWindow().toggleMaximize()}
          >
            <Square size={12} />
          </button>
          <button
            type="button"
            className="titleBar__control titleBar__control--close"
            aria-label={t("windowClose")}
            onClick={() => {
              // close() raises the window's close-requested event; App asks
              // about unsaved changes there, the same as for Alt+F4.
              void getCurrentWindow().close();
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </header>
  );
}
