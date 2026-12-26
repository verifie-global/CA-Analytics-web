import { useI18n } from "./i18n";
import { newQuestion, questionTypes, scale, type Question, type QuestionType, type BranchRule } from "./surveyDesign";
import { designerMessages, type DesignerText } from "./designerMessages";

const icons = {
  up: "m6 14 6-6 6 6", down: "m6 10 6 6 6-6",
  copy: "M8 8h12v12H8zM16 5V4H4v12h1",
  trash: "M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7",
  remove: "M6 6l12 12M6 18 18 6", plus: "M4 12h16M12 4v16",
  preview: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0",
  route: "M5 4v12a3 3 0 0 0 3 3h11m-3-3 3 3-3 3M5 11h7a3 3 0 0 0 3-3V3m-3 3 3-3 3 3",
  forms: "M4 4h16v16H4zM4 10h16M10 10v10",
  handle: "M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01",
};
type Icon = keyof typeof icons;
export function DesignIcon({ name }: { name: Icon }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]} strokeWidth={name === "handle" ? 3.2 : 1.75} /></svg>;
}

export function Tool({ icon, label, run, disabled }: {icon: Icon; label: string; run: () => void; disabled?: boolean}) {
  return <button type="button" className="secondary-button sd-tool" aria-label={label} title={label}
    disabled={disabled} onClick={run}><DesignIcon name={icon} /></button>;
}

export function KindPicker({ value, onChange, label, t }: {
  value: QuestionType; onChange: (type: QuestionType) => void; label: string; t: DesignerText;
}) {
  return <select aria-label={label} value={value} onChange={e => onChange(e.target.value as QuestionType)}>
    {questionTypes.map(type => <option value={type} key={type}>{t(type)}</option>)}
  </select>;
}

export function QuestionEditor({ questions, index, readOnly, change, confirm, warn }: {
  questions: Question[]; index: number; readOnly: boolean;
  change: (item: Question) => void; confirm: (message: string, action: string, proceed: () => void) => void;
  warn: (message: string) => void;
}) {
  const t = designerMessages(useI18n().locale);
  const q = questions[index];
  const scores = scale(q.type);
  function update(patch: Partial<Question>) { change({ ...q, ...patch }); }

  function changeType(type: QuestionType) {
    if (type === q.type) return;
    const choice = type === "single" || type === "multiple";
    const apply = () => {
      const next = newQuestion(type);
      update({ type, options: choice && q.options.length ? q.options : next.options, rules: [] });
    };
    if (q.rules.length || (q.options.some(o => o.label) && !choice))
      confirm(t("changeType"), t("type"), apply);
    else apply();
  }
  const values = scores.length ? scores.map(n => ({ id: String(n), label: String(n) })) :
    q.type === "yesNo" ? ["yes", "no"].map(id => ({ id, label: id === "yes" ? t("yes") : t("no") })) : q.options;
  const operators: BranchRule["op"][] = scores.length ? ["eq", "lte", "gte"] : [q.type === "multiple" ? "contains" : "eq"];
  const unused = operators.flatMap(op => values.map(({ id }) => ({ op, value: id, target: "end" })))
    .find(r => !q.rules.some(row => row.op === r.op && row.value === r.value));

  function moveRule(i: number, to: number) {
    const rules = [...q.rules];
    rules.splice(to, 0, ...rules.splice(i, 1));
    update({ rules });
  }
  function destination(value: string, set: (target: string) => void, label: string) {
    return <select aria-label={label} value={value} onChange={e => set(e.target.value)}>
      <option value="next">{index + 1 < questions.length ? t("nextQuestion") : t("nextQuestion") + " · " + t("end")}</option>
      {questions.slice(index + 1).map((question, i) =>
        <option value={question.id} key={question.id}>{index + i + 2}. {question.prompt.trim().slice(0, 65) || t("untitled")}</option>)}
      <option value="end">{t("end")}</option>
    </select>;
  }

  return <fieldset className="sd-fields" disabled={readOnly}>
    <div className="sd-meta">
      <KindPicker label={t("type")} value={q.type} t={t} onChange={changeType} />
      <label className="sd-required">
        <input type="checkbox" checked={q.required} onChange={e => update({ required: e.target.checked })} />
        {t("required")}
      </label>
    </div>
    <label className="sd-prompt">{t("wording")}
      <textarea value={q.prompt} rows={3} maxLength={500} placeholder={t("placeholder")}
        onChange={e => update({ prompt: e.target.value })} />
    </label>
    {scores.length > 0 && <div className="sd-scores">
      <span>{t("answerScale")}</span>
      <div>{scores.map(n => <span key={n}>{n}</span>)}</div>
    </div>}
    {q.options.length > 0 && <div className="sd-choices">
      <strong>{t("choices")}</strong>
      {q.options.map((option, i) => <div key={option.id}>
        <span aria-hidden="true">{i + 1}</span>
        <input aria-label={t("option") + " " + (i + 1)} value={option.label} maxLength={160}
          onChange={e => update({ options: q.options.map(o => o === option ? { ...o, label: e.target.value } : o) })} />
        {!readOnly && <Tool label={t("removeOption") + " " + (i + 1)} icon="remove" disabled={q.options.length <= 2}
          run={() => q.rules.some(r => r.value === option.id) ? warn(t("referenced")) :
            update({ options: q.options.filter(o => o !== option) })} />}
      </div>)}
      {!readOnly && <button className="secondary-button small-button" disabled={q.options.length >= 20}
        onClick={() => update({ options: [...q.options, { id: crypto.randomUUID(), label: "" }] })}>
        <DesignIcon name="plus" />{t("addOption")}
      </button>}
    </div>}

    <section className="sd-branch">
      <div className="sd-row">
        <strong><DesignIcon name="route" />{t("branching")}</strong>
        {!readOnly && q.type !== "text" && <button className="secondary-button small-button"
          disabled={!unused || q.rules.length >= 20}
          onClick={() => unused && update({ rules: [...q.rules, unused] })}>
          <DesignIcon name="plus" />{t("addRule")}
        </button>}
      </div>
      {q.rules.length > 0 && <p>{t("firstMatch")}</p>}
      {q.rules.map((rule, i) => {
        const set = (patch: Partial<BranchRule>) => update({ rules: q.rules.map((r, j) => j === i ? { ...r, ...patch } : r) });
        const suffix = " " + (i + 1);
        return <div key={i} className="sd-rule">
          <select aria-label={t("condition") + suffix} value={rule.op}
            onChange={e => set({ op: e.target.value as BranchRule["op"] })}>
            {operators.map(op => <option key={op} value={op}>{t(op)}</option>)}
          </select>
          <select aria-label={t("value") + suffix} value={rule.value} onChange={e => set({ value: e.target.value })}>
            {values.map((v, n) => <option value={v.id} key={v.id}>{v.label || t("option") + " " + (n + 1)}</option>)}
          </select>
          {destination(rule.target, target => set({ target }), t("go") + suffix)}
          {!readOnly && <div className="sd-tools">
            {q.rules.length > 1 && <>
              <Tool icon="up" label={t("moveUp") + suffix} disabled={i === 0} run={() => moveRule(i, i - 1)} />
              <Tool icon="down" label={t("moveDown") + suffix} disabled={i === q.rules.length - 1} run={() => moveRule(i, i + 1)} />
            </>}
            <Tool icon="remove" label={t("removeRule") + suffix} run={() => update({ rules: q.rules.filter((_, j) => j !== i) })} />
          </div>}
        </div>;
      })}
      <label className="sd-fallback">{t(q.rules.length ? "otherwise" : "go")}
        {destination(q.next, next => update({ next }), t(q.rules.length ? "otherwise" : "go"))}
      </label>
    </section>
  </fieldset>;
}
