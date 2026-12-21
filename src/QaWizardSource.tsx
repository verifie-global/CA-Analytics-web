import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { extractWizardScript, generateWizardDraft, getWizardGenerator } from "./qaWizardApi";
import {
  importProfile,
  template,
  toDraft,
  type WizardDraft,
  type WizardSnapshot,
} from "./qaWizardProfile";
import type { AppSettings } from "./types";

type Method = "scripts" | "template" | "import" | "edit";
type Generator = Awaited<ReturnType<typeof getWizardGenerator>>;
type Props = {
  settings: AppSettings;
  company: { id: number; name: string };
  snapshot: WizardSnapshot;
  onDraft: (draft: WizardDraft, editCurrent: boolean) => void;
  onDirty: () => void;
  onResume?: () => void;
};

const maxFileSize = 5 * 1024 * 1024;
const maxScripts = 12;
const maxCharacters = 60_000;

export function QaWizardSource({ settings, company, snapshot, onDraft, onDirty, onResume }: Props) {
  const { t, formatNumber } = useI18n();
  const [choice, setChoice] = useState<Method>();
  const [name, setName] = useState<string>();
  const [scripts, setScripts] = useState([""]);
  const [language, setLanguage] = useState("hy");
  const [instructions, setInstructions] = useState("");
  const [imported, setImported] = useState<WizardDraft | null>(null);
  const [generator, setGenerator] = useState<Generator | null>();
  const [retry, setRetry] = useState(0);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    getWizardGenerator(settings, company.id).catch(() => null).then((result) => {
      if (!cancelled) setGenerator(result);
    });
    return () => { cancelled = true; };
  }, [settings, company.id, retry]);

  const method = choice ?? (generator === undefined || generator?.available ? "scripts" : "template");
  const defaultName = `${company.name} QA`.slice(0, 200);
  const profileName = name ?? (method === "template" ? defaultName : "");
  const total = scripts.join("").length;
  const resume = !changed && onResume;
  const canGenerate = generator?.available && total <= maxCharacters && scripts.some(s => s.trim());

  function markChanged() {
    // Preserve the user's starting point if the model lookup finishes during editing.
    setChoice(method);
    setChanged(true);
    setError("");
    onDirty();
  }

  function refreshGenerator() {
    setChoice("scripts");
    setGenerator(undefined);
    setRetry(n => n + 1);
  }

  async function run(action: () => Promise<void>, status = "") {
    if (busy) return;
    setBusy(status);
    setError("");
    try {
      await action();
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : t("Please try again."));
    } finally {
      if (mounted.current) setBusy("");
    }
  }

  function readFiles(input: HTMLInputElement) {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (!files.length) return;
    void run(async () => {
      if (method === "import") {
        setImported(null);
        if (files.length > 2 || files.some(file => file.size > maxFileSize)) {
          throw new Error(t("Choose one profile JSON and optional scoring settings, up to 5 MB each."));
        }
        let data: unknown[];
        try {
          data = await Promise.all(files.map(async file => JSON.parse(await file.text())));
        } catch {
          throw new Error(t("Choose valid JSON files."));
        }
        if (mounted.current) setImported(importProfile(data, snapshot));
        return;
      }

      const texts = scripts.filter(s => s.trim());
      if (texts.length + files.length > maxScripts) throw new Error(t("Use up to 12 scripts."));
      const errors: string[] = [];
      for (const file of files) {
        if (!mounted.current) return;
        try {
          if (file.size > maxFileSize) throw new Error(t("File exceeds 5 MB."));
          const result = await extractWizardScript(settings, company.id, file);
          texts.push(result.text);
        } catch (cause) {
          errors.push(`${file.name} — ${cause instanceof Error ? cause.message : t("Please try again.")}`);
        }
      }
      if (!mounted.current) return;
      setScripts(texts.length ? texts : [""]);
      setError(errors.join(" · "));
    }, t("Reading files…"));
  }

  async function next() {
    if (resume) return resume();
    let draft: WizardDraft;
    if (method === "scripts") {
      if (!generator || !canGenerate) return;
      let result: unknown;
      try {
        result = await generateWizardDraft(settings, company.id, {
          scripts: scripts.map(s => s.trim()).filter(Boolean),
          language,
          profileName: profileName.trim() || undefined,
          instructions: instructions.trim() || undefined,
          expectedProvider: generator.provider,
          expectedModel: generator.model,
        });
      } catch (cause) {
        // A model change requires the user to see the new destination before retrying.
        if (mounted.current) refreshGenerator();
        throw cause;
      }
      if (!mounted.current) return;
      draft = toDraft(result, snapshot);
    } else if (method === "template") {
      draft = toDraft({ ...template(company.name), profileName: profileName.trim() || defaultName }, snapshot);
    } else if (method === "import") {
      if (!imported) return;
      draft = structuredClone(imported);
    } else {
      draft = toDraft(snapshot, snapshot);
    }
    setChanged(false);
    onDraft(draft, method === "edit");
  }

  return (
    <fieldset className="input-source-selector" disabled={Boolean(busy)} onChangeCapture={markChanged}>
      <div className="qa-settings-form">
        <div className="qa-settings-grid">
          <label className={method === "edit" || method === "import" ? "full-width" : undefined}>
            <span className="qa-field-label">{t("Starting point")}</span>
            <select value={method} onChange={event => setChoice(event.target.value as Method)}>
              <option value="scripts">{t("Use call scripts")}</option>
              <option value="template">{t("Start with a template")}</option>
              <option value="import">{t("Import JSON")}</option>
              {snapshot.isConfigured && <option value="edit">{t("Edit current profile")}</option>}
            </select>
          </label>
          {(method === "scripts" || method === "template") && (
            <label>
              <span className="qa-field-label">{t("Profile name")}</span>
              <input value={profileName} maxLength={200} onChange={event => setName(event.target.value)} />
            </label>
          )}
          {method === "template" && (
            <p className="qa-settings-status full-width">
              {t("Start with four sections and eight editable questions.")}
            </p>
          )}
          {method === "edit" && (
            <p className="qa-settings-status full-width">{snapshot.profileName}</p>
          )}
          {method === "import" && (
            <label className="full-width">
              <span className="qa-field-label">{t("Profile and optional scoring settings")}</span>
              <input type="file" accept=".json,application/json" multiple
                aria-label={t("Profile and optional scoring settings")} onChange={e => readFiles(e.target)} />
              <small className="qa-field-helper" role="status">
                {imported
                  ? t("{{name}} · {{count}} questions", { name: imported.profileName, count: imported.definition.questions.length })
                  : t("Choose one profile JSON and optional scoring settings, up to 5 MB each.")}
              </small>
            </label>
          )}
          {method === "scripts" && (
            <>
              <label>
                <span className="qa-field-label">{t("Call scripts")}</span>
                <input type="file" multiple accept=".txt,.docx,.pdf"
                  aria-label={t("Call scripts")} onChange={e => readFiles(e.target)} />
                <small className="qa-field-helper">{t("DOCX, text-based PDF or TXT · 5 MB each")}</small>
              </label>
              <label>
                <span className="qa-field-label">{t("Generate in")}</span>
                <select value={language} onChange={event => setLanguage(event.target.value)}>
                  <option value="hy">Հայերեն</option>
                  <option value="ru">Русский</option>
                  <option value="en">English</option>
                </select>
              </label>
              {generator?.available ? (
                <p className="qa-settings-notice full-width">
                  {t("Remove personal details before generating. The scripts, profile name and instructions will be sent to {{provider}} using {{model}}.",
                    { provider: generator.provider, model: generator.model })}
                </p>
              ) : generator === undefined ? (
                <p className="qa-settings-status full-width" role="status">{t("Loading…")}</p>
              ) : (
                <div className="editor-group-head full-width">
                  <p className="qa-settings-status">{t("The QA model is unavailable. Check Processing Settings or choose a template.")}</p>
                  <button type="button" className="secondary-button small-button" onClick={refreshGenerator}>{t("Retry")}</button>
                </div>
              )}
              {scripts.map((script, index) => (
                <div className="full-width" key={index}>
                  <div className="editor-group-head">
                    <label htmlFor={`qa-script-${index}`}>{t("Script {{number}}", { number: index + 1 })}</label>
                    {(scripts.length > 1 || script) && (
                      <button type="button" className="secondary-button small-button" onClick={() => {
                        markChanged();
                        setScripts(scripts.length === 1 ? [""] : scripts.filter((_, i) => i !== index));
                      }}>{t("Remove")}</button>
                    )}
                  </div>
                  <textarea
                    id={`qa-script-${index}`}
                    rows={5}
                    value={script}
                    maxLength={maxCharacters}
                    placeholder={t("Paste a call script or upload a file above.")}
                    onChange={event => setScripts(scripts.map((s, i) => i === index ? event.target.value : s))}
                  />
                </div>
              ))}
              <div className="editor-group-head full-width">
                <button type="button" className="secondary-button small-button" disabled={scripts.length >= maxScripts}
                  onClick={() => { markChanged(); setScripts([...scripts, ""]); }}>
                  {t("Add script")}
                </button>
                <span className={total > maxCharacters ? "field-error" : "qa-settings-status"}>
                  {t("{{count}} / {{max}} characters", { count: formatNumber(total), max: formatNumber(maxCharacters) })}
                </span>
              </div>
              <label className="full-width">
                <span className="qa-field-label">{t("Special instructions (optional)")}</span>
                <textarea rows={2} maxLength={2000} value={instructions} onChange={e => setInstructions(e.target.value)} />
              </label>
            </>
          )}
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}
        {busy && <p className="qa-settings-status" role="status">{busy}</p>}
        <div className="modal-actions">
          <button type="button"
            disabled={!resume && ((method === "scripts" && !canGenerate) || (method === "import" && !imported))}
            onClick={() => void run(next, method === "scripts" && !resume ? t("Generating draft…") : "")}>
            {method === "scripts" && !resume ? t("Generate draft") : t("Next")}
          </button>
        </div>
      </div>
    </fieldset>
  );
}
