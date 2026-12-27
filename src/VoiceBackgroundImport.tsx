import { useEffect, useEffectEvent, useState } from "react";
import { request, type RequestError } from "./api";
import { useI18n } from "./i18n";
import type { AppSettings, VoiceConnectorAccount } from "./types";
import type { RecordingSource } from "./VoiceRecordingImport";
import { useSourceText, type SourceText } from "./voiceSourceMessages";

const statusLabels = {
  off: "off",
  waiting: "backgroundWaiting",
  running: "backgroundRunning",
  ready: "backgroundReady",
  retrying: "backgroundRetrying",
  attention: "backgroundAttention",
} as const;

type Background = {
  enabled: boolean;
  status: keyof typeof statusLabels;
  started_at: string | null;
  last_checked_at: string | null;
  last_imported_at: string | null;
  imported_count: number;
  pending_count: number;
  revision: number;
  recent_sync?: Array<{ ended_at: string; state: "done" | "pending" | "failed"; attempts: number }>;
};

type Props = {
  settings: AppSettings;
  source: RecordingSource;
  account?: VoiceConnectorAccount;
  direct?: boolean;
  active: boolean;
  canImport: boolean;
  locked: boolean;
  setBusy: (value: boolean) => void;
  onUnauthorized: () => void;
  onConflict: () => void;
};

function WorkerSetup() {
  const t = useSourceText();
  return (
    <details className="vs-worker">
      <summary>{t("workerGuide")}</summary>
      <ol>
        <li>{t("workerInstall")} <code>recording_worker.py</code> · Python 3.9+</li>
        <li>{t("workerAddress")} <code>SATISFAI_RECORDING_URL</code>, <code>SATISFAI_RECORDING_TOKEN</code></li>
        <li>{t("workerRoot")} <code>SATISFAI_RECORDING_ROOT</code></li>
        <li>{t("workerState")} <code>SATISFAI_RECORDING_STATE</code></li>
        <li>{t("workerSchedule")} <code>BACKGROUND.md</code></li>
        <li>{t("workerMetadata")} <code>METADATA.md</code></li>
      </ol>
    </details>
  );
}

export function VoiceBackgroundImport({ settings, source, account, direct, active, canImport, locked,
  setBusy, onUnauthorized, onConflict }: Props) {
  const t = useSourceText();
  const { formatDate } = useI18n();
  const genesys = source === "genesys";
  const path = `/api/v1/admin/connectors/${source}/recordings/background`;
  const [state, setState] = useState<Background>();
  const [error, setError] = useState<SourceText>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(!!account);
  const [saving, setSaving] = useState(false);
  const configured = !!account;
  const load = useEffectEvent((signal: AbortSignal) => request<Background>(settings, path, { signal }));
  const unauthorized = useEffectEvent(onUnauthorized);

  function accept(snapshot: Background) {
    if (typeof snapshot?.enabled !== "boolean" || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) {
      throw new Error("Invalid background import response");
    }
    setState(snapshot);
    setError(undefined);
  }

  // Never poll from an open tab. A source or account version change remounts this card.
  useEffect(() => {
    if (!configured) return;
    const controller = new AbortController();
    const { signal } = controller;
    load(signal).then(snapshot => {
      if (!signal.aborted) accept(snapshot);
    }).catch((reason: RequestError) => {
      if (signal.aborted) return;
      if (reason?.status === 401) unauthorized();
      else setError(reason?.status === 403 ? "denied" : "backgroundFailed");
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [configured, refresh]);

  const enabled = !!state?.enabled;
  const canChange = !!state && canImport && !locked && !saving && !loading && !error && (enabled || active);
  const status = state && Object.hasOwn(statusLabels, state.status)
    ? statusLabels[state.status] : "backgroundAttention";
  const timestamp = (value: string | null) => value ? formatDate(value, { dateStyle: "medium", timeStyle: "short" }) : "—";

  async function toggle() {
    if (!account || !state || !canChange) return;
    if (!window.confirm(t(enabled ? "backgroundStopConfirm" : "backgroundStartConfirm"))) return;
    setSaving(true);
    setBusy(true);
    try {
      const updated = await request<Background>(settings, path, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !enabled, expected_version: account.configuration_version, revision: state.revision }),
      });
      accept(updated);
    } catch (reason) {
      // A lost response can leave the server ahead of the UI. Require a fresh read before retrying.
      setState(undefined);
      const code = (reason as RequestError)?.status;
      if (code === 401) return onUnauthorized();
      if (code === 409 || code === 412) {
        setError("conflict");
        onConflict();
      } else setError(code === 403 ? "denied" : "backgroundFailed");
    } finally {
      setSaving(false);
      setBusy(false);
    }
  }

  return (
    <section className="vs-card vs-background" aria-labelledby="vs-background-heading">
      <div className="vs-background-header">
        <h3 id="vs-background-heading">{t("background")}</h3>
        <span role="status" className={enabled ? "vs-enabled" : ""}>
          {loading || saving ? t("processing") : error ? t("backgroundUnknown") : t(enabled ? "on" : "off")}
        </span>
        <div className="vs-actions">
          {configured && <button type="button" className="secondary-button" disabled={loading || saving || locked}
            onClick={() => { setLoading(true); setState(undefined); setError(undefined); setRefresh(v => v + 1); }}>
            {t("backgroundRefresh")}
          </button>}
          {canImport && <button type="button" className={enabled ? "secondary-button" : ""} disabled={!canChange}
            onClick={() => void toggle()}>{t(enabled ? "backgroundStop" : "backgroundStart")}</button>}
        </div>
      </div>
      <p>{t(genesys ? "backgroundGenesys" : direct ? "backgroundDirect" : "backgroundPbx")}</p>
      {genesys ? <p>{t("backgroundPermission")} <code>analytics:conversationDetail:view</code></p> : !direct && <WorkerSetup />}
      {!active && <p>{t(genesys ? "backgroundLookupFirst" : direct ? "directFirst" : "backgroundDeliveryFirst")}</p>}
      {state && (enabled || state.started_at) && (
        <>
          <p className={status === "backgroundAttention" ? "vs-error" : undefined}>{t(status)}</p>
          <dl className="vs-metrics">
            <div><dt>{t("backgroundSince")}</dt><dd>{timestamp(state.started_at)}</dd></div>
            <div><dt>{t("backgroundChecked")}</dt><dd>{timestamp(state.last_checked_at)}</dd></div>
            <div><dt>{t("backgroundLast")}</dt><dd>{timestamp(state.last_imported_at)}</dd></div>
            <div><dt>{t("backgroundCount")}</dt><dd>{state.imported_count}</dd></div>
            <div><dt>{t("backgroundPending")}</dt><dd>{state.pending_count}</dd></div>
          </dl>
        </>
      )}
      {direct && !!state?.recent_sync?.length && (
        <details className="vs-history">
          <summary>{t("recent")}</summary>
          {state.recent_sync.map((row, index) => (
            <p key={index} className={row.state === "failed" ? "vs-error" : undefined}>
              {timestamp(row.ended_at)} · {t(row.state === "done" ? "done" : row.state === "pending"
                ? "backgroundPending" : "syncFailed")} · {t("attempts")} {row.attempts}
            </p>
          ))}
        </details>
      )}
      {error && <p role="alert" className="vs-error">{t(error)}</p>}
    </section>
  );
}
