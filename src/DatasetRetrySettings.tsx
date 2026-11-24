import { useState } from "react";
import type { AppSettings, SttProvider } from "./types";
import type { AnnotationTranscriptionSettings } from "./datasetStudioTypes";
import { DatasetTranscriptionSettings } from "./DatasetTranscriptionSettings";
import { useI18n } from "./i18n";
import { isRetiredVertexModel } from "./sttProvider";

export function DatasetRetrySettings({ settings, signal, initialProvider, savedModel, failed, retrying, onRetry, onUnauthorized, onForbidden }: {
  settings: AppSettings;
  signal: AbortSignal;
  initialProvider: SttProvider;
  savedModel: string | null;
  failed: number;
  retrying: boolean;
  onRetry: (value?: AnnotationTranscriptionSettings) => Promise<void>;
  onUnauthorized: () => void;
  onForbidden: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState<AnnotationTranscriptionSettings | null>(null);
  return <div className="dataset-notice dataset-warning">
    <p>{t("{{count}} recording(s) failed. A plain retry uses the session’s saved model.", { count: failed })}</p>
    {initialProvider === "vertex" && isRetiredVertexModel(savedModel) ? (
      <p>{t("This session uses Gemini 2.5 Pro (Retired). Create a new session with Gemini 3.8 Flash to save it as the session model.")}</p>
    ) : null}
    <button className="secondary-button" type="button" disabled={retrying} onClick={() => void onRetry()}>{retrying ? "Retrying…" : "Retry failed recordings"}</button>
    <DatasetTranscriptionSettings settings={settings} signal={signal} initialProvider={initialProvider} disabled={retrying} retry
      onChange={setValue} onUnauthorized={onUnauthorized} onForbidden={onForbidden} />
    <button className="secondary-button" type="button" disabled={retrying || !value} onClick={() => { if (value) void onRetry(value); }}>{t("Retry with selected model")}</button>
  </div>;
}
