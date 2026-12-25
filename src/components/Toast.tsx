import type { NoticeAction } from "../lib/notices";

type ToastProps = {
  message: string | null;
  action?: NoticeAction;
  onClose?: () => void;
};

export function Toast({ message, action, onClose }: ToastProps) {
  if (!message) {
    return null;
  }

  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{message}</span>
      {action ? (
        <button
          type="button"
          className="btn btn--outline toast__action"
          onClick={() => {
            onClose?.();
            action.run();
          }}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
