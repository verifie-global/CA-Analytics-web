import type { VoiceConnectorAccount } from "./types";
import { useSourceText, type SourceText } from "./voiceSourceMessages";

const intervals = ["60", "120", "300", "600", "900"];
const directions = ["all", "incoming", "outgoing"] as const;

export function directOktell(account?: VoiceConnectorAccount) {
  // Older accounts have only a recording token and no mode.
  return !account || account.configuration?.mode === "direct";
}

export function oktellDraft(account?: VoiceConnectorAccount) {
  const config = account?.configuration;
  return {
    mode: directOktell(account) ? "direct" : "worker",
    wssUrl: String(config?.wss_url ?? ""),
    origin: String(config?.recording_origin ?? ""),
    username: String(config?.username ?? ""),
    password: "",
    separate: config?.download_username ? "yes" : "no",
    downloadUser: String(config?.download_username ?? ""),
    downloadPass: "",
    zone: String(config?.time_zone ?? "Asia/Yerevan"),
    interval: String(config?.sync_interval_seconds ?? "60"),
    duration: String(config?.min_duration_seconds ?? "0"),
    direction: String(config?.direction ?? "all"),
  };
}

type Draft = ReturnType<typeof oktellDraft>;

export function directConfig(draft: Draft) {
  return {
    mode: "direct",
    wss_url: draft.wssUrl.trim(),
    recording_origin: draft.origin.trim(),
    username: draft.username.trim(),
    ...(draft.separate === "yes" ? { download_username: draft.downloadUser.trim() } : {}),
    time_zone: draft.zone.trim(),
    sync_interval_seconds: draft.interval,
    min_duration_seconds: draft.duration,
    direction: draft.direction,
  };
}

export function sameLogin(draft: Draft, account?: VoiceConnectorAccount) {
  if (!account || !directOktell(account)) return false;
  const saved = directConfig(oktellDraft(account));
  const next = directConfig(draft);
  return saved.wss_url === next.wss_url && saved.recording_origin === next.recording_origin
    && saved.username === next.username && saved.download_username === next.download_username;
}

function endpoint(value: string, protocol: "wss:" | "https:") {
  try {
    const url = new URL(value);
    return url.protocol === protocol && value.toLowerCase().startsWith(protocol + "//")
      && !/[\\?#@\s]/.test(value) && !url.username && !url.password
      && (protocol === "wss:" || url.pathname === "/");
  } catch { return false; }
}

export function validateDirect(draft: Draft, account?: VoiceConnectorAccount): SourceText | undefined {
  const config = directConfig(draft);
  if (!endpoint(config.wss_url, "wss:") || !endpoint(config.recording_origin, "https:")) return "invalidEndpoints";
  try {
    if (!config.time_zone) return "invalidZone";
    new Intl.DateTimeFormat("en", { timeZone: config.time_zone });
  } catch { return "invalidZone"; }
  const saved = sameLogin(draft, account) ? account?.secret_fields : undefined;
  if (!config.username || !(draft.password || saved?.password)
    || (draft.separate === "yes" && (!config.download_username || !(draft.downloadPass || saved?.download_password)))
    || !/^\d{1,5}$/.test(draft.duration) || Number(draft.duration) > 86400
    || !intervals.includes(draft.interval) || !directions.some(value => value === draft.direction)) {
    return "invalidDirect";
  }
}

type Props = {
  draft: Draft;
  account?: VoiceConnectorAccount;
  locked: boolean;
  edit: (field: keyof Draft, value: string) => void;
};

export function OktellSetup({ draft, account, locked, edit }: Props) {
  const t = useSourceText();
  const reuse = sameLogin(draft, account);
  const saved = reuse ? account?.secret_fields : undefined;
  const separate = draft.separate === "yes";
  return (
    <>
      <label className="vs-full">{t("wss")}
        <input type="url" required disabled={locked} value={draft.wssUrl} autoComplete="off"
          placeholder="wss://pbx.example.com/socket" onChange={e => edit("wssUrl", e.target.value)} />
      </label>
      <label className="vs-full">{t("origin")}
        <input type="url" required disabled={locked} value={draft.origin} autoComplete="off"
          placeholder="https://pbx.example.com:4055" onChange={e => edit("origin", e.target.value)} />
      </label>
      {account?.secret_fields?.password && !reuse && <p className="vs-full">{t("renewed")}</p>}
      <label>{t("username")}
        <input required disabled={locked} value={draft.username} autoComplete="off"
          onChange={e => edit("username", e.target.value)} />
      </label>
      <label>{t("password")}
        <input type="password" required={!saved?.password} disabled={locked} value={draft.password}
          placeholder={saved?.password ? t("keep") : ""} autoComplete="new-password"
          onChange={e => edit("password", e.target.value)} />
      </label>
      <label className="vs-full vs-separate">
        <input type="checkbox" disabled={locked} checked={separate}
          onChange={e => edit("separate", e.target.checked ? "yes" : "no")} />
        {t("separate")}
      </label>
      {separate && <>
        <label>{t("downloadUser")}
          <input required disabled={locked} value={draft.downloadUser} autoComplete="off"
            onChange={e => edit("downloadUser", e.target.value)} />
        </label>
        <label>{t("downloadPass")}
          <input type="password" required={!saved?.download_password} disabled={locked} value={draft.downloadPass}
            placeholder={saved?.download_password ? t("keep") : ""} autoComplete="new-password"
            onChange={e => edit("downloadPass", e.target.value)} />
        </label>
      </>}
      <strong className="vs-full vs-subhead">{t("settings")}</strong>
      <label>{t("zone")}
        <input list="vs-time-zones" value={draft.zone} required disabled={locked}
          onChange={e => edit("zone", e.target.value)} />
      </label>
      <datalist id="vs-time-zones">
        {timeZones.map(zone => <option value={zone} key={zone} />)}
      </datalist>
      <label>{t("interval")}
        <select value={draft.interval} disabled={locked} onChange={e => edit("interval", e.target.value)}>
          {intervals.map(interval => <option key={interval} value={interval}>{Number(interval) / 60} {t("min")}</option>)}
        </select>
      </label>
      <label>{t("direction")}
        <select value={draft.direction} disabled={locked} onChange={e => edit("direction", e.target.value)}>
          {directions.map(direction => <option key={direction} value={direction}>{t(direction)}</option>)}
        </select>
      </label>
      <label>{t("duration")}
        <input type="number" min="0" max="86400" step="1" required value={draft.duration}
          disabled={locked} onChange={e => edit("duration", e.target.value)} />
      </label>
    </>
  );
}

const timeZones = Array.from(new Set(["UTC", "Asia/Yerevan", ...(Intl.supportedValuesOf?.("timeZone") ?? [])]));
