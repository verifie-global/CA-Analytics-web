import { useState, type FormEvent } from "react";
import { useI18n } from "./i18n";
import { permits } from "./permissions";
import { alertMessages, type AlertText } from "./alertMessages";
import { AlertPreview, intelligenceMessages } from "./AlertIntelligence";
import { severities, type AlertDetection, type AlertRule, type AlertUser, type AlertDirectory } from "./alertsApi";
import type { AppSettings } from "./types";

export const blankRule = (): AlertRule => ({
  id: 0, version: 0, name: "", actionText: "", enabled: false, severity: "medium",
  detection: "keywords", intent: "", minConfidence: 80,
  terms: [], exclude: [], logic: "any", match: "contains", minCount: 1, speaker: "any",
  language: "", agent: "", department: "", channel: "", sentiment: "",
  maxQa: null, maxSatisfaction: null, startTime: "", endTime: "", timeZone: "Asia/Yerevan",
  slaMinutes: 30, assigneeId: null, escalateToId: null, recipientIds: [], destinationIds: [], email: false,
});

// The old key was browser-wide. Only read it after an explicit import request.
// One rule at a time must be reviewed before any content leaves the device.
export function browserRules(): AlertRule[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem("ca-analytics-keyword-rules") ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.flatMap(rule => {
      if (!rule || typeof rule.phrase !== "string" || !rule.phrase.trim()) return [];
      const name = typeof rule.alertLabel === "string" && rule.alertLabel.trim() || rule.phrase.trim();
      return [{ ...blankRule(), name, terms: [rule.phrase.trim()],
        actionText: typeof rule.actionText === "string" ? rule.actionText : "" }];
    });
  } catch { return []; }
}

const lines = (value: string) => [...new Set(value.split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
const toggle = (ids: number[], id: number) => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];

export function UserField({ label, users, value, onSelect, empty = "unassigned" }: {
  label: AlertText; users: AlertUser[]; value: number | null;
  onSelect: (id: number | null) => void; empty?: AlertText;
}) {
  const t = alertMessages(useI18n().locale);
  return <label>{t(label)}
    <select value={value ?? ""} onChange={e => onSelect(Number(e.target.value) || null)}>
      <option value="">{t(empty)}</option>
      {value != null && !users.some(x => x.id === value) &&
        <option value={value} disabled>{t("inactive")} #{value}</option>}
      {users.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
    </select>
  </label>;
}

type EditorProps = {
  settings: AppSettings; initial: AlertRule; users: AlertUser[]; directory: AlertDirectory;
  mode: "rule" | "routes" | "import"; busy: boolean; error?: string;
  onSimulationDenied?: (error: unknown) => void;
  onClose: () => void; onSave: (rule: AlertRule) => void;
};

export function AlertRuleEditor({settings, initial, users, directory, mode, busy, error, onClose, onSave, onSimulationDenied}: EditorProps) {
  const {locale} = useI18n();
  const t = alertMessages(locale);
  const ai = intelligenceMessages(locale);
  const [rule, setRule] = useState(initial);
  const [terms, setTerms] = useState(initial.terms.join("\n"));
  const [exclude, setExclude] = useState(initial.exclude.join("\n"));
  const [validation, setValidation] = useState<string>();
  const canEdit = permits(settings, "alerts.rules", "write");
  const canRoute = canEdit && permits(settings, "alerts.notifications", "write");
  const routes = mode === "routes";
  const importing = mode === "import";
  const detection = rule.detection ?? "keywords";
  const semantic = detection === "semantic";
  const usesAi = detection !== "keywords";
  const change = (fields: Partial<AlertRule>) => {
    setValidation(undefined);
    setRule(previous => ({...previous, ...fields}));
  };

  function prepareRule(): AlertRule | undefined {
    if (busy || !canEdit || (routes && !canRoute)) return;
    setValidation(undefined);
    const includeTerms = lines(terms);
    const excludeTerms = lines(exclude);
    if ((!semantic && !includeTerms.length) || includeTerms.length > 30 || excludeTerms.length > 30 ||
      [...includeTerms, ...excludeTerms].some(term => term.length > 120 || !/[\p{L}\p{N}]/u.test(term))) {
      setValidation(semantic ? ai("invalidExamples") : t("invalidTerms"));
      return;
    }
    const intent = rule.intent?.trim() ?? "";
    const minConfidence = rule.minConfidence ?? 80;
    if (usesAi && (intent.length < 5 || intent.length > 600)) {
      setValidation(ai("invalidIntent"));
      return;
    }
    if (usesAi && (!Number.isInteger(minConfidence) || minConfidence < 50 || minConfidence > 100)) {
      setValidation(ai("invalidConfidence"));
      return;
    }
    if (!!rule.startTime !== !!rule.endTime || (rule.startTime && rule.startTime === rule.endTime)) {
      setValidation(t("invalidTime"));
      return;
    }
    if (rule.recipientIds.length > 50 || rule.destinationIds.length > 20) {
      setValidation(t("routingLimit"));
      return;
    }
    return {...rule, terms: includeTerms, exclude: excludeTerms, name: rule.name.trim(),
      ...(usesAi && {intent, minConfidence}),
      actionText: rule.actionText.trim(), enabled: importing ? false : rule.enabled};
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const draft = prepareRule();
    if (draft) onSave(draft);
  }

  const scheduleActive = Boolean(rule.startTime || rule.endTime);
  const hasScope = !!(rule.department || rule.agent || rule.channel || rule.sentiment ||
    rule.maxQa != null || rule.maxSatisfaction != null || scheduleActive);
  const destinations = directory.destinations.map(item => ({id: item.id, name: item.name + " · " + item.platform}));

  function options(list: AlertUser[], key: "recipientIds" | "destinationIds") {
    const values = rule[key];
    const missing = values.filter(id => !list.some(item => item.id === id))
      .map(id => ({id, name: t("inactive") + " #" + id}));
    if (!list.length && !missing.length) return <p>{t(key === "destinationIds" ? "workflowHint" : "noRouting")}</p>;
    return <div className="ac-options">
      {[...list, ...missing].map(({id, name}) =>
        <label className="ac-check" key={id}><input type="checkbox" checked={values.includes(id)}
          onChange={() => change({[key]: toggle(values, id)})} />{name}</label>)}
    </div>;
  }

  return <form className="ac-rule" onSubmit={submit}>
    {!routes && <fieldset disabled={busy || !canEdit}>
      <div className="ac-form-grid">
        <label>{t("name")}
          <input required maxLength={120} pattern=".*\S.*" value={rule.name} onChange={e => change({name: e.target.value})} />
        </label>
        <label>{ai("detection")}
          <select value={detection} onChange={e => {
            const next = e.target.value as AlertDetection;
            change({detection: next,
              ...(next === "semantic" && {logic: "any", minCount: 1, match: "contains"}),
              ...(next === "verify" && rule.logic === "absent" && {logic: "any"}),
              ...(next === "keywords" && {intent: "", minConfidence: 80})});
          }}>
            {(["keywords", "verify", "semantic"] as const).filter(k=>k==="keywords"||settings.addOnAccess?.aiAlerts!==false).map(key =>
              <option key={key} value={key}>{ai(key)}</option>)}
          </select>
        </label>
        <label>{t("severity")}
          <select value={rule.severity} onChange={e => change({severity: e.target.value as AlertRule["severity"]})}>
            {severities.map(level => <option key={level} value={level}>{t(level)}</option>)}
          </select>
        </label>
        <label>{t("speaker")}
          <select value={rule.speaker} onChange={e => change({speaker: e.target.value as AlertRule["speaker"]})}>
            {(["any", "customer", "agent"] as const).map(key => <option key={key} value={key}>{t(key)}</option>)}
          </select>
        </label>
        {usesAi && <div className="ac-wide ac-intent">
          <label>{ai("intent")}
            <textarea required rows={3} minLength={5} maxLength={600} value={rule.intent ?? ""}
              placeholder={ai(semantic ? "semanticExample" : "verifyExample")}
              aria-describedby="ac-intent-note" onChange={e => change({intent: e.target.value})}/>
          </label>
          <small id="ac-intent-note">{ai(semantic ? "semanticHelp" : "verifyHelp")} {ai("usage")}</small>
        </div>}
        <label>{semantic ? ai("examples") : t("terms")}<textarea rows={3} value={terms} placeholder={t("onePerLine")} required={!semantic}
          onChange={e => {setTerms(e.target.value); setValidation(undefined);}} /></label>
        <label>{t("exceptions")}<textarea rows={3} value={exclude} placeholder={t("onePerLine")}
          onChange={e => {setExclude(e.target.value); setValidation(undefined);}} /></label>
        {!semantic && <><label>{t("logic")}
          <select value={rule.logic} onChange={e => change({logic: e.target.value as AlertRule["logic"],
            ...(e.target.value === "absent" && {minCount: 1})})}>
            <option value="any">{t("matchAny")}</option>
            <option value="all">{t("matchAll")}</option>
            {!usesAi && <option value="absent">{t("missing")}</option>}
          </select>
        </label>
        <label>{t("match")}
          <select value={rule.match} onChange={e => change({match: e.target.value as AlertRule["match"]})}>
            <option value="contains">{t("contains")}</option>
            <option value="phrase">{t("exact")}</option>
            <option value="fuzzy">{t("fuzzy")}</option>
          </select>
          {rule.match === "fuzzy" && <small>{t("fuzzyHint")}</small>}
        </label></>}
        <label>{t("language")}
          <select value={rule.language} onChange={e => change({language: e.target.value})}>
            <option value="">{t("any")}</option>
            <option value="hy">Հայերեն</option>
            <option value="en">English</option>
            <option value="ru">Русский</option>
          </select>
        </label>
        {!semantic && rule.logic !== "absent" && <label>{t("count")}
          <input type="number" min={1} max={1000} value={rule.minCount || ""} required
            onChange={e => change({minCount: Number(e.target.value)})} />
        </label>}
        {usesAi && <label className={semantic ? undefined : "ac-wide"}>{ai("minConfidence")} (%)
          <input type="number" required min={50} max={100} step={1} value={(rule.minConfidence ?? 80) || ""}
            onChange={e => change({minConfidence: Number(e.target.value)})}/>
        </label>}
        <label className="ac-wide">{t("actionText")}<textarea rows={2} value={rule.actionText} maxLength={500}
          onChange={e => change({actionText: e.target.value})} /></label>
      </div>
      <details open={hasScope || undefined}>
        <summary>{t("scope")}</summary>
        <div className="ac-form-grid">
          <label>{t("department")}<input value={rule.department} placeholder={t("any")} maxLength={100}
            onChange={e => change({department: e.target.value})} /></label>
          <label>{t("agent")}<input value={rule.agent} placeholder={t("agentHint")} maxLength={100}
            onChange={e => change({agent: e.target.value})} /></label>
          <label>{t("channel")}<input value={rule.channel} placeholder={t("channelHint")} maxLength={100}
            list="ac-channel-options" onChange={e => change({channel: e.target.value})} />
            <datalist id="ac-channel-options"><option value="voice"/><option value="text"/></datalist>
          </label>
          <label>{t("sentiment")}
            <select value={rule.sentiment} onChange={e => change({sentiment: e.target.value})}>
              <option value="">{t("any")}</option>
              {(["positive", "neutral", "negative"] as const).map(key => <option key={key} value={key}>{t(key)}</option>)}
            </select>
          </label>
          {permits(settings, "qaReviews") && <label>{t("qa")} (%)<input type="number" min={0} max={100} value={rule.maxQa ?? ""}
            placeholder="0–100" onChange={e => change({maxQa: e.target.value === "" ? null : Number(e.target.value)})} /></label>}
          <label>{t("satisfaction")}<input type="number" min={1} max={10} value={rule.maxSatisfaction ?? ""}
            placeholder="1–10" onChange={e => change({maxSatisfaction: e.target.value === "" ? null : Number(e.target.value)})} /></label>
          <small className="ac-wide">{t("analysisHint")}</small>
          <label>{t("from")}<input type="time" value={rule.startTime} required={scheduleActive}
            onChange={e => change({startTime: e.target.value})} /></label>
          <label>{t("to")}<input type="time" value={rule.endTime} required={scheduleActive}
            onChange={e => change({endTime: e.target.value})} /></label>
          <label className="ac-wide">{t("timezone")}
            <input value={rule.timeZone} required={scheduleActive} maxLength={80} list="ac-time-zones"
              onChange={e => change({timeZone: e.target.value})} />
            <datalist id="ac-time-zones">
              <option value="UTC"/>
              {Intl.supportedValuesOf?.("timeZone")?.map(z => <option key={z} value={z} />)}
            </datalist>
            <small>{t("clockHint")}</small>
          </label>
        </div>
      </details>
    </fieldset>}
    {permits(settings, "alerts.notifications") && !importing &&
      <fieldset disabled={busy || !canRoute}>
        <details open={routes || undefined}>
          <summary>{t("routes")}</summary>
          <div className="ac-form-grid">
            <UserField label="assignee" users={users} value={rule.assigneeId} onSelect={assigneeId => change({assigneeId})} />
            <UserField label="escalate" users={users} value={rule.escalateToId} empty="none"
              onSelect={escalateToId => change({escalateToId})} />
            <label className="ac-wide">{t("sla")}<input type="number" min={1} max={10080} required
              value={rule.slaMinutes || ""} onChange={e => change({slaMinutes: Number(e.target.value)})} />
              <small>{t("escalateHint")}</small>
            </label>
            <div className="ac-wide"><h3>{t("recipients")}</h3>{options(users, "recipientIds")}</div>
            <div className="ac-wide">
              <label className="ac-check"><input type="checkbox" checked={rule.email}
                disabled={!directory.emailConfigured && !rule.email}
                onChange={e => change({email: e.target.checked})} />{t("email")}</label>
              {!directory.emailConfigured && <small>{t("noMail")} {permits(settings,"smtpSettings") &&
                <a href="/admin/processing-settings#smtp" target="_blank" rel="noopener noreferrer">{t("configureMail")}</a>}
              </small>}
            </div>
            {permits(settings, "workflows") && <div className="ac-wide"><h3>{t("destinations")}</h3>{options(destinations, "destinationIds")}</div>}
          </div>
        </details>
      </fieldset>}
    {!routes && canEdit && permits(settings, "calls") && permits(settings, "calls.details") &&
      <AlertPreview settings={settings} usesAi={usesAi} busy={busy} prepareRule={prepareRule}
        revision={JSON.stringify([rule, terms, exclude])} onDenied={onSimulationDenied}/>}
    <footer className="ac-actions">
      {(validation || error) && <div role="alert">{validation || error}</div>}
      {!routes && !importing && <label className="ac-check"><input type="checkbox" checked={rule.enabled}
        disabled={!canEdit || busy} onChange={e => change({enabled: e.target.checked})} />{t("enableRule")}</label>}
      <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>{t("cancel")}</button>
      {canEdit && (!routes || canRoute) && <button type="submit" disabled={busy}>
        {t(busy ? "saving" : importing ? "importDisabled" : initial.id ? "save" : "create")}
      </button>}
    </footer>
  </form>;
}
