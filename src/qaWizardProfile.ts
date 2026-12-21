import type { QaProfileDefinition, QaQuestionDefinition, QaScoringMode, QaScoringSettingsUpdate } from "./types";

export type WizardDraft = QaScoringSettingsUpdate & {
  profileName: string;
  definition: Required<QaProfileDefinition>;
};

export type WizardSnapshot = WizardDraft & {
  companyId: number;
  isConfigured: boolean;
  isEnabled: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

type CurrentThreshold = Pick<WizardDraft, "minScorableCallDurationSeconds">;

export const fields = {
  businessContext: "Business context",
  mainGoalOfCallEvaluation: "What should a good call achieve?",
  targetBusinessOutcome: "Desired customer outcome",
  businessPriorities: "Priorities (one per line)",
  additionalInstructions: "Exceptions and other instructions",
  sentimentRules: "Sentiment",
  satisfactionRules: "Customer satisfaction",
  friendlinessRules: "Friendliness",
  resolutionRules: "Resolution",
  urgencyRules: "Urgency",
  departmentRules: "Department routing",
  complianceRules: "Compliance",
} as const satisfies Record<Exclude<keyof QaProfileDefinition, "sections" | "questions">, string>;

export const modes = {
  section_weighted_ratio: "Weighted sections",
  weighted_ratio: "Weighted questions",
  subtract_failed_weights: "Deduct failed weights",
} as const satisfies Record<QaScoringMode, string>;

export function template(company: string): WizardDraft {
  const groups = [
    ["opening", "Opening & communication", 15, [
      ["introduction", "Introduce the company and agent", "At the start of a new call, greet the caller and introduce yourself and the company. Exclude if the recording starts mid-call."],
      ["respect", "Communicate respectfully", "Acknowledge the caller's request. Use respectful language without pressure or blame."],
    ]],
    ["discovery", "Understand the request", 25, [
      ["identify_need", "Identify the main need", "Establish what the caller needs. Accept a clear request that the agent acknowledges without asking again."],
      ["clarify", "Clarify missing details", "Ask relevant follow-up questions if essential information is missing. Exclude when the caller has already provided everything needed."],
    ]],
    ["solution", "Guidance & accuracy", 35, [
      ["relevant_answer", "Address the question", "Give a relevant answer or explain what remains unknown. Do not replace the answer with a generic offer."],
      ["accuracy", "Explain conditions accurately", "Check any claims against supplied company guidance. Exclude when no checkable claim is made or the relevant reference is unavailable."],
    ]],
    ["closing", "Next steps & closing", 25, [
      ["next_step", "Agree on follow-up", "If further action is needed, clarify who will do what and when. Respect a refusal. Exclude if the request is fully handled."],
      ["close", "Close the conversation", "Finish politely. Exclude if the end of the conversation is missing or the caller disconnects abruptly."],
    ]],
  ] as const;
  return {
    profileName: "Customer service",
    qaScoringMode: "section_weighted_ratio",
    qaScoreMaximum: 100,
    minScorableCallDurationSeconds: null,
    repeatContactAutoPassEnabled: false,
    definition: {
      businessContext: `Customer calls handled by ${company}.`,
      mainGoalOfCallEvaluation: "Understand the request and give an accurate, useful response.",
      businessPriorities: ["Clarity", "Accuracy", "Respectful handling"],
      targetBusinessOutcome: "The caller understands the answer and any agreed next steps.",
      sentimentRules: "Describe the customer's reaction separately from agent performance.",
      satisfactionRules: "Use evidence of customer satisfaction or dissatisfaction. Avoid assumptions.",
      friendlinessRules: "Judge the agent's respectful wording. Do not infer vocal tone from text.",
      resolutionRules: "Distinguish a complete answer from follow-up work that remains outstanding.",
      urgencyRules: "Base urgency on the impact and deadlines mentioned in the conversation.",
      departmentRules: "Identify the team responsible for the main request if known.",
      complianceRules: "Apply only relevant company requirements supported by the supplied guidance.",
      additionalInstructions: "Use evidence from agent turns. Accept equivalent wording. Exclude irrelevant checks or unrecorded portions with a reason. A required step that the agent skipped is a failure. Do not assume CRM updates or document delivery from a promise.",
      sections: groups.map(([id, title, weight]) => ({ id, title, weight })),
      questions: groups.flatMap(([sectionId, , weight, items]) =>
        items.map(([id, title, description]) => ({ id, title, description, sectionId, weight: weight / items.length, isEnabled: true }))),
    },
  };
}

const fieldKeys = Object.keys(fields) as (keyof typeof fields)[];

export function validWeight(value: number): boolean {
  return Number.isFinite(value) && value >= 0.01 && value <= 9999.99 && Math.round(value * 100) / 100 === value;
}

function validId(id: string): boolean {
  return typeof id === "string" && id.length <= 100 && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(id);
}

function validText(value: unknown, max: number): boolean {
  return typeof value === "string" && !value.includes("\0") && value.trim().length > 0 && value.length <= max;
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function validateGuidance(draft: WizardDraft): void {
  const d = draft.definition;
  check(validText(draft.profileName, 200), "Enter a profile name of up to 200 characters.");
  check(Array.isArray(d.businessPriorities) && d.businessPriorities.length <= 80 &&
    d.businessPriorities.every(t => validText(t, 500)), "Use up to 80 priorities, each up to 500 characters.");
  for (const key of fieldKeys) {
    if (key === "businessPriorities") continue;
    const value = d[key];
    check(typeof value === "string" && value.length <= 12000 && !value.includes("\0"), `Check the field “${fields[key]}”.`);
  }
}

export function validate(draft: WizardDraft): void {
  validateGuidance(draft);
  const { questions, sections } = draft.definition;
  check(typeof draft.qaScoringMode === "string" && Object.hasOwn(modes, draft.qaScoringMode), "Choose a scoring method.");
  check(validWeight(draft.qaScoreMaximum), "Set a maximum between 0.01 and 9,999.99 with up to two decimals.");
  const seconds = draft.minScorableCallDurationSeconds;
  check(seconds == null || seconds === 0 || (Number.isFinite(seconds) && seconds >= 0.001),
    "Enter a positive duration in seconds or leave it empty.");
  check(typeof draft.repeatContactAutoPassEnabled === "boolean", "Choose how to score repeat calls.");
  check(Array.isArray(questions) && questions.length >= 1 && questions.length <= 200, "Include between 1 and 200 checks.");
  check(Array.isArray(sections) && sections.length <= 50, "Use at most 50 sections.");
  for (const [group, items] of [["section", sections], ["check", questions]] as const) {
    const seen = new Set<string>();
    for (const [i, item] of items.entries()) {
      check(validText(item?.title, 300), `Enter a title for ${group} ${i + 1}.`);
      check(validId(item.id) && !seen.has(item.id),
        `Invalid or repeated ${group} ID for “${item.title}”. Use unique lowercase words separated by underscores.`);
      seen.add(item.id);
      check(validWeight(item.weight), `“${item.title}” needs a positive weight up to 9,999.99 with at most two decimals.`);
    }
  }
  check(questions.some(q => q.isEnabled), "Enable at least one check.");
  const linked = sections.length > 0 || draft.qaScoringMode === "section_weighted_ratio";
  for (const q of questions) {
    check(typeof q.isEnabled === "boolean" && typeof q.description === "string" &&
      q.description.length <= 8000 && !q.description.includes("\0"), `Check the details for “${q.title}”.`);
    if (q.sectionId != null || (linked && q.isEnabled)) {
      check(sections.some(s => s.id === q.sectionId), `Choose a section for “${q.title}”.`);
    }
  }
  for (const s of sections) {
    check(questions.some(q => q.sectionId === s.id && q.isEnabled), `Enable at least one check in “${s.title}”.`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Copy only supported fields. The current target supplies its own threshold, revision and activation.
export function toDraft(profile: unknown, current: CurrentThreshold, settings: unknown = {}): WizardDraft {
  check(isRecord(profile) && isRecord(profile.definition), "Choose a QA profile JSON with a definition and questions.");
  const source = profile.definition;
  const rawSections = source.sections ?? [];
  check(Array.isArray(source.questions) && Array.isArray(rawSections), "Choose a QA profile JSON with a definition and questions.");
  check(source.questions.every(isRecord) && rawSections.every(isRecord), "Each section and check must be a JSON object.");
  check(isRecord(settings), "Choose a valid scoring settings JSON.");

  const sections = rawSections.map(({ id, title, weight }) => ({ id, title, weight }));
  const questions = source.questions.map(({ id, title, weight, isEnabled = true, description, sectionId }) =>
    ({ id, title, weight, isEnabled, description: description ?? "", sectionId: sectionId ?? undefined }));
  const guidance = Object.fromEntries(fieldKeys.map(key =>
    [key, source[key] ?? (key === "businessPriorities" ? [] : "")]));

  const draft = {
    profileName: profile.profileName,
    definition: { ...guidance, sections, questions },
    qaScoringMode: settings.qaScoringMode ?? profile.qaScoringMode ?? (sections.length ? "section_weighted_ratio" : "weighted_ratio"),
    qaScoreMaximum: settings.qaScoreMaximum ?? profile.qaScoreMaximum ?? 100,
    minScorableCallDurationSeconds: current.minScorableCallDurationSeconds ?? null,
    repeatContactAutoPassEnabled: settings.repeatContactAutoPassEnabled ?? profile.repeatContactAutoPassEnabled ??
      source.repeatContactAutoPassEnabled ?? false,
  } as WizardDraft;
  validate(draft);
  draft.definition.businessPriorities = [...draft.definition.businessPriorities];
  return draft;
}

export function importProfile(files: readonly unknown[], current: CurrentThreshold): WizardDraft {
  const profiles = files.filter(f => isRecord(f) && f.definition);
  const settings = files.filter(f => !isRecord(f) || !f.definition);
  check(profiles.length === 1 && settings.length <= 1 &&
    (!settings.length || (isRecord(settings[0]) && settings[0].qaScoringMode)),
    "Select one profile JSON and, optionally, its scoring settings JSON.");
  return toDraft(profiles[0], current, settings[0]);
}

export function payload(draft: WizardDraft, enabled: boolean) {
  validate(draft);
  const { profileName, definition, qaScoringMode, qaScoreMaximum, minScorableCallDurationSeconds, repeatContactAutoPassEnabled } = draft;
  return {
    profileName: profileName.trim(),
    isEnabled: enabled,
    qaScoringMode,
    qaScoreMaximum,
    minScorableCallDurationSeconds,
    repeatContactAutoPassEnabled,
    definition: { ...definition, repeatContactAutoPassEnabled },
  };
}

export function newId(list: readonly { id: string }[], prefix: string): string {
  let n = list.length + 1;
  while (list.some(item => item.id === `${prefix}_${n}`)) n++;
  return `${prefix}_${n}`;
}

export function sum(items: readonly { weight: number }[]): number {
  return items.reduce((n, item) => n + item.weight, 0);
}

// Only section-weighted scoring can exclude questions as not applicable.
export function preview(draft: WizardDraft, outcomes: ReadonlyMap<string, string>): number | null {
  const { questions, sections } = draft.definition;
  const active = questions.filter(q => q.isEnabled);
  const earned = (items: QaQuestionDefinition[]) => sum(items.filter(q => outcomes.get(q.id) !== "fail"));
  const max = draft.qaScoreMaximum;
  if (draft.qaScoringMode === "subtract_failed_weights") return max - sum(active.filter(q => outcomes.get(q.id) === "fail"));
  if (draft.qaScoringMode === "weighted_ratio") return max * earned(active) / sum(active);
  let score = 0;
  for (const section of sections) {
    const items = active.filter(q => q.sectionId === section.id && outcomes.get(q.id) !== "na");
    if (!items.length) return null;
    score += section.weight * earned(items) / sum(items);
  }
  return max * score / sum(sections);
}
