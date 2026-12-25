import { CircleAlert, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "../lib/i18n";
import type { Notice, NoticeTone } from "../lib/notices";

type NoticeBarProps = {
  notices: Notice[];
  onDismiss: (id: string) => void;
};

const TONE_ICON: Record<NoticeTone, typeof CircleAlert> = {
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
};

const TONE_LABEL_KEY = {
  error: "noticeError",
  warning: "noticeWarning",
  info: "noticeInfo",
} as const;

export function NoticeBar({ notices, onDismiss }: NoticeBarProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (notices.length <= 1) {
      setExpanded(false);
    }
  }, [notices.length]);

  if (notices.length === 0) {
    return null;
  }

  const open = expanded && notices.length > 1;
  const shown = open ? notices : notices.slice(0, 1);

  return (
    <section className="noticeBar" aria-label={t("noticesLabel")}>
      <div className="noticeBar__list">
        {shown.map((notice) => {
          const Icon = TONE_ICON[notice.tone];
          return (
            <div
              key={notice.id}
              className={`notice notice--${notice.tone}`}
              role={notice.tone === "error" ? "alert" : "status"}
            >
              <Icon size={16} aria-hidden="true" />
              <strong className="notice__tone">{t(TONE_LABEL_KEY[notice.tone])}</strong>
              <div className="notice__body">
                <span className="notice__message">{notice.message}</span>
                {notice.details && notice.details.length > 0 ? (
                  <ul
                    className={`notice__details${notice.details.length >= 2 ? " notice__details--list" : ""}`}
                  >
                    {notice.details.map((detail, index) => (
                      <li key={`${index}:${detail}`}>{detail}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
              {notice.actions && notice.actions.length > 0 ? (
                <div className="notice__actions">
                  {notice.actions.map((action, index) => (
                    <button
                      key={`${index}:${action.label}`}
                      type="button"
                      className="btn btn--outline"
                      onClick={action.run}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <button
                type="button"
                className="btn btn--quiet btn--icon notice__close"
                aria-label={t("noticeDismiss")}
                title={t("noticeDismiss")}
                onClick={() => onDismiss(notice.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
      {notices.length > 1 ? (
        <button
          className="btn btn--quiet noticeBar__more"
          type="button"
          aria-expanded={open}
          onClick={() => setExpanded((value) => !value)}
        >
          {open ? t("noticeLess") : t("noticeMore", { count: notices.length - 1 })}
        </button>
      ) : null}
    </section>
  );
}
