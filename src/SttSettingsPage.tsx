import { FormEvent, useState, type ReactNode } from "react";
import { useI18n, type TranslationKey } from "./i18n";
import {
  isRetiredVertexModel, normalizeVertexModelId, sttProviderLabels, vertexFlashModel, vertexModelLabel, vertexRetiredModel,
} from "./sttProvider";
import type { CompanySttSettings, CompanySttSettingsUpdate, SttProvider, SttEngine, SttDecoder } from "./types";

type SttSettingsPageProps = {
  companyId: string;
  isAdministrator: boolean;
  value: CompanySttSettings | null;
  loading: boolean;
  saving: boolean;
  locked?: boolean;
  readOnly?: boolean;
  errorMessage: string;
  successMessage: string;
  modelChanged?: boolean;
  onSave: (update: CompanySttSettingsUpdate) => Promise<void>;
  renderEndpoint?: (selectedProvider: SttProvider | null) => ReactNode;
};

const languageOptions = [
  { value: "auto", label: "Automatic / multilingual (recommended)" },
  { value: "hy", label: "Armenian" },
  { value: "ru", label: "Russian" },
  { value: "en", label: "English" },
] as const;

const tinyLanguages = [
  ...languageOptions,
  { value: "ka", label: "Georgian" },
  { value: "uk", label: "Ukrainian" },
] as const;

const supportsNlm = (language: string) => language === "auto" || language === "hy" || language.startsWith("hy-");

const modelOptions = {
  gcp: ["chirp_3", "chirp_2", "chirp", "long", "short", "telephony", "telephony_short"],
  openai: [
    "gpt-transcribe",
    "gpt-4o-transcribe",
    "gpt-4o-mini-transcribe",
    "gpt-4o-mini-transcribe-2025-12-15",
    "gpt-4o-transcribe-diarize",
    "whisper-1",
  ],
  vertex: [vertexFlashModel, vertexRetiredModel],
};

const createDraft = (value: CompanySttSettings | null): CompanySttSettingsUpdate => ({
  provider: value?.provider ?? "custom",
  model: value?.model ?? null,
  engine: value?.engine ?? "default",
  decoder: value?.decoder ?? "greedy",
  defaultLanguage: value?.defaultLanguage?.trim() || "auto",
  enableAudioEnhancement: value?.enableAudioEnhancement ?? true,
});

export function SttSettingsPage({
  companyId,
  isAdministrator,
  value,
  loading,
  saving,
  locked = false,
  readOnly = false,
  errorMessage,
  successMessage,
  modelChanged,
  onSave,
  renderEndpoint,
}: SttSettingsPageProps) {
  const { t } = useI18n();
  const currentValue = value && String(value.companyId) === companyId ? value : null;
  const persisted = createDraft(currentValue);
  const [draftState, setDraftState] = useState(() => ({ companyId, value: currentValue, draft: persisted }));
  if (draftState.companyId !== companyId || draftState.value !== currentValue) {
    // Reset before rendering the settings for a new company or server response.
    setDraftState({ companyId, value: currentValue, draft: persisted });
  }
  const { draft } = draftState;
  const isDirty = (Object.keys(persisted) as (keyof CompanySttSettingsUpdate)[])
    .some((key) => draft[key] !== persisted[key]);
  const { provider, model, defaultLanguage, enableAudioEnhancement } = draft;
  const providerModels = provider === "custom" ? [] : modelOptions[provider];
  const vertexModelId = provider === "vertex" ? normalizeVertexModelId(model) : null;
  const selectedModel = provider === "vertex"
    ? providerModels.find((choice) => normalizeVertexModelId(choice) === vertexModelId) ?? model
    : model;
  const showRetiredModelGuidance = provider === "vertex" && isRetiredVertexModel(model);
  const engine = provider === "custom" ? draft.engine : undefined;
  const languages = engine === "tinyasr" ? tinyLanguages : languageOptions;
  const hasUnlistedLanguage = !languages.some((option) => option.value === defaultLanguage);
  const invalidLanguage = engine === "tinyasr" && hasUnlistedLanguage && !defaultLanguage.startsWith("hy-");
  const invalidModel = provider === "custom" && model !== null &&
    !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/.test(model);
  const disabled = loading || saving || locked || readOnly || !currentValue;
  const update = (change: Partial<CompanySttSettingsUpdate>) =>
    setDraftState((previous) => ({ ...previous, draft: { ...previous.draft, ...change } }));

  if (!isAdministrator) {
    return (
      <>
        <section className="processing-stage permission-denied" role="alert">
          <h2>{t("Permission denied")}</h2>
          <p>{t((errorMessage || "Administrator access is required to view or edit speech-to-text settings.") as TranslationKey)}</p>
        </section>
        {renderEndpoint?.(null)}
      </>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || !isDirty || invalidModel || invalidLanguage || !defaultLanguage.trim()) return;

    try {
      await onSave({
        provider,
        model: provider === "vertex" && selectedModel === vertexFlashModel ? vertexFlashModel : model,
        defaultLanguage: defaultLanguage.trim(),
        enableAudioEnhancement,
        ...(engine && (engine !== "default" || engine !== persisted.engine) ? { engine } : {}),
        ...(engine === "tensorrt" ? { decoder: draft.decoder } : {}),
      });
      // The returned API value, supplied by the parent, resets the draft.
    } catch {
      // Keep unsaved values; the parent exposes the API error in the form state.
    }
  };

  const settingsSection = (
    <section className="processing-stage" aria-labelledby="stt-settings-heading" aria-busy={loading || saving}>
      <header className="processing-stage-heading">
        <h2 id="stt-settings-heading">{t("STT Settings")}</h2>
      </header>
      <p className="processing-stage-help">{t("Choose how new audio is transcribed and prepared for analysis.")}</p>

      {loading && !currentValue ? (
        <div className="empty-state" aria-live="polite">
          <h3>{t("Loading STT settings")}</h3>
          <p>{t("Fetching your company transcription defaults.")}</p>
        </div>
      ) : (
        <form className="stt-settings-form" onSubmit={submit} noValidate>
          <label className="stt-settings-field" htmlFor="stt-provider">
            <span>{t("Transcription provider")}</span>
            <select
              id="stt-provider"
              aria-label={t("Transcription provider")}
              value={provider}
              disabled={disabled}
              onChange={(event) => update({ provider: event.target.value as SttProvider, model: null })}
              aria-describedby="stt-provider-help"
            >
              {Object.entries(sttProviderLabels).map(([value, label]) => (
                <option key={value} value={value}>{t(label)}</option>
              ))}
            </select>
            <small id="stt-provider-help">
              {t(provider === "vertex"
                ? "Uses Google Cloud Vertex AI. New uploaded recordings and imported calls use this selection."
                : "This selection applies to new uploaded recordings and imported calls.")}
            </small>
          </label>

          <div className="stt-settings-field">
            <label htmlFor="stt-model">{t("Transcription model")}</label>
            {provider === "custom" ? (
              <input
                id="stt-model"
                type="text"
                value={model ?? ""}
                maxLength={64}
                placeholder={t("Use provider default")}
                disabled={disabled}
                aria-invalid={invalidModel}
                aria-describedby={`stt-model-help${invalidModel ? " stt-model-error" : ""}`}
                onChange={(event) => update({ model: event.target.value || null })}
              />
            ) : (
              <select
                id="stt-model"
                value={selectedModel ?? ""}
                disabled={disabled}
                aria-describedby={showRetiredModelGuidance ? "stt-retired-model-help" : undefined}
                onChange={(event) => update({ model: event.target.value || null })}
              >
                <option value="">{t("Use provider default")}</option>
                {selectedModel && !providerModels.includes(selectedModel) ? (
                  <option value={selectedModel}>{t("{{model}} (current)", { model: selectedModel })}</option>
                ) : null}
                {providerModels.map((choice) => {
                  const vertexLabel = provider === "vertex" ? vertexModelLabel(choice) : null;
                  const label = vertexLabel ? t(vertexLabel) : provider === "openai"
                    ? t(choice === "gpt-transcribe" ? "{{model}} (recommended)" : "{{model}} (legacy)", { model: choice }) : choice;
                  return <option key={choice} value={choice}>{label}</option>;
                })}
              </select>
            )}
            {showRetiredModelGuidance ? (
              <small id="stt-retired-model-help">
                {t("Google retired this model on Vertex AI. Select Gemini 3.8 Flash for new transcriptions.")}
              </small>
            ) : null}
            {provider === "custom" ? (
              <small id="stt-model-help">
                {t("Optional. Leave blank to use the provider default. Up to 64 letters, digits, ., _, /, or -; start with a letter or digit.")}
              </small>
            ) : null}
            {invalidModel ? (
              <div id="stt-model-error" className="form-message error-message" role="alert">
                {t("Enter a model of up to 64 letters, digits, ., _, /, or -, starting with a letter or digit.")}
              </div>
            ) : null}
          </div>

          {provider === "custom" && (
            <div className="stt-settings-field">
              <label htmlFor="stt-engine">{t("Transcription engine")}</label>
              <select id="stt-engine" value={engine} disabled={disabled} aria-describedby="stt-engine-help"
                onChange={(event) => update({ engine: event.target.value as SttEngine, decoder: "greedy" })}>
                <option value="default">{t("Default")}</option>
                <option value="tinyasr">TinyASR</option>
                <option value="tensorrt">TensorRT</option>
              </select>
              <small id="stt-engine-help">
                {t(engine === "tinyasr" ? "TinyASR returns word timings and skips audio enhancement."
                  : engine === "tensorrt" ? "TensorRT returns punctuated text without word timings or speaker labels."
                  : "The default engine uses the Armenian language hint for automatic mode.")}
              </small>
            </div>
          )}
          {engine === "tensorrt" && (
            <div className="stt-settings-field">
              <label htmlFor="stt-decoder">{t("Decoder")}</label>
              <select id="stt-decoder" value={draft.decoder} disabled={disabled} aria-describedby="stt-decoder-help"
                onChange={(event) => update({ decoder: event.target.value as SttDecoder })}>
                <option value="greedy">{t("Greedy (default)")}</option>
                <option value="beam4">Beam 4</option>
                <option value="beam4_nlm" disabled={!supportsNlm(defaultLanguage)}>Beam 4 + NLM</option>
                <option value="beam8_nlm" disabled={!supportsNlm(defaultLanguage)}>Beam 8 + NLM</option>
              </select>
              <small id="stt-decoder-help">{t("Armenian NLM requires Armenian or automatic language detection.")}</small>
            </div>
          )}

          <label className="stt-settings-field" htmlFor="stt-default-language">
            <span>{t("Default transcription language")}</span>
            <select
              id="stt-default-language"
              aria-label={t("Default transcription language")}
              value={defaultLanguage}
              disabled={disabled}
              onChange={(event) => update({
                defaultLanguage: event.target.value,
                decoder: draft.decoder?.endsWith("_nlm") && !supportsNlm(event.target.value) ? "greedy" : draft.decoder,
              })}
            >
              {hasUnlistedLanguage ? (
                <option value={defaultLanguage}>{t("{{language}} (current)", { language: defaultLanguage.toUpperCase() })}</option>
              ) : null}
              {languages.map((option) => (
                <option key={option.value} value={option.value}>{t(option.label)}</option>
              ))}
            </select>
            <small>
              {t("Automatic mode supports multilingual calls. A language chosen on an individual upload can override this default.")}
            </small>
          </label>

          {invalidLanguage && <div role="alert" className="form-message error-message">
            {t("Select a supported language or automatic detection for TinyASR.")}
          </div>}
          {engine !== "tinyasr" && <div className="stt-enhancement-setting">
            <div>
              <label htmlFor="stt-audio-enhancement">{t("Automatic audio enhancement")}</label>
              <small>
                {t("Applies to the custom STT service. When enabled, poor-quality audio can be enhanced automatically. When disabled, the original audio is always used.")}
              </small>
            </div>
            <label className="switch-control">
              <input
                id="stt-audio-enhancement"
                type="checkbox"
                role="switch"
                aria-label={t("Automatic audio enhancement")}
                checked={enableAudioEnhancement}
                disabled={disabled}
                onChange={(event) => update({ enableAudioEnhancement: event.target.checked })}
              />
              <span aria-hidden="true" />
              <span className="sr-only">{t(enableAudioEnhancement ? "Enabled" : "Disabled")}</span>
            </label>
          </div>}

          {loading ? <p className="stt-settings-status">{t("Refreshing settings…")}</p> : null}
          {isDirty ? <p className="stt-settings-status" role="status">{t("Unsaved changes")}</p> : null}
          {errorMessage ? (
            <div className="form-message error-message" role="alert">{t(errorMessage as TranslationKey)}</div>
          ) : null}
          {successMessage && !isDirty ? (
            <div className="form-message success-message" role="status">
              <span>{t(successMessage as TranslationKey)}</span>
              {modelChanged ? <><br /><span>{t("Previously uploaded recordings keep their original model. Upload them again to use the new model.")}</span></> : null}
            </div>
          ) : null}

          {!readOnly && <div className="processing-stage-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={!isDirty || disabled}
              onClick={() => update(persisted)}
            >
              {t("Reset")}
            </button>
            <button type="submit" disabled={!isDirty || disabled || invalidModel || invalidLanguage}>
              {t(saving ? "Saving…" : "Save STT settings")}
            </button>
          </div>}
          <small className="stt-settings-company-id">{t("Company {{companyId}}", { companyId })}</small>
        </form>
      )}
    </section>
  );

  return <>{settingsSection}{renderEndpoint?.(currentValue ? provider : null)}</>;
}
