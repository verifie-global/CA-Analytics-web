import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { studioMessages } from "./agentStudioMessages";

type Confirmation = {
  message: string;
  action: string;
  accept: () => void;
  cancel?: () => void;
};

function StudioConfirm({ request, dismiss }: { request: Confirmation; dismiss: () => void }) {
  const t = studioMessages(useI18n().locale);
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.open = true;
    cancelButton.current?.focus();
    return () => element.close?.();
  }, []);

  function cancel() {
    dismiss();
    request.cancel?.();
  }

  return <dialog className="call-dialog studio-confirm" ref={dialog} data-i18n-skip="true"
    aria-labelledby={title} aria-describedby={description}
    onCancel={event => { event.preventDefault(); cancel(); }}
    onClick={event => { if (event.target === event.currentTarget) cancel(); }}>
    <div className="modal-card">
      <header className="call-dialog-header">
        <h2 id={title}>{request.action}</h2>
        <button type="button" className="call-dialog-close" aria-label={t("close")} onClick={cancel}>×</button>
      </header>
      <p id={description}>{request.message}</p>
      <div className="modal-actions">
        <button type="button" className="secondary-button" ref={cancelButton} onClick={cancel}>{t("cancel")}</button>
        <button type="button" className="as-primary" onClick={() => { dismiss(); request.accept(); }}>
          {request.action}
        </button>
      </div>
    </div>
  </dialog>;
}

// Keep the pending action local to its editor so a session change drops it.
export function useStudioConfirm() {
  const { locale } = useI18n();
  const [request, setRequest] = useState<Confirmation | null>(null);
  const ask = useCallback((message: string, action: string, accept: () => void, cancel?: () => void) => {
    setRequest({ message, action, accept, cancel });
  }, []);
  const discard = useCallback((dirty: boolean, proceed: () => void, cancel?: () => void) => {
    if (!dirty) return proceed();
    const t = studioMessages(locale);
    ask(t("confirmDiscard"), t("discard"), proceed, cancel);
  }, [ask, locale]);
  const dismiss = () => setRequest(null);
  const dialog = request && <StudioConfirm request={request} dismiss={dismiss} />;
  return { ask, discard, dialog, dismiss };
}
