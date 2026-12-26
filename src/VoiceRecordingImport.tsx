import { useRef, useState } from "react";
import { request, type RequestError } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, VoiceConnectorAccount } from "./types";

type Recording = { id: string; created_at: string; ended_at?: string | null; imported: boolean };
type Imported = { conversationId: string };
type Props = {
  settings: AppSettings;
  provider: string;
  account: VoiceConnectorAccount | null;
  disabled: boolean;
  retrievalEnabled: boolean;
  onUnauthorized: () => void;
  onBusy: (value: boolean) => void;
  onImported: () => void;
};

const week = 7 * 86_400_000;
const utcMinute = (date: number) => new Date(date).toISOString().slice(0, 16);

export function RecordingSetup({ baseUrl, provider, id, enabled }: {
  baseUrl: string; provider: string; id?: string; enabled: boolean;
}) {
  const { t } = useI18n();
  let callback = "";
  const pbx = provider === "asterisk";
  if ((provider === "whatsapp" || pbx) && id) {
    try {
      const api = new URL(baseUrl, window.location.origin);
      if (api.protocol === "https:" || api.protocol === "http:") {
        callback = `https://${api.host}/api/voice/${provider}/${encodeURIComponent(id)}${pbx ? "/recordings" : ""}`;
      }
    } catch { /* Incomplete API settings. */ }
  }

  return (
    <details className="connector-setup">
      <summary>{pbx ? t("Connect your PBX") : provider === "teams" ? t("Microsoft Graph permissions") : t("WhatsApp webhook")}</summary>
      {pbx ? (
        <>
          <p>{t("Have your PBX administrator install the upload script from the API documentation on the server.")}</p>
          <code>tools/voice-connectors/asterisk_upload.py</code>
          {enabled && callback ? (
            <>
              <p>{t("Send completed recordings as multipart form data. Store the token on your PBX.")}</p>
              <pre><code>{`POST ${callback}
Authorization: Bearer <recording_token>`}</code></pre>
              <p>{t("Required fields")} · <code>audio, recording_id</code></p>
              <p>{t("Optional fields")} · <code>recorded_at (ISO 8601), is_inbound, agent_id</code></p>
            </>
          ) : <p>{t("Save, test and enable PBX uploads to show the endpoint.")}</p>}
        </>
      ) : provider === "teams" ? (
        <>
          <p>{t("Grant the Microsoft Graph application permission for the selected type and obtain admin consent.")}</p>
          <p>{t("Calls")} · <code>CallRecordings.Read.All</code></p>
          <p>{t("Only calls where this user started the recording are listed. An application access policy does not restrict this permission.")}</p>
          <p>{t("Meetings")} · <code>OnlineMeetingRecording.Read.All</code></p>
          <p>{t("For meetings, assign an application access policy to the organizer. Channel meetings are excluded.")}</p>
        </>
      ) : (
        <>
          <p>{t("Save with retrieval off. Verify this callback using the verification token and subscribe to calls.")}</p>
          {callback && <pre><code>{callback}</code></pre>}
          <p>{t("Only new recordings made available by your provider can be retrieved. Availability depends on your account.")}</p>
          <code>call_recording_available</code>
        </>
      )}
    </details>
  );
}

export function VoiceRecordingImport({ settings, provider, account, disabled, retrievalEnabled, onUnauthorized, onBusy, onImported }: Props) {
  const { t, formatDate } = useI18n();
  const path = `/api/v1/admin/connectors/${provider}/recordings`;
  const [range, setRange] = useState(() => {
    const now = Date.now();
    return { from: utcMinute(now - week), to: utcMinute(now) };
  });
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState<"list" | "import" | "upload" | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const clearMessage = () => { setSuccess(""); setError(""); };
  const selectDate = (key: "from" | "to", value: string) => {
    clearMessage();
    setRange({ ...range, [key]: value });
    setRecordings(null);
    setSelected("");
  };
  const selectFile = (next?: File) => {
    clearMessage();
    setFile(null);
    if (!next) return;
    if (!/\.(wav|mp3|mp4|m4a|ogg)$/i.test(next.name) || !next.size || next.size > 60 * 1024 * 1024) {
      setError(t("Select a WAV, MP3, MP4, M4A or OGG file up to 60 MB."));
      if (picker.current) picker.current.value = "";
      return;
    }
    setFile(next);
  };

  async function run(action: "list" | "import" | "upload") {
    if (disabled || busy) return;
    clearMessage();
    const start = Date.parse(range.from + "Z");
    const end = Date.parse(range.to + "Z");
    if (action !== "upload" && (provider === "asterisk" || !retrievalEnabled || !(start < end && end - start <= week))) {
      setError(t("Select a time range of up to seven days."));
      return;
    }
    setBusy(action);
    onBusy(true);
    try {
      let result: Imported;
      if (action === "upload") {
        if (!file) return;
        const body = new FormData();
        body.set("audio", file);
        result = await request<Imported>(settings, path + "/upload", { method: "POST", body });
        setFile(null);
        if (picker.current) picker.current.value = "";
      } else {
        const query = { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
        if (action === "list") {
          setSelected("");
          setRecordings(null);
          setRecordings(await request<Recording[]>(settings, path, {}, new URLSearchParams(query)));
          return;
        }
        if (!account || !selected || !recordings?.some((item) => item.id === selected && !item.imported)) return;
        result = await request<Imported>(settings, path + "/import", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: selected, ...query, expected_version: account.configuration_version }),
        });
        setRecordings(recordings.map((item) => item.id === selected ? { ...item, imported: true } : item));
        setSelected("");
      }
      setSuccess(t("Upload accepted. {{call}} is now queued for analysis.", { call: result.conversationId }));
      onImported();
    } catch (exception) {
      const problem = exception as RequestError;
      if (problem.status === 401) { onUnauthorized(); return; }
      setError(problem.status === 409 ? t("This recording has already been imported.")
        : problem.status === 412 ? t("Reload and check the recording source before retrying.")
        : problem.status === 413 ? t("Recording size exceeds the allowed limit.")
        : problem.status === 403 ? t("Permission denied")
        : problem.status === 400 && problem.message ? problem.message
        : t("Could not process the recording request. Check the settings and retry."));
    } finally {
      setBusy(null);
      onBusy(false);
    }
  }

  return (
    <section className="connector-section voice-import" aria-labelledby="voice-import-heading">
      <div className="connector-section-heading">
        <div>
          <h2 id="voice-import-heading">{t("Import recordings")}</h2>
          <p>{t("Each import queues a call for analysis. Standard usage applies.")}</p>
        </div>
      </div>
      <fieldset disabled={disabled || !!busy}>
        <div className="voice-import-file">
          <label className="voice-field">
            <span>{t("Recording file")}</span>
            <input type="file" ref={picker} accept=".wav,.mp3,.mp4,.m4a,.ogg" onChange={(e) => selectFile(e.target.files?.[0])} />
          </label>
          <button type="button" disabled={!file} onClick={() => void run("upload")}>
            {busy === "upload" ? t("Uploading...") : t("Upload recording")}
          </button>
        </div>
        <small>WAV · MP3 · MP4 · M4A · OGG · 60 MB</small>
        {provider === "asterisk" ? (
          <p>{t("Upload a file here or configure your PBX to send completed recordings automatically.")}</p>
        ) : retrievalEnabled ? (
          <>
            <div className="voice-import-filter">
              <label>{t("From (UTC)")}<input type="datetime-local" value={range.from} onChange={(e) => selectDate("from", e.target.value)} /></label>
              <label>{t("To (UTC)")}<input type="datetime-local" value={range.to} onChange={(e) => selectDate("to", e.target.value)} /></label>
              <button type="button" className="secondary-button" onClick={() => void run("list")}>
                {busy === "list" ? t("Loading…") : t("Find recordings")}
              </button>
            </div>
            {recordings && (recordings.length ? (
              <>
                <div className="voice-import-list" role="radiogroup" aria-label={t("Available recordings")}>
                  {recordings.map((item) => (
                    <label key={item.id}>
                      <input type="radio" name="recording" disabled={item.imported} checked={selected === item.id}
                        onChange={() => { clearMessage(); setSelected(item.id); }} />
                      <span>{formatDate(item.created_at, { dateStyle: "medium", timeStyle: "medium" })}
                        {item.ended_at && ` – ${formatDate(item.ended_at, { timeStyle: "medium" })}`}
                      </span>
                      {item.imported && <small>{t("Imported")}</small>}
                    </label>
                  ))}
                </div>
                <button type="button" disabled={!selected} onClick={() => void run("import")}>
                  {busy === "import" ? t("Loading…") : t("Import selected recording")}
                </button>
              </>
            ) : <p>{t("No recordings in this period.")}</p>)}
          </>
        ) : <p>{t("File upload works without a provider account. Enable retrieval to browse recordings.")}</p>}
      </fieldset>
      {disabled && <p>{t("Save your changes before importing.")}</p>}
      {error && <div className="inline-error" role="alert">{error}</div>}
      {success && <p className="test-connected" role="status">{success}</p>}
    </section>
  );
}
