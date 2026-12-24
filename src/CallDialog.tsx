import { type ReactNode, useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";

type CallDialogProps = {
  children: ReactNode;
  submitting: boolean;
  canSubmit: boolean;
  onClose: () => void;
  onUploadRecording: (file: File) => Promise<string | undefined>;
  renderError: (message: string) => ReactNode;
};

const formatDuration = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");

export function CallDialog({
  children, submitting, canSubmit, onClose, onUploadRecording, renderError,
}: CallDialogProps) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const [mode, setMode] = useState<"record" | "upload">("record");
  const [capturing, setCapturing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current!;
    if (element.showModal) element.showModal();
    else element.open = true;
    return () => element.close?.();
  }, []);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (!capturing) return;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;

    const start = async () => {
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setError("Audio recording is not supported in this browser.");
        setCapturing(false);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // The user can close the dialog or switch to upload during the permission prompt.
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const active = new MediaRecorder(stream);
        recorder.current = active;
        const chunks: Blob[] = [];
        active.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        active.onstop = () => {
          if (cancelled) return;
          const type = active.mimeType || "audio/webm";
          const ext = type.includes("ogg") ? "ogg" : type.includes("mp4") ? "m4a" : "webm";
          setFile(new File(chunks, `recording-${Date.now()}.${ext}`, { type }));
          setRecording(false);
          setCapturing(false);
        };
        active.start();
        const startedAt = Date.now();
        setRecording(true);
        setFile(null);
        setDuration(0);
        timer = window.setInterval(() => setDuration(Math.floor((Date.now() - startedAt) / 1000)), 250);
      } catch (reason) {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : "Unable to start audio recording.");
        setCapturing(false);
      }
    };
    void start();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (recorder.current?.state === "recording") recorder.current.stop();
      recorder.current = null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [capturing]);

  const startRecording = () => {
    setError("");
    setCapturing(true);
  };

  return (
    <dialog
      ref={dialog}
      className="call-dialog"
      aria-label={t(mode === "record" ? "Record call" : "Upload call")}
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-card">
        <div className="call-dialog-header">
          <div className="call-dialog-modes">
            <button type="button" aria-pressed={mode === "record"} disabled={submitting}
              onClick={() => setMode("record")}>
              {t("Record call")}
            </button>
            <button type="button" aria-pressed={mode === "upload"} disabled={submitting || recording}
              onClick={() => { setCapturing(false); setMode("upload"); }}>
              {t("Upload call")}
            </button>
          </div>
          <button type="button" className="call-dialog-close" aria-label={t("Close")}
            disabled={submitting} onClick={onClose}>×</button>
        </div>

        {mode === "record" && (
          <>
            {recording ? (
              <div className="recording-splash">
                <div className="recording-orb"><span className="recording-orb-core" /></div>
                <div className="recording-bars" aria-hidden="true">
                  <span /><span /><span /><span /><span />
                </div>
                <strong>{t("Recording in progress")}</strong>
                <p>{formatDuration(duration)}</p>
                <button type="button" onClick={() => recorder.current?.stop()}>{t("Stop recording")}</button>
              </div>
            ) : file ? (
              <div className="recording-preview">
                <div className="recording-preview-copy">
                  <strong>{t("Recording ready")}</strong>
                  <p>{t("Duration:")} {formatDuration(duration)}</p>
                </div>
                {preview && <audio controls src={preview} className="audio-player" />}
                <div className="recording-preview-actions">
                  <button type="button" className="secondary-button" disabled={submitting || capturing}
                    onClick={startRecording}>
                    {t(capturing ? "Waiting for microphone…" : "Record again")}
                  </button>
                  <button type="button" disabled={!canSubmit || submitting || capturing}
                    onClick={async () => {
                      setError("");
                      const message = await onUploadRecording(file);
                      if (message) setError(message);
                    }}>
                    {t(submitting ? "Uploading..." : "Upload recording")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="recording-splash">
                <svg className="call-microphone" viewBox="0 0 24 24" aria-hidden="true" fill="none"
                  stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <rect x="9" y="2" width="6" height="12" rx="3" />
                  <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
                </svg>
                <p>{t("Use your microphone to capture a call recording, then upload it directly.")}</p>
                <button type="button" onClick={startRecording} disabled={capturing}>
                  {t(capturing ? "Waiting for microphone…" : "Start recording")}
                </button>
              </div>
            )}
            {error && <p className="upload-error" role="alert">{renderError(error)}</p>}
          </>
        )}

        {/* Keep the native file input and any unfinished edits intact when switching modes. */}
        <div hidden={mode !== "upload"}>{children}</div>
      </div>
    </dialog>
  );
}
