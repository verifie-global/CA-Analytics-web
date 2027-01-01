import { permits } from "./permissions";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  fetchCompanyProcessingSettings,
  updateCompanyProcessingSettings,
  type RequestError,
} from "./api";
import { useI18n, type TranslationKey } from "./i18n";
import { SttSettingsPage } from "./SttSettingsPage";
import { SmtpSettingsPanel } from "./SmtpSettingsPanel";
import { smtpMessages } from "./smtpMessages";
import { SmsProvidersPanel } from "./SmsProvidersPanel";
import { smsProviderMessages } from "./smsProviderMessages";
import { CustomNotificationPanel } from "./CustomNotificationPanel";
import { notificationMessages } from "./customNotificationMessages";
import { sttProviderLabels } from "./sttProvider";
import type { useCompanySttSettings } from "./useCompanySttSettings";
import type {
  AppSettings,
  CompanyProcessingSettings,
  CompanySttSettingsUpdate,
  ProcessingRedactionEngine,
  ProcessingStageName,
  ProcessingStageSettings,
  ProcessingStageSettingsUpdate,
  SttProvider,
} from "./types";
import "./ProcessingSettingsPage.css";

type Props = {
  settings: AppSettings;
  sttSettings: ReturnType<typeof useCompanySttSettings>;
  onUnauthorized?: () => void;
};

const stages = [
  { name: "stt", title: "STT endpoint" },
  { name: "diarization", title: "Speaker diarization" },
  { name: "redaction", title: "Text redaction" },
  { name: "asrCorrection", title: "ASR correction", model: true },
  { name: "qaEvaluation", title: "QA evaluation", model: true },
  { name: "analysis", title: "Satisfaction and call analysis", model: true },
  { name: "presentations", title: "Presentation AI", model: true },
] as const satisfies ReadonlyArray<{
  name: ProcessingStageName;
  title: TranslationKey;
  model?: boolean;
}>;

const [sttStage, ...otherStages] = stages;
const stageKey = (name: ProcessingStageName) => `processingSettings.${name}`;

type CredentialAction = "keep" | "replace" | "inherit" | "none" | "basic";
type Draft = {
  engine: Exclude<ProcessingRedactionEngine, "builtin"> | "";
  url: string;
  model: string;
  credentialAction: CredentialAction;
  key: string;
  username: string;
  password: string;
};
type Drafts = Partial<Record<ProcessingStageName, Draft>>;
type RequestScope = { settings: AppSettings; reload: number };
type LoadedState = {
  scope: RequestScope;
  value: CompanyProcessingSettings | null;
  drafts?: Drafts;
  error?: string;
  forbidden?: boolean;
};
type SaveState = {
  scope: RequestScope;
  stage: ProcessingStageName;
  pending?: boolean;
  conflict?: boolean;
  error?: string;
  success?: boolean;
};
type StageDefinition = (typeof stages)[number];

const engineLabels = {
  none: "Disabled",
  external: "External redaction service (batch)",
  gliner: "GLiNER (local PII)",
  hybrid: "Hybrid (GLiNER + Qwen)",
} as const satisfies Record<Exclude<ProcessingRedactionEngine, "builtin">, TranslationKey>;

const normalizeEngine = (engine: ProcessingRedactionEngine | null) => engine === "builtin" ? "none" : engine;

const createDraft = (value: ProcessingStageSettings): Draft => ({
  engine: normalizeEngine(value.engine) ?? "",
  url: value.url ?? "",
  model: value.model ?? "",
  credentialAction: "keep",
  key: "",
  username: "",
  password: "",
});

function createDrafts(value: CompanyProcessingSettings): Drafts {
  const drafts: Drafts = {};
  for (const { name } of stages) {
    const stage = value[name];
    if (stage) drafts[name] = createDraft(stage);
  }
  return drafts;
}

const redactionEngine = (draft: Draft, value: ProcessingStageSettings) =>
  draft.engine || normalizeEngine(value.defaultEngine) || "none";

const isExternalRedaction = (draft: Draft, value: ProcessingStageSettings) =>
  redactionEngine(draft, value) !== "none";

// The URL is the only persisted field. Editing the port preserves the path and IPv6 brackets.
function endpointAddress(url: string) {
  const match = /^(https?:\/\/(?:\[[^\]]+\]|[^\s:/?#@\\]+))(?::(\d+))?(\/[^?#\\\s]*)?$/i.exec(url);
  if (!match) return null;
  const [, origin, port = "", path = ""] = match;
  return { origin, port, path, https: /^https:/i.test(origin) };
}

function endpointValidation(
  draft: Draft,
  url: string | null,
  address: ReturnType<typeof endpointAddress>,
  requiresPiiHttps: boolean,
): TranslationKey | null {
  if (url && !address) return "Enter a full URL without credentials, query parameters or fragments.";
  if (address && address.port && (Number(address.port) < 1 || Number(address.port) > 65535)) {
    return "Enter a port from 1 to 65535.";
  }
  if (requiresPiiHttps && address && !address.https) return "Use an HTTPS URL for GLiNER or Hybrid.";
  if ((draft.credentialAction === "basic" || draft.credentialAction === "replace") && (!address || !address.https)) {
    return "Use an HTTPS endpoint to send credentials.";
  }
  if (draft.credentialAction === "basic") {
    if (draft.username.includes(":")) return "The username cannot contain a colon.";
    if (/\p{Cc}/u.test(draft.username + draft.password)) return "Remove control characters from the login details.";
  }
  return null;
}

function createUpdate(
  stage: StageDefinition,
  draft: Draft,
  value: ProcessingStageSettings,
): ProcessingStageSettingsUpdate {
  const update: ProcessingStageSettingsUpdate = {};
  if (stage.name === "redaction" && draft.engine !== (normalizeEngine(value.engine) ?? "")) {
    update.engine = draft.engine;
  }

  if (stage.name !== "redaction" || isExternalRedaction(draft, value)) {
    if (draft.url.trim() !== (value.url ?? "")) update.url = draft.url.trim();
    if (draft.credentialAction === "replace" && draft.key.trim()) update.apiKey = draft.key.trim();
    if (draft.credentialAction === "basic") {
      update.apiKeyMode = "basic";
      update.username = draft.username.trim();
      update.password = draft.password;
    }
    if (draft.credentialAction === "inherit" || draft.credentialAction === "none") {
      update.apiKeyMode = draft.credentialAction;
    }
  }

  if ("model" in stage && draft.model.trim() !== (value.model ?? "")) {
    update.model = draft.model.trim();
  }

  return update;
}

const requestStatus = (error: unknown) => (error as RequestError | null)?.status;

function errorMessage(error: unknown, fallback: TranslationKey, ...secrets: (string | null | undefined)[]): string {
  if (!(error instanceof Error) || !error.message) return fallback;
  return secrets.some((secret) => secret && error.message.includes(secret)) ? fallback : error.message;
}

function ProcessingStageForm({
  stage,
  value,
  provider,
  draft,
  state,
  locked,
  readOnly,
  onChange,
  onSave,
}: {
  stage: StageDefinition;
  value: ProcessingStageSettings;
  provider?: SttProvider;
  draft: Draft;
  state: SaveState | null;
  locked: boolean;
  readOnly: boolean;
  onChange: (draft: Draft) => void;
  onSave: (update: ProcessingStageSettingsUpdate) => void;
}) {
  const { t } = useI18n();
  const id = `processing-${stage.name}`;
  const presentations = stage.name === "presentations";
  const managedStt = stage.name === "stt" && (provider === "gcp" || provider === "vertex");
  const externalRedaction = stage.name === "redaction" && isExternalRedaction(draft, value);
  const gliner = externalRedaction && redactionEngine(draft, value) === "gliner";
  const hybrid = externalRedaction && redactionEngine(draft, value) === "hybrid";
  const batchOverride = externalRedaction && !gliner && !hybrid &&
    (value.defaultEngine === "gliner" || value.defaultEngine === "hybrid");
  const supportsLogin = externalRedaction || stage.name === "diarization" || (stage.name === "stt" && provider === "custom");
  const endpoint = draft.url.trim() || (batchOverride ? null : value.defaultUrl);
  const clearingPresentationUrl = presentations && Boolean(value.url) && !draft.url.trim();
  const address = (supportsLogin || presentations) && endpoint ? endpointAddress(endpoint) : null;
  const validation = batchOverride && (!endpoint || endpoint === value.defaultUrl)
    ? "Enter a separate URL for batch redaction."
    : presentations && draft.credentialAction === "replace" && (!endpoint || clearingPresentationUrl)
      ? "Enter an endpoint URL before setting a presentation API key."
      : supportsLogin || presentations ? endpointValidation(draft, endpoint, address, gliner || hybrid) : null;
  const needsLogin = draft.credentialAction === "basic" &&
    (!supportsLogin || !draft.username.trim() || !draft.password.trim());
  const showEndpoint = !managedStt && (stage.name !== "redaction" || externalRedaction);
  const needsKey = showEndpoint && draft.credentialAction === "replace" && !draft.key.trim();
  const missingRedactionUrl = externalRedaction && !endpoint;
  const hasChangedEndpoint = (draft.url.trim() || value.defaultUrl) !== (value.url || value.defaultUrl);
  const update = createUpdate(stage, draft, value);
  const modified = Object.keys(update).length > 0;
  const canSave = !locked && !managedStt && !needsKey && !needsLogin && !validation && !missingRedactionUrl && modified;
  const keyStatus = value.apiKeyDisabled
    ? "API key disabled"
    : value.apiKeyConfigured
      ? "Company API key configured"
      : value.hasApiKey
        ? "Deployment API key in use"
        : "No API key";
  const credentialStatus = presentations && !value.url && !value.apiKeyConfigured && !value.apiKeyDisabled
    ? "Uses analysis authentication"
    : supportsLogin && value.authType === "basic"
      ? value.apiKeyConfigured ? "Company login configured" : "Deployment login in use"
      : supportsLogin && !value.hasApiKey ? "No authentication" : keyStatus;
  const change = (next: Partial<Draft>) => onChange({ ...draft, ...next });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave) {
      onSave(update);
    }
  };

  return (
    <form className="processing-stage" aria-labelledby={`${id}-heading`} onSubmit={submit}>
      <header className="processing-stage-heading">
        <h2 id={`${id}-heading`}>{t(stage.title)}</h2>
        {presentations && <span className="processing-stage-provider">
          {t(value.inheritsAnalysis ? "Using analysis settings" : "Presentation override")}
        </span>}
        {stage.name === "stt" && provider ? (
          <span className="processing-stage-provider">{t(sttProviderLabels[provider])}</span>
        ) : null}
      </header>

      {presentations && <p className="processing-stage-help">
        {t("Applies to AI drafts and commentary, including scheduled presentations.")}
        {!readOnly && <> {t("Change only the model ID to keep the current provider and credentials. Enter a separate endpoint to switch providers.")}</>}
      </p>}
      {stage.name === "analysis" && value.defaultModel && <p className="processing-stage-help">
        {t("This model also generates dashboard summaries. The default is {{model}}.", { model: value.defaultModel })}
      </p>}

      {managedStt ? (
        <p className="processing-stage-help">
          {t("Google Cloud uses its configured endpoint and service credentials.")}
        </p>
      ) : (
        <>
          <div className="stt-settings-form">
            {stage.name === "redaction" ? (
              <label className="stt-settings-field" htmlFor={`${id}-engine`}>
                {t("Redaction engine")}
                <select
                  id={`${id}-engine`}
                  value={draft.engine}
                  disabled={locked}
                  onChange={(event) => change({
                    engine: event.target.value as Draft["engine"],
                    credentialAction: "keep",
                    key: "",
                    username: "",
                    password: "",
                  })}
                >
                  <option value="">
                    {t("Use deployment default")} ({t(engineLabels[normalizeEngine(value.defaultEngine) ?? "none"])})
                  </option>
                  <option value="none">{t(engineLabels.none)}</option>
                  <option value="hybrid">{t(engineLabels.hybrid)}</option>
                  <option value="gliner">{t(engineLabels.gliner)}</option>
                  <option value="external">{t(engineLabels.external)}</option>
                </select>
              </label>
            ) : null}

            {showEndpoint ? (
              <>
                <label className="stt-settings-field" htmlFor={`${id}-url`}>
                  {t("Endpoint URL")}
                  <input
                    id={`${id}-url`}
                    value={draft.url}
                    type="url"
                    dir="ltr"
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={batchOverride ? t("Full endpoint URL") : value.defaultUrl ??
                      t(presentations ? "Use analysis endpoint" : "Full endpoint URL")}
                    maxLength={2048}
                    disabled={locked}
                    required={missingRedactionUrl}
                    onChange={(event) => change({ url: event.target.value })}
                  />
                </label>
                {supportsLogin ? (
                  <div className="processing-port">
                    <label className="stt-settings-field" htmlFor={`${id}-port`}>
                      {t("Port")}
                      <input
                        id={`${id}-port`}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={5}
                        autoComplete="off"
                        dir="ltr"
                        disabled={locked || !address}
                        value={address?.port ?? ""}
                        placeholder={address && !address.https ? "80" : "443"}
                        aria-describedby={`${id}-port-help`}
                        onChange={(event) => {
                          const port = event.target.value;
                          if (address && /^\d*$/.test(port)) {
                            change({ url: address.origin + (port ? `:${port}` : "") + address.path });
                          }
                        }}
                      />
                    </label>
                    <p className="processing-stage-help" id={`${id}-port-help`}>
                      {hybrid ? t("GLiNER masks first. Qwen checks the remaining text via paid OpenRouter. Missed personal data can reach the provider.") : gliner
                        ? t("GLiNER uses /redact with a default threshold of 0.5. For text containing Armenian letters, the threshold for person names is 0.2.")
                        : t("Enter a public HTTPS URL. Leave the port blank for HTTPS port 443.")}
                    </p>
                  </div>
                ) : null}
                {supportsLogin && hasChangedEndpoint && value.hasApiKey && draft.credentialAction === "keep" ? (
                  <p className="processing-stage-help" role="status">
                    {t("Changing the URL or port removes the current credentials. Enter new ones if required.")}
                  </p>
                ) : !supportsLogin && hasChangedEndpoint && value.apiKeyConfigured && draft.credentialAction === "keep" ? (
                  <p className="processing-stage-help">
                    {t(clearingPresentationUrl
                      ? "Changing the URL or port removes the current credentials. Enter new ones if required."
                      : "Changing the endpoint clears the saved API key. You can supply a replacement in the same save.")}
                  </p>
                ) : null}

                {"model" in stage ? (
                  <label className="stt-settings-field" htmlFor={`${id}-model`}>
                    {t("Model ID")}
                    <input
                      id={`${id}-model`}
                      value={draft.model}
                      dir="ltr"
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={value.defaultModel ?? t(presentations ? "Use analysis model" : "Use deployment default")}
                      maxLength={200}
                      disabled={locked}
                      onChange={(event) => change({ model: event.target.value })}
                    />
                  </label>
                ) : null}

                <div className="stt-settings-field">
                  <label htmlFor={`${id}-credential`}>{t(supportsLogin ? "Authentication" : "API key")}</label>
                  <select
                    id={`${id}-credential`}
                    value={draft.credentialAction}
                    disabled={locked}
                    aria-describedby={`${id}-credential-status`}
                    onChange={(event) => change({
                      credentialAction: event.target.value as CredentialAction,
                      key: "",
                      username: "",
                      password: "",
                    })}
                  >
                    <option value="keep">{t("Keep current setting")}</option>
                    {supportsLogin ? <option value="basic">{t("Username and password (Basic)")}</option> : null}
                    <option value="replace">{t(supportsLogin ? "API key (Bearer)" : "Set a new API key")}</option>
                    <option value="inherit">{t(presentations ? "Use inherited credentials" : "Use deployment default")}</option>
                    <option value="none">{t(supportsLogin ? "No authentication" : "Send requests without an API key")}</option>
                  </select>
                  <small id={`${id}-credential-status`}>{t(credentialStatus)}</small>
                </div>

                {supportsLogin && draft.credentialAction === "basic" ? (
                  <>
                    <label className="stt-settings-field" htmlFor={`${id}-username`}>
                      {t("Username")}
                      <input
                        id={`${id}-username`}
                        type="text"
                        dir="ltr"
                        spellCheck={false}
                        autoComplete="off"
                        value={draft.username}
                        maxLength={256}
                        disabled={locked}
                        required
                        onChange={(event) => change({ username: event.target.value })}
                      />
                    </label>
                    <label className="stt-settings-field" htmlFor={`${id}-password`}>
                      {t("Password")}
                      <input
                        id={`${id}-password`}
                        type="password"
                        dir="ltr"
                        value={draft.password}
                        autoComplete="new-password"
                        maxLength={4096}
                        disabled={locked}
                        required
                        onChange={(event) => change({ password: event.target.value })}
                      />
                    </label>
                  </>
                ) : null}

                {draft.credentialAction === "replace" ? (
                  <label className="stt-settings-field" htmlFor={`${id}-key`}>
                    {t("New API key")}
                    <input
                      id={`${id}-key`}
                      type="password"
                      dir="ltr"
                      value={draft.key}
                      autoComplete="new-password"
                      maxLength={4096}
                      disabled={locked}
                      required
                      onChange={(event) => change({ key: event.target.value })}
                    />
                  </label>
                ) : null}
              </>
            ) : null}
          </div>

          {validation ? <div className="form-message error-message" role="alert">{t(validation)}</div> : null}
          {presentations && !value.inheritsAnalysis && draft.credentialAction === "inherit" &&
            !draft.url.trim() && !draft.model.trim() && <p className="processing-stage-help" role="status">
              {t("Save to remove the presentation override and use the analysis endpoint, model and credentials.")}
            </p>}
          {state?.error && !state.conflict ? (
            <div className="form-message error-message" role="alert">{t(state.error as TranslationKey)}</div>
          ) : null}
          {state?.success ? (
            <div className="form-message success-message" role="status">{t("Settings saved.")}</div>
          ) : null}

          {!readOnly && <div className="processing-stage-actions">
            {presentations && !value.inheritsAnalysis && <button
              className="secondary-button"
              type="button"
              disabled={locked}
              onClick={() => change({ url: "", model: "", credentialAction: "inherit", key: "" })}
            >
              {t("Use analysis settings")}
            </button>}
            <button
              className="secondary-button"
              type="button"
              disabled={locked || (!modified && draft.credentialAction === "keep")}
              onClick={() => onChange(createDraft(value))}
            >
              {t("Reset")}
            </button>
            <button type="submit" disabled={!canSave}>
              {t(state?.pending ? "Saving." : "Save settings")}
            </button>
          </div>}
        </>
      )}
    </form>
  );
}

export function ProcessingSettingsPage({ settings, sttSettings, onUnauthorized }: Props) {
  const { t, locale } = useI18n();
  const mail = smtpMessages(locale);
  const sms = smsProviderMessages(locale);
  const notification = notificationMessages(locale);
  const { baseUrl, companyId, accessToken } = settings;
  const stageGrants = stages.map(({ name }) => permits(settings, stageKey(name), "write")
    ? "w" : permits(settings, stageKey(name)) ? "r" : "").join(",");
  const canRead = stages.some(({ name }) => permits(settings, stageKey(name)));
  const canReadSmtp = permits(settings, "smtpSettings");
  const canReadSms = permits(settings, "smsSettings");
  const [section, setSection] = useState(() => window.location.hash);
  const [start, setStart] = useState<string>();
  const guard = useRef<((leave: () => void) => void) | null>(null);
  const showPush = canReadSms && section === "#push";
  const showCustom = canReadSms && section === "#custom-apis";
  const showSms = canReadSms && !showPush && !showCustom && (section === "#sms" || (!canRead && !canReadSmtp));
  const showNotifications = showSms || showPush || showCustom;
  const showSmtp = !showNotifications && canReadSmtp && (section === "#smtp" || !canRead);
  useEffect(() => {
    const sync = () => setSection(window.location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function selectSection(hash: "" | "#smtp" | "#sms" | "#push" | "#custom-apis", profile?: string) {
    if (hash === section) return;
    const enter = () => {
      setStart(profile);
      navigate(hash);
    };
    if (guard.current) guard.current(enter);
    else enter();
  }
  function navigate(hash: string) {
    setSection(hash);
    const { pathname, search } = window.location;
    if (pathname.replace(/\/$/, "") === "/admin/processing-settings") {
      window.history.replaceState(window.history.state, "", pathname + search + hash);
    }
  }
  const [reload, setReload] = useState(0);
  const apiSettings = useMemo<AppSettings>(
    () => ({ baseUrl, companyId, accessToken, apiToken: "" }),
    [baseUrl, companyId, accessToken, stageGrants],
  );
  const scope = useMemo<RequestScope>(() => ({ settings: apiSettings, reload }), [apiSettings, reload]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const saveInFlight = useRef<AbortController | null>(null);
  const [data, setData] = useState<LoadedState | null>(null);
  const [saveResult, setSaveState] = useState<SaveState | null>(null);
  const saveState = saveResult?.scope === scope ? saveResult : null;
  const loaded = data?.scope === scope ? data : null;
  const { value: processingSettings, drafts } = loaded ?? {};

  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    const isCurrent = () => currentScope.current === scope && !controller.signal.aborted;

    void fetchCompanyProcessingSettings(scope.settings, undefined, controller.signal).then(
      (value) => {
        if (!isCurrent()) return;
        if (String(value.companyId) !== scope.settings.companyId) {
          setData({ scope, value: null, error: "Unable to load processing settings." });
          return;
        }
        setData((previous) => {
          const drafts = createDrafts(value);
          if (previous?.scope.settings === scope.settings && previous.value && previous.drafts) {
            // Keep edits where the saved stage still matches the draft's starting values.
            for (const { name } of stages) {
              if (name === "stt" && previous.value.sttProvider !== value.sttProvider) continue;
              const previousStage = previous.value[name];
              const currentStage = value[name];
              if (!currentStage || !previousStage) continue;
              const stageUnchanged = (Object.keys(previousStage) as (keyof ProcessingStageSettings)[])
                .every((key) => previousStage[key] === currentStage[key]);
              if (stageUnchanged) drafts[name] = previous.drafts[name];
            }
          }
          return { scope, value, drafts };
        });
      },
      (error: unknown) => {
        if (!isCurrent()) return;
        const status = requestStatus(error);
        if (status === 401) unauthorized.current?.();
        setData({
          scope,
          value: null,
          forbidden: status === 403,
          error: status === 403
            ? "Permission denied"
            : errorMessage(error, "Unable to load processing settings."),
        });
      },
    );

    return () => {
      controller.abort();
      saveInFlight.current?.abort();
      saveInFlight.current = null;
    };
  }, [scope, canRead]);

  async function save(stage: ProcessingStageName, update: ProcessingStageSettingsUpdate) {
    if (!permits(settings, stageKey(stage), "write") || !loaded?.value?.[stage] ||
      !loaded.drafts || saveState?.conflict || saveInFlight.current || sttSettings.saving) return;
    const controller = new AbortController();
    saveInFlight.current = controller;
    const isCurrent = () => currentScope.current === scope && !controller.signal.aborted;
    setSaveState({ scope, stage, pending: true });

    try {
      const value = await updateCompanyProcessingSettings(scope.settings, {
        version: loaded.value.version,
        ...(stage === "stt" ? { sttProvider: loaded.value.sttProvider } : {}),
        [stage]: update,
      }, controller.signal);
      if (!isCurrent()) return;

      const saved = value[stage];
      if (String(value.companyId) !== scope.settings.companyId || !saved) {
        setSaveState({ scope, stage, error: "Unable to save processing settings." });
        return;
      }
      const providerChanged = value.sttProvider !== loaded.value.sttProvider;
      const nextDrafts: Drafts = {
        ...loaded.drafts,
        ...(providerChanged && value.stt ? { stt: createDraft(value.stt) } : {}),
        [stage]: createDraft(saved),
      };
      const presentation = nextDrafts.presentations;
      // A pending key belongs to the endpoint shown when it was entered.
      if (presentation?.credentialAction === "replace" && !presentation.url.trim() &&
        loaded.value.presentations?.defaultUrl !== value.presentations?.defaultUrl) {
        nextDrafts.presentations = { ...presentation, key: "" };
      }
      setData({ scope, value, drafts: nextDrafts });
      setSaveState({ scope, stage, success: true });
    } catch (error) {
      if (!isCurrent()) return;
      const status = requestStatus(error);
      if (status === 401) unauthorized.current?.();
      if (status === 403) {
        setData({ scope, value: null, forbidden: true, error: "Permission denied" });
      }
      setSaveState({
        scope,
        stage,
        conflict: status === 409,
        error: errorMessage(error, "Unable to save processing settings.", update.apiKey, update.password, update.username),
      });
    } finally {
      if (saveInFlight.current === controller) saveInFlight.current = null;
    }
  }

  const reloadSettings = () => {
    setSaveState(null);
    setData(null);
    setReload((previous) => previous + 1);
  };

  const saveSttSettings = async (update: CompanySttSettingsUpdate) => {
    if (!permits(settings, stageKey("stt"), "write") || saveInFlight.current) return;
    await sttSettings.save(update);
    if (currentScope.current !== scope) return;
    setSaveState(null);
    setReload((previous) => previous + 1);
  };

  const renderStage = (stage: StageDefinition, provider?: SttProvider) => {
    const value = processingSettings?.[stage.name];
    const draft = drafts?.[stage.name];
    if (!value || !draft || !permits(settings, stageKey(stage.name))) return null;
    const readOnly = !permits(settings, stageKey(stage.name), "write");
    return (
      <ProcessingStageForm
        key={stage.name}
        stage={stage}
        value={value}
        provider={provider ?? processingSettings?.sttProvider}
        draft={draft}
        state={saveState?.stage === stage.name ? saveState : null}
        readOnly={readOnly}
        locked={Boolean(readOnly || sttSettings.saving || saveState?.pending || saveState?.conflict)}
        onChange={(draft) => {
          setData((previous) => previous?.scope === scope && previous.drafts ? {
            ...previous,
            drafts: { ...previous.drafts, [stage.name]: draft },
          } : previous);
          if (saveState?.stage === stage.name) setSaveState(null);
        }}
        onSave={(update) => void save(stage.name, update)}
      />
    );
  };

  if (!canRead && !canReadSmtp && !canReadSms) return <p role="alert">{t("Permission denied")}</p>;

  return (
    <section className="panel processing-settings-page">
      <header className="section-heading" data-i18n-skip="true">
        <h1>{showPush ? notification("pushTab") : showCustom ? notification("tab") :
          showSms ? sms("tab") : showSmtp ? mail("title") : t("Processing Settings")}</h1>
        <p>{showPush ? notification("pushIntro") : showCustom ? notification("intro") :
          showSms ? sms("intro") : showSmtp ? mail("intro") : t("Configure the endpoints, models, and credentials for calls and presentations.")}</p>
      </header>

      {(canReadSms || (canRead && canReadSmtp)) &&
      <div className="smtp-settings-nav" role="group" aria-label={mail("tabs")} data-i18n-skip="true">
        {canRead && <button type="button" aria-pressed={!showSmtp && !showNotifications} onClick={() => selectSection("")}>{mail("processing")}</button>}
        {canReadSmtp && <button type="button" aria-pressed={showSmtp} onClick={() => selectSection("#smtp")}>{mail("tab")}</button>}
        {canReadSms && <button type="button" aria-pressed={showSms} onClick={() => selectSection("#sms")}>{sms("tab")}</button>}
        {canReadSms && <button type="button" aria-pressed={showPush} onClick={() => selectSection("#push")}>{notification("pushTab")}</button>}
        {canReadSms && <button type="button" aria-pressed={showCustom} onClick={() => selectSection("#custom-apis")}>{notification("tab")}</button>}
      </div>}
      {showSmtp && <SmtpSettingsPanel settings={settings} onUnauthorized={onUnauthorized} />}
      {showSms && <SmsProvidersPanel settings={settings} onUnauthorized={onUnauthorized} />}
      {(showPush || showCustom) && <CustomNotificationPanel settings={settings} onUnauthorized={onUnauthorized}
        guard={guard} start={start} pushOnly={showPush} openPush={id => selectSection("#custom-apis", id)}/>}
      {canRead && <div hidden={showSmtp || showNotifications}>
      {!loaded ? (
        <p role="status">{t("Loading processing settings.")}</p>
      ) : null}
      {loaded?.error ? (
        <div className="form-message error-message" role="alert">{t(loaded.error as TranslationKey)}</div>
      ) : null}
      {saveState?.conflict ? (
        <div className="form-message error-message" role="alert">
          {t("Settings changed elsewhere. Reload the latest settings and reapply unsaved edits.")}
        </div>
      ) : null}
      {(loaded?.error && !loaded.forbidden) || saveState?.conflict ? (
        <button className="secondary-button" type="button" disabled={sttSettings.saving} onClick={reloadSettings}>
          {t("Reload settings")}
        </button>
      ) : null}

      {processingSettings ? (
        <p className="processing-stage-help">
          {t("Enter full endpoint URLs. Leave URL and model fields blank to use the defaults shown.")}
        </p>
      ) : null}

      <div className="processing-settings-grid">
        {permits(settings, stageKey("stt")) && !loaded?.forbidden && !sttSettings.forbidden && <SttSettingsPage
          key={`${baseUrl}/${companyId}/${accessToken}/${stageGrants}`}
          companyId={companyId}
          isAdministrator
          readOnly={!permits(settings, stageKey("stt"), "write")}
          value={sttSettings.value}
          loading={sttSettings.loading}
          saving={sttSettings.saving}
          locked={Boolean(saveState?.pending)}
          errorMessage={sttSettings.errorMessage}
          successMessage={sttSettings.successMessage}
          modelChanged={sttSettings.modelChanged}
          onSave={saveSttSettings}
          renderEndpoint={(provider) => renderStage(sttStage,
            provider === "vertex" || sttSettings.value?.provider === "vertex" ? "vertex" : undefined)}
        />}
        {otherStages.map((stage) => renderStage(stage))}
      </div>
      </div>}
    </section>
  );
}

