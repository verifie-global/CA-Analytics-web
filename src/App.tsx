import { AccessGroupsPage, UserManagementTabs } from "./AccessGroupsPage";
import { groupMessages } from "./groupMessages";
import { permits, isCompanyAdmin } from "./permissions";
import {
  Fragment,
  FormEvent,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  askCompanyCalls,
  askSingleCall,
  authorizeSettings,
  exportCallsCsv,
  exportQaQuestionnaire,
  fetchAudioBlob,
  fetchCallDetail,
  fetchCallFilterOptions,
  fetchCalls,
  fetchCurrentUser,
  fetchLocalizationOptions,
  finalizeTextConnectorConversation,
  fetchQaProfile,
  fetchQaScoringSettings,
  hydrateAuthIdentity,
  loginUser,
  recalculateQaScore,
  updateQaScore,
  updateQaApplicability,
  updatePreferredLocale,
  saveQaProfile,
  saveQaScoringSettings,
  uploadCall,
} from "./api";
import satisfaiEye from "./assets/satisfai-eye.svg";
import DemoCallPage from "./DemoCallPage";
import { QaEvaluationPanel } from "./QaEvaluationPanel";
import { QaProfilePage } from "./QaProfilePage";
import { QaScoreBadge } from "./QaScoreBadge";
import { KnowledgeIssues } from "./KnowledgeCallReview";
import { CallSummaryReportPage } from "./CallSummaryReportPage";
import { WorkflowAutomationsPage } from "./WorkflowAutomationsPage";
import { UserManagementPage } from "./UserManagementPage";
import { AccountPage } from "./AccountPage";
import { VoiceConnectorsPage } from "./VoiceConnectorsPage";
import { TextConnectorPocPage } from "./TextConnectorPocPage";
import { SttDiagnostics } from "./SttDiagnostics";
import { ProcessingSettingsPage } from "./ProcessingSettingsPage";
import { DatasetStudioPage } from "./DatasetStudioPage";
import type { DatasetWorkspace } from "./datasetStudioTypes";
import { useDatasetStudioAccess } from "./useDatasetStudioAccess";
import { useCompanySttSettings } from "./useCompanySttSettings";
import { isRetiredVertexModelError } from "./sttProvider";
import {
  LanguageSelector,
  getIntlLocale,
  persistLocaleOptimistically,
  useI18n,
} from "./i18n";
import { getConversationDisplayName } from "./conversationDisplay";
import {
  MAX_TRANSCRIPT_LENGTH,
  createCallUploadDraft,
  selectCallInputSource,
  validateCallUploadDraft,
} from "./callUpload";
import {
  DEFAULT_QA_SCORE_MAXIMUM,
  DEFAULT_QA_SCORING_MODE,
  formatQaScore,
  formatQaScoreNumber,
} from "./qaDisplay";
import type {
  AppSettings,
  AskEvidence,
  AskResponse,
  CallDetail,
  CallFilterOption,
  CallFilterOptions,
  CallFilters,
  CallScoreSummary,
  CallSummary,
  CallUploadResult,
  QaProfile,
  QaScoringSettings,
  QaScoringSettingsUpdate,
  ScoreMetricSummary,
  SegmentEmotion,
  SpeakerSegment,
  LocaleCode,
} from "./types";

const AgentStudioPage = lazy(() => import("./AgentStudioPage").then(module => ({ default: module.AgentStudioPage })));
const STORAGE_KEY = "ca-analytics-settings";
const HEADER_GRAPHIC_STORAGE_KEY = "ca-analytics-header-graphic";
const HEADER_GRAPHIC_COLLAPSED_STORAGE_KEY = "ca-analytics-header-graphic-collapsed";
const KEYWORD_RULES_STORAGE_KEY = "ca-analytics-keyword-rules";

export type AppRoute =
  | "dashboard"
  | "agent-studio"
  | "reports"
  | "qa-profile"
  | "workflow-automations"
  | "user-management"
  | "access-groups"
  | "voice-connectors"
  | "text-connector-poc"
  | "demo-call"
  | "account"
  | "dataset-studio"
  | "processing-settings";
type AppNavKey =
  | "dashboard"
  | "agent-studio"
  | "reports"
  | "upload"
  | "record"
  | "keyword"
  | "grid"
  | "demo"
  | "qa"
  | "processing"
  | "workflow"
  | "users"
  | "voice"
  | "text"
  | "dataset"
  | "logout";

type KeywordRule = {
  id: string;
  phrase: string;
  alertLabel: string;
  actionText: string;
  color: string;
  enabled: boolean;
};

type KeywordMatch = {
  rule: KeywordRule;
  count: number;
};

type HeaderMetric =
  | "total_calls"
  | "completed_calls"
  | "failed_calls"
  | "in_progress_calls"
  | "positive_calls"
  | "neutral_calls"
  | "negative_calls"
  | "avg_satisfaction"
  | "avg_friendliness"
  | "avg_qa";

type HeaderGraphicConfig = {
  bars: HeaderMetric[];
  summaries: HeaderMetric[];
};

const SENTIMENT_TOTAL_KEYS = ["positive", "neutral", "negative"] as const;
type SentimentTotalKey = (typeof SENTIMENT_TOTAL_KEYS)[number];
type SentimentTotals = Record<SentimentTotalKey, number | null>;

const emptySentimentTotals: SentimentTotals = {
  positive: null,
  neutral: null,
  negative: null,
};

const emptyCallFilterOptions: CallFilterOptions = {
  agents: [],
  customers: [],
};

type MultiSelectOption = {
  value: string;
  label: string;
};

type MultiSelectDropdownProps = {
  label: string;
  options: MultiSelectOption[];
  selectedValues: string[];
  onChange: (values: string[]) => void;
};

type AskHistoryItem = {
  id: string;
  question: string;
  response: AskResponse;
};

type SubmissionStage =
  | "idle"
  | "uploading"
  | "queued"
  | "processing"
  | "completed"
  | "failed";

type SubmissionProgress = {
  stage: SubmissionStage;
  conversationId: string;
  source: string | null;
  language: string | null;
  error: string;
};

const emptySubmissionProgress: SubmissionProgress = {
  stage: "idle",
  conversationId: "",
  source: null,
  language: null,
  error: "",
};

const getSubmissionStage = (status?: string | null): SubmissionStage => {
  switch (status?.trim().toLowerCase()) {
    case "queued":
      return "queued";
    case "processing":
    case "inprogress":
    case "in_progress":
      return "processing";
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    default:
      return "queued";
  }
};

const updateSubmissionProgress = (current: SubmissionProgress, detail: CallDetail) => {
  if (
    current.conversationId !== detail.conversationId ||
    current.stage === "uploading" ||
    detail.status === "Unknown"
  ) {
    return current;
  }

  const stage = getSubmissionStage(detail.status);
  const language = detail.language ?? current.language;
  const source = detail.source ?? current.source;
  const error = stage === "failed" ? detail.error?.trim() || current.error || "Analysis failed." : "";
  if (
    current.stage === stage &&
    current.language === language &&
    current.source === source &&
    current.error === error
  ) {
    return current;
  }

  return { ...current, stage, language, source, error };
};

const getAnalysisLanguageLabel = (language?: string | null) => {
  switch (language?.trim().toLowerCase()) {
    case "en":
      return "English";
    case "hy":
      return "Armenian";
    case "ru":
      return "Russian";
    default:
      return language?.trim() || "Detecting automatically";
  }
};

const uniqueTextValues = (values: Array<string | null | undefined>) => {
  const uniqueValues = new Set<string>();

  values.forEach((value) => {
    const trimmed = value?.trim();
    if (trimmed) {
      uniqueValues.add(trimmed);
    }
  });

  return [...uniqueValues].sort((first, second) =>
    first.localeCompare(second, undefined, { sensitivity: "base" }),
  );
};

const selectedFilterValues = (...values: Array<string | string[] | undefined>) =>
  uniqueTextValues(
    values.flatMap((value) => {
      if (Array.isArray(value)) {
        return value;
      }

      return value ? [value] : [];
    }),
  );

const formatPhoneFilterLabel = (option: CallFilterOption) => {
  const name = option.name?.trim();
  return name ? `${name} - ${option.phone}` : option.phone;
};

const toPhoneMultiSelectOptions = (
  options: CallFilterOption[],
  fallbackPhones: Array<string | null | undefined>,
): MultiSelectOption[] => {
  const optionsByPhone = new Map<string, MultiSelectOption>();

  options.forEach((option) => {
    const phone = option.phone.trim();
    if (phone) {
      optionsByPhone.set(phone, {
        value: phone,
        label: formatPhoneFilterLabel({ ...option, phone }),
      });
    }
  });

  uniqueTextValues(fallbackPhones).forEach((phone) => {
    if (!optionsByPhone.has(phone)) {
      optionsByPhone.set(phone, {
        value: phone,
        label: phone,
      });
    }
  });

  return [...optionsByPhone.values()].sort((first, second) =>
    first.label.localeCompare(second.label, undefined, { sensitivity: "base" }),
  );
};

const formatSummaryNumber = (value?: number | null, maximumFractionDigits = 2) => {
  if (value == null || !Number.isFinite(value)) {
    return "-";
  }

  return new Intl.NumberFormat(getIntlLocale(), {
    maximumFractionDigits,
  }).format(value);
};

function MultiSelectDropdown({
  label,
  options,
  selectedValues,
  onChange,
}: MultiSelectDropdownProps) {
  const { t, formatNumber } = useI18n();
  const [searchValue, setSearchValue] = useState("");
  const selectedSet = new Set(selectedValues);
  const visibleOptions = [
    ...options,
    ...selectedValues
      .filter((value) => !options.some((option) => option.value === value))
      .map((value) => ({ value, label: value })),
  ];
  const normalizedSearch = searchValue.trim().toLowerCase();
  const filteredOptions = normalizedSearch
    ? visibleOptions.filter(
        (option) =>
          selectedSet.has(option.value) ||
          option.label.toLowerCase().includes(normalizedSearch) ||
          option.value.toLowerCase().includes(normalizedSearch),
      )
    : visibleOptions;
  const summaryText =
    selectedValues.length === 0
      ? `${t("All")} ${label.toLocaleLowerCase(getIntlLocale())}`
      : selectedValues.length === 1
        ? selectedValues[0]
        : `${formatNumber(selectedValues.length)} ${t("selected")}`;

  return (
    <details className="multi-select">
      <summary aria-label={label}>
        <span>{label}</span>
        <strong>{summaryText}</strong>
      </summary>
      <div className="multi-select-panel">
        <input
          type="search"
          className="multi-select-search"
          value={searchValue}
          onChange={(event) => setSearchValue(event.target.value)}
          placeholder={`${t("Search")} ${label.toLocaleLowerCase(getIntlLocale())}`}
          aria-label={`${t("Search")} ${label}`}
        />
        {filteredOptions.length > 0 ? (
          filteredOptions.map((option) => (
            <label key={option.value} className="multi-select-option">
              <input
                type="checkbox"
                checked={selectedSet.has(option.value)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selectedValues, option.value]
                      : selectedValues.filter((value) => value !== option.value),
                  )
                }
              />
              <span>{option.label}</span>
            </label>
          ))
        ) : (
          <div className="multi-select-empty">
            {visibleOptions.length > 0 ? "No matching values" : "No values loaded"}
          </div>
        )}
      </div>
    </details>
  );
}

function AskEvidenceRow({
  evidence,
  onEvidenceOpen,
  getConversationTitle,
}: {
  evidence: AskEvidence;
  onEvidenceOpen?: (conversationId: string) => void;
  getConversationTitle?: (conversationId: string) => string;
}) {
  const conversationId = evidence.conversationId?.trim();

  return (
    <article className="ask-evidence">
      <div className="ask-evidence-meta">
        {conversationId ? (
          <button
            type="button"
            className="ask-evidence-link"
            data-i18n-skip
            onClick={() => onEvidenceOpen?.(conversationId)}
          >
            {getConversationTitle?.(conversationId) ?? conversationId}
          </button>
        ) : (
          <span>Unknown call</span>
        )}
        {evidence.source ? <span data-i18n-skip>{evidence.source}</span> : null}
        {evidence.field ? <span data-i18n-skip>{evidence.field}</span> : null}
        {evidence.timestampMs != null ? <span>{formatTimestamp(evidence.timestampMs)}</span> : null}
      </div>
      <p data-i18n-skip={evidence.snippet?.trim() ? "true" : undefined}>
        {evidence.snippet?.trim() || "No snippet available."}
      </p>
    </article>
  );
}

const defaultSettings: AppSettings = {
  baseUrl: "https://ca.satisfai.cx",
  companyId: "",
  apiToken: "",
  accessToken: "",
  tokenType: "Bearer",
  companyName: "",
  expiresAtUtc: "",
  userRole: "",
  userId: "",
  preferredLocale: null,
};

const formatDateInputValue = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;

const getUrlConversationId = () => {
  return new URLSearchParams(window.location.search).get("conversationId")?.trim() ?? "";
};

const getDefaultFilters = (): CallFilters => {
  const today = new Date();
  const fromDate = new Date(today);
  fromDate.setDate(today.getDate() - 30);
  const conversationId = getUrlConversationId();

  return {
    page: 1,
    pageSize: 10,
    search: "",
    conversationId,
    createdFromUtc: formatDateInputValue(fromDate),
    createdToUtc: formatDateInputValue(today),
    status: "",
    sentiment: "",
    minQaScore: "",
    maxQaScore: "",
    agentName: "",
    agentNames: [],
    agentExternalId: "",
    agentExternalIds: [],
    agentPhone: "",
    agentPhones: [],
    customerName: "",
    customerNames: [],
    customerExternalId: "",
    customerExternalIds: [],
    customerPhone: "",
    customerPhones: [],
  };
};

export const getRouteFromPath = (pathName: string, hash = ""): AppRoute => {
  if (pathName === "/dataset-studio" || pathName === "/dataset-studio/") {
    return "dataset-studio";
  }
  if (pathName === "/democall") {
    return "demo-call";
  }

  if (pathName === "/settings/qa-profile") {
    return hash === "#company-stt-settings" ? "processing-settings" : "qa-profile";
  }

  if (pathName === "/admin/processing-settings" || pathName === "/admin/processing-settings/") {
    return "processing-settings";
  }

  if (pathName === "/admin/stt-settings" || pathName === "/admin/stt-settings/") {
    return "processing-settings";
  }

  if (pathName === "/agent-studio" || pathName === "/agent-studio/") {
    return "agent-studio";
  }

  if (pathName === "/settings/workflow-automations") {
    return "workflow-automations";
  }

  if (pathName === "/reports") {
    return "reports";
  }

  if (pathName === "/admin/access-groups" || pathName === "/admin/access-groups/") return "access-groups";
  if (pathName === "/admin/users" || pathName === "/admin/users/") {
    return "user-management";
  }

  if (pathName === "/admin/voice-connectors") {
    return "voice-connectors";
  }

  if (pathName === "/admin/text-connectors" || pathName === "/admin/text-connectors/poc") {
    return "text-connector-poc";
  }

  if (pathName === "/account") {
    return "account";
  }

  return "dashboard";
};

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getIntlLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const formatGridDate = (value?: string | null) => {
  if (!value) {
    return { date: "-", time: "" };
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { date: value, time: "" };
  }

  return {
    date: new Intl.DateTimeFormat(getIntlLocale(), {
      month: "short",
      day: "numeric",
      year: "2-digit",
    }).format(date),
    time: new Intl.DateTimeFormat(getIntlLocale(), {
      hour: "numeric",
      minute: "2-digit",
    }).format(date),
  };
};

const formatTimestamp = (milliseconds?: number | null) => {
  if (milliseconds == null) return "--:--";
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

const formatRecordingDuration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
};

const classForSentiment = (value?: string) => {
  if (!value) return "tag";
  return `tag sentiment-${value.toLowerCase()}`;
};

const csatTone = (score: number) => {
  if (score >= 8) return "csat-good";
  if (score >= 7) return "csat-medium";
  return "csat-low";
};

const formatEmotionLabel = (label: string) => {
  const readable = label.trim().replace(/[-_]+/g, " ");
  return readable
    ? readable.replace(/\b\w/g, (character) => character.toUpperCase())
    : "Unknown";
};

const formatPercentage = (score: number) =>
  new Intl.NumberFormat(getIntlLocale(), {
    style: "percent",
    maximumFractionDigits: 0,
  }).format(Math.max(0, Math.min(1, Number.isFinite(score) ? score : 0)));

const asDetailRecord = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  return Object.keys(record).length > 0 ? record : null;
};

const numberFromUnknown = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const trimmed = value.trim();
    const parsed = Number(trimmed.endsWith("%") ? trimmed.slice(0, -1) : trimmed);
    if (Number.isFinite(parsed)) {
      return trimmed.endsWith("%") ? parsed / 100 : parsed;
    }
  }

  return null;
};

const readDetailNumber = (record: Record<string, unknown> | null, ...keys: string[]) => {
  if (!record) {
    return null;
  }

  for (const key of keys) {
    const numberValue = numberFromUnknown(record[key]);
    if (numberValue != null) {
      return numberValue;
    }
  }

  return null;
};

const readDetailString = (record: Record<string, unknown> | null, ...keys: string[]) => {
  if (!record) {
    return null;
  }

  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return null;
};

const getDetailDemoCall = (detail?: CallDetail | null) =>
  asDetailRecord(detail?.demoCall) ?? asDetailRecord(detail?.analysis?.demoCall);

const getDetailVideoStats = (detail?: CallDetail | null) => {
  const demoCall = getDetailDemoCall(detail);

  return (
    asDetailRecord(detail?.videoStats) ??
    asDetailRecord(detail?.videoAnalysis) ??
    asDetailRecord(demoCall?.videoStats) ??
    asDetailRecord(demoCall?.videoAnalysis)
  );
};

const getDetailRoleMapping = (detail?: CallDetail | null) => {
  const demoCall = getDetailDemoCall(detail);
  const roleMapping = asDetailRecord(detail?.roleMapping) ?? asDetailRecord(demoCall?.roleMapping);

  if (!roleMapping) {
    return null;
  }

  const normalized = Object.entries(roleMapping).reduce<Record<string, string>>(
    (result, [speaker, role]) => {
      const label = typeof role === "string" ? role.trim() : String(role ?? "").trim();
      if (speaker.trim() && label) {
        result[speaker] = label;
      }
      return result;
    },
    {},
  );

  return Object.keys(normalized).length > 0 ? normalized : null;
};

const getDetailAgentTipsHistory = (detail?: CallDetail | null) => {
  const demoCall = getDetailDemoCall(detail);
  const directHistory = Array.isArray(detail?.agentTipsHistory) ? detail.agentTipsHistory : [];
  const demoHistory = Array.isArray(demoCall?.agentTipsHistory) ? demoCall.agentTipsHistory : [];

  return directHistory.length > 0 ? directHistory : demoHistory;
};

const formatVideoPercent = (value: unknown) => {
  const numberValue = numberFromUnknown(value);
  if (numberValue == null) {
    return "-";
  }

  return formatPercentage(numberValue > 1 ? numberValue / 100 : numberValue);
};

const formatVideoMetricValue = (value: unknown) => {
  const numberValue = numberFromUnknown(value);
  if (numberValue != null) {
    return numberValue >= 0 && numberValue <= 1
      ? formatVideoPercent(numberValue)
      : formatSummaryNumber(numberValue, Number.isInteger(numberValue) ? 0 : 2);
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (typeof value === "string" && value.trim()) {
    return formatEmotionLabel(value);
  }

  return "-";
};

const formatVideoMetricLabel = (key: string) =>
  formatEmotionLabel(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2"));

const getVideoRecordEntries = (record: Record<string, unknown> | null) =>
  Object.entries(record ?? {}).filter(([, value]) => {
    if (value == null || value === "") {
      return false;
    }

    if (typeof value === "number" && !Number.isFinite(value)) {
      return false;
    }

    return true;
  });

const hasDisplayEmotion = (
  emotion?: SegmentEmotion | null,
): emotion is SegmentEmotion & { label: string } =>
  Boolean(emotion?.label?.trim() && emotion.label.trim().toLowerCase() !== "unknown");

const classForEmotion = (label: string) => {
  switch (label.trim().toLowerCase()) {
    case "happy":
    case "positive":
      return "emotion-positive";
    case "angry":
    case "frustrated":
    case "stress":
      return "emotion-alert";
    case "sad":
      return "emotion-sad";
    default:
      return "emotion-neutral";
  }
};

const emotionColor = (label: string) => {
  switch (label.trim().toLowerCase()) {
    case "happy":
    case "positive":
      return "#4c96f8";
    case "angry":
    case "frustrated":
    case "stress":
      return "#ff4f68";
    case "sad":
      return "#d59bea";
    default:
      return "#d59bea";
  }
};

const emotionValence = (label: string) => {
  switch (label.trim().toLowerCase()) {
    case "happy":
    case "positive":
      return 1;
    case "angry":
    case "frustrated":
    case "stress":
      return -1;
    case "sad":
      return -0.7;
    default:
      return 0;
  }
};

const emotionSignal = (emotion: SegmentEmotion) => {
  const scores = Object.entries(emotion.scores ?? {});
  if (scores.length > 0) {
    return Math.max(
      -1,
      Math.min(
        1,
        scores.reduce((signal, [label, score]) => signal + emotionValence(label) * score, 0),
      ),
    );
  }

  return (
    emotionValence(emotion.label ?? "unknown") *
    Math.max(0, Math.min(1, emotion.confidence ?? 0))
  );
};

const buildSmoothPath = (points: Array<{ x: number; y: number }>) => {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  return points.slice(0, -1).reduce((path, point, index) => {
    const previous = points[Math.max(0, index - 1)];
    const next = points[index + 1];
    const following = points[Math.min(points.length - 1, index + 2)];
    const controlStart = {
      x: point.x + (next.x - previous.x) / 6,
      y: point.y + (next.y - previous.y) / 6,
    };
    const controlEnd = {
      x: next.x - (following.x - point.x) / 6,
      y: next.y - (following.y - point.y) / 6,
    };
    return `${path} C ${controlStart.x.toFixed(1)} ${controlStart.y.toFixed(1)}, ${controlEnd.x.toFixed(1)} ${controlEnd.y.toFixed(1)}, ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
  }, `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`);
};

const getFriendlinessLabel = (value?: number | null) => {
  if (value == null) return "N/A";
  if (value <= 3) return "Low";
  if (value <= 6) return "Medium";
  if (value <= 8) return "Good";
  return "Excellent";
};

const isInProgressStatus = (value?: string | null) => {
  const normalized = value?.trim().toLowerCase();
  return normalized === "collecting" || normalized === "queued" || normalized === "processing" ||
    normalized === "inprogress" || normalized === "in_progress";
};

const updateProcessingCall = (call: CallSummary, detail: CallDetail) => {
  const qa = detail.qa;
  const updates = {
    status: detail.status,
    language: detail.language ?? call.language,
    completedUtc: detail.completedUtc ?? call.completedUtc,
    error: detail.error ?? call.error,
    sentiment: detail.sentiment ?? call.sentiment,
    satisfactionScore: detail.satisfactionScore ?? call.satisfactionScore,
    friendlinessScore: detail.friendlinessScore ?? call.friendlinessScore,
    qaScore: qa ? qa.score ?? null : call.qaScore,
    qaIsApplicable: qa ? qa.isApplicable ?? null : call.qaIsApplicable,
    qaStatus: qa ? qa.status ?? null : call.qaStatus,
    qaNotApplicableReason: qa ? qa.notApplicableReason ?? null : call.qaNotApplicableReason,
    qaEarnedPoints: qa ? qa.earnedPoints ?? null : call.qaEarnedPoints,
    qaPossiblePoints: qa ? qa.possiblePoints ?? null : call.qaPossiblePoints,
  } satisfies Partial<CallSummary>;

  const changed = (Object.keys(updates) as Array<keyof typeof updates>).some(
    (key) => updates[key] !== call[key],
  );
  return changed ? { ...call, ...updates } : call;
};

const isCompletedStatus = (value?: string | null) => value?.toLowerCase() === "completed";

const isTextConversation = (conversation?: Pick<CallSummary, "modality" | "source"> | null) =>
  conversation?.modality?.trim().toLowerCase() === "text" ||
  (!conversation?.modality && conversation?.source?.trim().toLowerCase() === "transcript");

const getConversationSourceLabel = (conversation?: Pick<CallSummary, "modality" | "source"> | null) =>
  isTextConversation(conversation) ? "Text" : "Voice";

const getProviderChannelLabel = (
  conversation?: Pick<CallSummary, "sourceProvider" | "sourceChannel"> | null,
) => [conversation?.sourceProvider?.trim(), conversation?.sourceChannel?.trim()].filter(Boolean).join(" · ");

const getTextConversationSegments = (detail?: CallDetail | null): SpeakerSegment[] => {
  if (!detail || !isTextConversation(detail)) return detail?.segments ?? [];
  if (detail.segments.length > 0) return detail.segments;

  return (detail.transcript ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line): SpeakerSegment => {
      const match = line.match(/^(CUSTOMER|AGENT)\s*:\s*(.*)$/i);
      const role = match?.[1]?.toUpperCase() as "CUSTOMER" | "AGENT" | undefined;
      return {
        speaker: role ?? "Message",
        role: role ?? "UNKNOWN",
        text: match ? match[2].trim() : line,
      };
    })
    .filter((segment) => segment.text);
};

const getPartySummary = (party?: { name?: string | null; externalId?: string | null; phone?: string | null } | null) => {
  if (!party) {
    return {
      primary: "N/A",
      meta: [] as string[],
    };
  }

  const primary = party.name?.trim() || party.externalId?.trim() || party.phone?.trim() || "N/A";
  const meta = [
    party.name?.trim() ? `Name: ${party.name.trim()}` : "",
    party.externalId?.trim() ? `External ID: ${party.externalId.trim()}` : "",
    party.phone?.trim() ? `Phone: ${party.phone.trim()}` : "",
  ].filter(Boolean);

  return { primary, meta };
};

const renderRedactedTranscript = (value: string) =>
  value.split(/(\[REDACTED\])/g).map((part, index) =>
    part === "[REDACTED]" ? (
      <span key={`redacted-${index}`} className="redacted-token">
        {part}
      </span>
    ) : (
      part
    ),
  );

const generateConversationId = () =>
  `conv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const generateKeywordRuleId = () =>
  `keyword-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const defaultKeywordRule = (): KeywordRule => ({
  id: generateKeywordRuleId(),
  phrase: "",
  alertLabel: "",
  actionText: "",
  color: "#ffc83d",
  enabled: true,
});

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const defaultHeaderGraphicConfig: HeaderGraphicConfig = {
  bars: ["positive_calls", "neutral_calls", "negative_calls"],
  summaries: ["avg_satisfaction", "avg_friendliness"],
};

const headerMetricOptions: Array<{ value: HeaderMetric; label: string }> = [
  { value: "total_calls", label: "Total calls" },
  { value: "completed_calls", label: "Completed calls" },
  { value: "failed_calls", label: "Failed calls" },
  { value: "in_progress_calls", label: "In-progress calls" },
  { value: "positive_calls", label: "Positive sentiment calls" },
  { value: "neutral_calls", label: "Neutral sentiment calls" },
  { value: "negative_calls", label: "Negative sentiment calls" },
  { value: "avg_satisfaction", label: "Average satisfaction" },
  { value: "avg_friendliness", label: "Average friendliness" },
  { value: "avg_qa", label: "Average QA score" },
];

const headerBarClassByMetric = (metric: HeaderMetric) => {
  switch (metric) {
    case "positive_calls":
    case "completed_calls":
    case "avg_friendliness":
    case "avg_qa":
      return "hero-bar-positive";
    case "neutral_calls":
    case "in_progress_calls":
    case "avg_satisfaction":
      return "hero-bar-neutral";
    case "negative_calls":
    case "failed_calls":
      return "hero-bar-negative";
    default:
      return "hero-bar-default";
  }
};

const CopyIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-copy">
    <path
      d="M9 9h9v11H9zM6 4h9v2H8v9H6z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ConversationSummaryIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-conversation-summary">
    <path
      d="M5 6.5h14v9H9l-4 3v-12Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const BurgerIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-burger">
    <path
      d="M4 7h16M4 12h16M4 17h16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

const PlayIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-playback">
    <path d="M8 5v14l11-7z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

const PauseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-playback">
    <path
      d="M8 5v14M16 5v14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const SpeakerIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-playback">
    <path
      d="M4 10v4h4l5 4V6l-5 4H4Zm12-1.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const MutedSpeakerIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-playback">
    <path
      d="M4 10v4h4l5 4V6l-5 4H4Zm12 0 5 5m0-5-5 5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const MoreIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-playback">
    <path
      d="M12 5.5h.01M12 12h.01M12 18.5h.01"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    />
  </svg>
);

const playbackBars = Array.from({ length: 98 }, (_, index) => {
  const primaryWave = Math.sin(index * 0.38) * 17;
  const secondaryWave = Math.cos(index * 0.17) * 11;
  const accent = index % 11 === 0 ? 15 : index % 7 === 0 ? 8 : 0;
  return Math.max(20, Math.min(76, Math.round(43 + primaryWave + secondaryWave + accent)));
});

const playbackToneFromSignal = (signal: number) => {
  if (signal > 0.16) {
    return "positive";
  }

  if (signal < -0.16) {
    return "negative";
  }

  return "neutral";
};

const playbackToneAtTime = (segments: SpeakerSegment[], milliseconds: number) => {
  const activeSegment = segments.find((segment) => {
    const startMs = segment.startMs ?? 0;
    const endMs = segment.endMs ?? startMs;
    return milliseconds >= startMs && milliseconds <= endMs && hasDisplayEmotion(segment.emotion);
  });

  if (activeSegment?.emotion && hasDisplayEmotion(activeSegment.emotion)) {
    return playbackToneFromSignal(emotionSignal(activeSegment.emotion));
  }

  const nearestSegment = segments
    .filter((segment): segment is SpeakerSegment & { emotion: SegmentEmotion & { label: string } } =>
      hasDisplayEmotion(segment.emotion),
    )
    .map((segment) => {
      const startMs = segment.startMs ?? 0;
      const endMs = segment.endMs ?? startMs;
      const midpointMs = (startMs + endMs) / 2;
      return {
        segment,
        distance: Math.abs(midpointMs - milliseconds),
      };
    })
    .sort((left, right) => left.distance - right.distance)[0];

  return nearestSegment
    ? playbackToneFromSignal(emotionSignal(nearestSegment.segment.emotion))
    : "neutral";
};

const ConversationPlayback = ({
  audioUrl,
  audioDownloadFileName,
  audioRef,
  segments,
  durationSeconds,
  playbackTimeSeconds,
  isPreparing,
  onPlaybackTimeChange,
}: {
  audioUrl: string;
  audioDownloadFileName?: string | null;
  audioRef: { current: HTMLAudioElement | null };
  segments: SpeakerSegment[];
  durationSeconds?: number | null;
  playbackTimeSeconds: number;
  isPreparing: boolean;
  onPlaybackTimeChange: (seconds: number) => void;
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showNativeControls, setShowNativeControls] = useState(false);
  const durationMs = Math.max((durationSeconds ?? 0) * 1000, 1000);
  const progressRatio = Math.max(0, Math.min(1, playbackTimeSeconds / (durationMs / 1000)));
  const durationLabel = formatTimestamp(durationMs);
  const currentLabel = formatTimestamp(playbackTimeSeconds * 1000);
  const audioUnavailable = !audioUrl;

  useEffect(() => {
    setIsPlaying(false);
    setIsMuted(false);
    setIsOptionsOpen(false);
    setPlaybackRate(1);
    setShowNativeControls(false);
  }, [audioUrl]);

  const handleTogglePlayback = () => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    if (audio.paused) {
      void audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const handleToggleMute = () => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    audio.muted = !audio.muted;
    setIsMuted(audio.muted);
  };

  const handlePlaybackRate = (rate: number) => {
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
    setPlaybackRate(rate);
  };

  const handleWaveformSeek = (event: MouseEvent<HTMLDivElement>) => {
    if (audioUnavailable) {
      return;
    }

    const bounds = event.currentTarget.getBoundingClientRect();
    const nextRatio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const nextSeconds = nextRatio * (durationMs / 1000);

    if (audioRef.current) {
      audioRef.current.currentTime = nextSeconds;
    }
    onPlaybackTimeChange(nextSeconds);
  };

  return (
    <section className="conversation-playback">
      <h4>Conversation Playback</h4>
      {audioUrl ? (
        <audio
          ref={audioRef}
          src={audioUrl}
          controls={showNativeControls}
          muted={isMuted}
          className={showNativeControls ? "audio-native-inline" : "audio-native-hidden"}
          onTimeUpdate={(event) => onPlaybackTimeChange(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => onPlaybackTimeChange(event.currentTarget.currentTime)}
          onPlay={(event) => {
            event.currentTarget.playbackRate = playbackRate;
            setIsPlaying(true);
          }}
          onPause={() => setIsPlaying(false)}
          onVolumeChange={(event) => setIsMuted(event.currentTarget.muted)}
          onRateChange={(event) => setPlaybackRate(event.currentTarget.playbackRate)}
          onEnded={() => {
            onPlaybackTimeChange(0);
            setIsPlaying(false);
          }}
        />
      ) : null}
      <div
        className={`playback-waveform ${audioUnavailable ? "playback-disabled" : ""}`}
        role="slider"
        aria-label="Conversation playback position"
        aria-valuemin={0}
        aria-valuemax={Math.round(durationMs / 1000)}
        aria-valuenow={Math.round(playbackTimeSeconds)}
        tabIndex={0}
        aria-disabled={audioUnavailable}
        onClick={handleWaveformSeek}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            const direction = event.key === "ArrowRight" ? 1 : -1;
            const nextSeconds = Math.max(
              0,
              Math.min(durationMs / 1000, playbackTimeSeconds + direction * 5),
            );
            if (audioRef.current) {
              audioRef.current.currentTime = nextSeconds;
            }
            onPlaybackTimeChange(nextSeconds);
          }
        }}
      >
        {playbackBars.map((height, index) => {
          const ratio = index / Math.max(1, playbackBars.length - 1);
          const barTimestampMs = ratio * durationMs;
          const tone = playbackToneAtTime(segments, barTimestampMs);
          return (
            <span
              key={`playback-bar-${index}`}
              className={`playback-bar playback-${tone}`}
              style={{ height: `${height}%` }}
            />
          );
        })}
        <span className="playback-cursor" style={{ left: `${progressRatio * 100}%` }} />
      </div>
      <div className="playback-controls">
        <span className="playback-time-badge">
          {currentLabel}-{durationLabel}
        </span>
        <button
          type="button"
          className="playback-icon-button playback-main-button"
          onClick={handleTogglePlayback}
          disabled={audioUnavailable}
          title={audioUrl ? (isPlaying ? "Pause" : "Play") : isPreparing ? "Preparing audio" : "Audio unavailable"}
          aria-label={isPlaying ? "Pause conversation" : "Play conversation"}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </button>
        <div className="playback-control-tail">
          <button
            type="button"
            className="playback-icon-button"
            aria-label={isMuted ? "Unmute playback" : "Mute playback"}
            title={isMuted ? "Unmute" : "Mute"}
            disabled={audioUnavailable}
            onClick={handleToggleMute}
          >
            {isMuted ? <MutedSpeakerIcon /> : <SpeakerIcon />}
          </button>
          <button
            type="button"
            className="playback-icon-button"
            aria-label="Playback options"
            title="Options"
            aria-expanded={isOptionsOpen}
            disabled={audioUnavailable}
            onClick={() => setIsOptionsOpen((current) => !current)}
          >
            <MoreIcon />
          </button>
          {isOptionsOpen ? (
            <div className="playback-options-menu" role="menu">
              <span>Speed</span>
              <div className="playback-rate-grid">
                {[0.75, 1, 1.25, 1.5].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    className={rate === playbackRate ? "is-active-rate" : ""}
                    onClick={() => handlePlaybackRate(rate)}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="playback-option-row"
                onClick={() => setShowNativeControls((current) => !current)}
              >
                {showNativeControls ? "Hide native controls" : "Show native controls"}
              </button>
              <a
                className="playback-option-row"
                href={audioUrl}
                download={audioDownloadFileName || true}
              >
                Download {audioDownloadFileName?.trim() || "audio"}
              </a>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
};

const DetailAccordion = ({
  title,
  children,
  className = "",
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) => (
  <details className={`detail-accordion ${className}`}>
    <summary>
      <span>{title}</span>
      <span className="detail-accordion-plus" aria-hidden="true">
        +
      </span>
    </summary>
    <div className="detail-accordion-body">{children}</div>
  </details>
);

const EyeLogo = () => (
  <img src={satisfaiEye} alt="satisfai" className="brand-eye" />
);

const RefreshIcon = ({ spinning = false }: { spinning?: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={`icon-refresh ${spinning ? "icon-refresh-spin" : ""}`}
  >
    <defs>
      <linearGradient id="refresh-ring" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#a78bfa" />
        <stop offset="1" stopColor="#4090f0" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="8" fill="none" stroke="url(#refresh-ring)" strokeWidth="2.6" />
  </svg>
);

const ExternalArrowIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="icon-extlink">
    <path
      d="M8 16 16 8M9 8h7v7"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const TrendArrow = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`icon-trend ${className}`}>
    <path
      d="M7 17 17 7M9 7h8v8"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const NavIcon = ({ name }: { name: AppNavKey }) => {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="nav-icon">
      {name === "dashboard" && (
        <path d="M4 20V9M10 20V4M16 20v-7M22 20H2" {...common} />
      )}
      {name === "reports" && (
        <path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7M2 20h20" {...common} />
      )}
      {name === "upload" && (
        <path d="M12 16V4m0 0 4 4m-4-4-4 4M4 18v2h16v-2" {...common} />
      )}
      {name === "record" && (
        <path
          d="M12 3a3 3 0 0 1 3 3v5a3 3 0 1 1-6 0V6a3 3 0 0 1 3-3ZM6 11a6 6 0 0 0 12 0M12 17v4"
          {...common}
        />
      )}
      {name === "keyword" && (
        <path
          d="M14 4 4 14l6 6 10-10V4zM16.5 7.5h.01"
          {...common}
        />
      )}
      {name === "grid" && (
        <path
          d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"
          {...common}
        />
      )}
      {name === "demo" && (
        <path
          d="M4 6h16v12H4zM8 21h8M12 18v3M8.5 10.5h.01M15.5 10.5h.01M9 14c1.8 1.4 4.2 1.4 6 0"
          {...common}
        />
      )}
      {name === "qa" && (
        <path
          d="M12 3a9 9 0 1 0 9 9M12 7v5l3 2M19 4v4m2-2h-4"
          {...common}
        />
      )}
      {name === "processing" && (
        <path d="M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10M9 4v4m5 2v4m-8 2v4" {...common} />
      )}
      {name === "agent-studio" && (
        <path d="M12 3v4M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM9 12v2m6-2v2M1 12v3m22-3v3" {...common} />
      )}
      {name === "workflow" && (
        <path
          d="M5 7h5m4 0h5M5 17h5m4 0h5M10 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM10 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0ZM12 9v6"
          {...common}
        />
      )}
      {name === "users" && (
        <path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM18 8v6m3-3h-6" {...common} />
      )}
      {name === "voice" && (
        <path d="M4 9v6M8 6v12M12 3v18M16 7v10M20 10v4" {...common} />
      )}
      {name === "text" && (
        <path d="M4 5h16v10H9l-5 4V5Zm4 4h8M8 12h5" {...common} />
      )}
      {name === "dataset" && (
        <path d="M4 4h16v16H4zM8 8h8M8 12h3M8 16h3m3-2 2 2 4-5" {...common} />
      )}
      {name === "logout" && (
        <path d="M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2M9 12h12m0 0-4-4m4 4-4 4" {...common} />
      )}
    </svg>
  );
};

const FriendlinessIndicator = ({ value }: { value?: number | null }) => {
  if (value == null) {
    return <span className="friendliness-value">N/A</span>;
  }

  const clampedValue = Math.max(1, Math.min(10, value));
  const label = getFriendlinessLabel(clampedValue);

  return (
    <div className="friendliness-inline">
      <span className="friendliness-value">{clampedValue}/10</span>
      <span className={`friendliness-label friendliness-${label.toLowerCase()}`}>{label}</span>
    </div>
  );
};

const SpeakerTrackGlyph = ({ kind, x, y }: { kind: string; x: number; y: number }) => {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  return (
    <g className="emotion-speaker-glyph" transform={`translate(${x} ${y})`}>
      {kind === "AGENT" ? (
        <>
          <path d="M7 8a5 5 0 0 1 10 0" {...common} />
          <path d="M5 10v2a2 2 0 0 0 2 2h1v-6H7a2 2 0 0 0-2 2Zm14 0v2a2 2 0 0 1-2 2h-1V8h1a2 2 0 0 1 2 2Z" {...common} />
          <path d="M14 18h-3a4 4 0 0 1-4-4" {...common} />
        </>
      ) : (
        <>
          <path d="M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" {...common} />
          <path d="M5 20a7 7 0 0 1 14 0" {...common} />
        </>
      )}
    </g>
  );
};

const EmotionalTimeline = ({
  segments,
  durationSeconds,
  playbackTimeSeconds,
  onSeek,
}: {
  segments: SpeakerSegment[];
  durationSeconds?: number | null;
  playbackTimeSeconds: number;
  onSeek: (startMs?: number | null) => void;
}) => {
  const emotionalSegments = segments.filter(
    (segment): segment is SpeakerSegment & { emotion: SegmentEmotion & { label: string } } =>
      hasDisplayEmotion(segment.emotion),
  );
  if (emotionalSegments.length === 0) {
    return <p className="emotion-timeline-empty">No emotional signals available for this call.</p>;
  }

  const getTrackKey = (segment: SpeakerSegment) =>
    segment.role && segment.role !== "UNKNOWN" ? segment.role : segment.speaker;
  const trackKeys = Array.from(new Set(emotionalSegments.map(getTrackKey))).sort((left, right) => {
    const priority = (key: string) => (key === "AGENT" ? 0 : key === "CUSTOMER" ? 1 : 2);
    return priority(left) - priority(right) || left.localeCompare(right);
  });
  const totalMs = Math.max(
    (durationSeconds ?? 0) * 1000,
    ...emotionalSegments.map((segment) => segment.endMs ?? segment.startMs ?? 0),
    1000,
  );
  const chartWidth = 880;
  const chartStart = 132;
  const chartEnd = chartWidth - 14;
  const plotWidth = chartEnd - chartStart;
  const trackHeight = 112;
  const trackTop = 32;
  const svgHeight = trackTop + trackKeys.length * trackHeight + 42;
  const toX = (milliseconds: number) => chartStart + (milliseconds / totalMs) * plotWidth;
  const cursorX = toX(Math.min(totalMs, Math.max(0, playbackTimeSeconds * 1000)));
  const tickCount = Math.max(1, Math.min(6, Math.ceil(totalMs / 60000)));

  return (
    <div className="emotion-timeline">
      <div className="emotion-timeline-legend" aria-hidden="true">
        <span className="emotion-legend-positive">Positive</span>
        <span className="emotion-legend-neutral">Neutral</span>
        <span className="emotion-legend-alert">Negative</span>
      </div>
      <svg
        viewBox={`0 0 ${chartWidth} ${svgHeight}`}
        role="img"
        aria-label="Emotional signals timeline separated by speaker"
      >
        {trackKeys.map((key, trackIndex) => {
          const baseline = trackTop + 46 + trackIndex * trackHeight;
          const speakerSegments = emotionalSegments
            .filter((segment) => getTrackKey(segment) === key)
            .sort((left, right) => (left.startMs ?? 0) - (right.startMs ?? 0));
          const dataPoints = speakerSegments.map((segment) => ({
            segment,
            x: toX(((segment.startMs ?? 0) + (segment.endMs ?? segment.startMs ?? 0)) / 2),
            y: baseline - emotionSignal(segment.emotion) * 25,
          }));
          const curvePoints = dataPoints.map(({ x, y }) => ({ x, y }));
          const gradientId = `emotion-flow-${key.replace(/[^a-z0-9_-]/gi, "-")}-${trackIndex}`;
          return (
            <g key={key}>
              <defs>
                <linearGradient id={gradientId} x1="0%" x2="100%">
                  {dataPoints.length === 0 ? (
                    <stop stopColor={emotionColor("neutral")} />
                  ) : (
                    dataPoints.map(({ segment, x }, index) => (
                      <stop
                        key={`${segment.emotion.label}-${index}`}
                        offset={`${((x - chartStart) / plotWidth) * 100}%`}
                        stopColor={emotionColor(segment.emotion.label)}
                      />
                    ))
                  )}
                </linearGradient>
              </defs>
              <SpeakerTrackGlyph kind={key} x={12} y={baseline - 42} />
              {[
                ["Positive", baseline - 25],
                ["Neutral", baseline],
                ["Negative", baseline + 25],
              ].map(([label, y]) => (
                <g key={`${key}-${label}`}>
                  <text className="emotion-scale-label" x={50} y={Number(y) + 4}>
                    {label}
                  </text>
                  <line
                    className="emotion-track-baseline"
                    x1={chartStart}
                    x2={chartEnd}
                    y1={Number(y)}
                    y2={Number(y)}
                  />
                </g>
              ))}
              {curvePoints.length > 1 ? (
                <>
                  <path
                    className="emotion-flow-shadow"
                    d={buildSmoothPath(curvePoints)}
                  />
                  <path
                    className="emotion-flow-line"
                    d={buildSmoothPath(curvePoints)}
                    stroke={`url(#${gradientId})`}
                  />
                </>
              ) : null}
              {dataPoints.map(({ segment, x, y }, index) => {
                const confidence =
                  typeof segment.emotion.confidence === "number"
                    ? ` ${formatPercentage(segment.emotion.confidence)}`
                    : "";
                const speakerLabel = key === "AGENT" ? "Agent" : key === "CUSTOMER" ? "Customer" : formatEmotionLabel(key);
                const description = `${speakerLabel}: ${formatEmotionLabel(segment.emotion.label)}${confidence} (${formatTimestamp(segment.startMs)} - ${formatTimestamp(segment.endMs)})`;
                return (
                  <rect
                    key={`${segment.startMs ?? 0}-${index}`}
                    className="emotion-flow-point"
                    x={x - 5}
                    y={y - 5}
                    width={10}
                    height={10}
                    rx={1.5}
                    fill={emotionColor(segment.emotion.label)}
                    role="button"
                    tabIndex={0}
                    aria-label={`${description}. Seek to segment.`}
                    onClick={() => onSeek(segment.startMs)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSeek(segment.startMs);
                      }
                    }}
                  >
                    <title>{description}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
        {Array.from({ length: tickCount + 1 }, (_, index) => {
          const tickMs = Math.min(totalMs, index * 60000);
          const x = toX(tickMs);
          return (
            <g key={`tick-${index}`}>
              <line
                className="emotion-timeline-grid"
                x1={x}
                x2={x}
                y1={trackTop - 12}
                y2={trackTop + trackKeys.length * trackHeight - 14}
              />
              <text className="emotion-timeline-tick" x={x} y={svgHeight - 6}>
                {formatTimestamp(tickMs)}
              </text>
            </g>
          );
        })}
        <line
          className="emotion-timeline-cursor"
          x1={cursorX}
          x2={cursorX}
          y1={trackTop - 12}
          y2={trackTop + trackKeys.length * trackHeight - 14}
        />
        <circle className="emotion-timeline-cursor-dot" cx={cursorX} cy={trackTop - 12} r={4} />
        <circle className="emotion-timeline-cursor-dot" cx={cursorX} cy={trackTop + trackKeys.length * trackHeight - 14} r={4} />
      </svg>
    </div>
  );
};

async function validateAudioFileSampleRate(file: File) {
  void file;
  return null;

  /*
  const fileName = file.name.toLowerCase();
  const mimeType = file.type.toLowerCase();

  if (!fileName.endsWith(".wav") && mimeType !== "audio/wav" && mimeType !== "audio/x-wav") {
    throw new Error(
      "Only WAV files are supported for client-side sample rate validation. Please upload a WAV file with at least 16000 Hz.",
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const sampleRate = readWavSampleRate(bytes);

  if (sampleRate < 16000) {
    throw new Error(
      `Audio sample rate is ${sampleRate} Hz. Please upload a file with at least 16000 Hz.`,
    );
  }

  return sampleRate;
  */
}

function App() {
  const {
    locale,
    t,
    setLocale,
    configureOptions,
    applyAuthenticatedLocale,
    enumLabel,
  } = useI18n();
  const [currentRoute, setCurrentRoute] = useState<AppRoute>(() =>
    getRouteFromPath(window.location.pathname, window.location.hash),
  );
  const [settings, setSettings] = useState<AppSettings>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return defaultSettings;

    try {
      const parsed = JSON.parse(saved) as Partial<AppSettings> & { token?: string };
      return hydrateAuthIdentity({
        ...defaultSettings,
        ...parsed,
        apiToken: parsed.apiToken ?? parsed.token ?? "",
        accessToken: parsed.accessToken ?? "",
      });
    } catch {
      return defaultSettings;
    }
  });
  const [draftSettings, setDraftSettings] = useState<AppSettings>(settings);
  const datasetWorkspaceRef = useRef<DatasetWorkspace | null>(null);
  const studioDirty = useRef(false);
  const confirmLeaveStudio = () => !studioDirty.current || window.confirm(t("Discard unsaved agent changes?"));
  useEffect(() => {
    const protectDatasetDrafts = (event: BeforeUnloadEvent) => {
      if (datasetWorkspaceRef.current?.drafts.size) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", protectDatasetDrafts);
    return () => window.removeEventListener("beforeunload", protectDatasetDrafts);
  }, []);
  const [filters, setFilters] = useState<CallFilters>(() => getDefaultFilters());
  const [calls, setCalls] = useState<CallSummary[]>([]);
  const [callsTotal, setCallsTotal] = useState<number | null>(null);
  const [callScoreSummary, setCallScoreSummary] = useState<CallScoreSummary | null>(null);
  const [sentimentTotals, setSentimentTotals] = useState<SentimentTotals>(emptySentimentTotals);
  const [callFilterOptions, setCallFilterOptions] = useState<CallFilterOptions>(
    emptyCallFilterOptions,
  );
  const [selectedId, setSelectedId] = useState<string>("");
  const [selectedConversationIds, setSelectedConversationIds] = useState<string[]>([]);
  const [detailPortalTarget, setDetailPortalTarget] = useState<HTMLDivElement | null>(null);
  const [detail, setDetail] = useState<CallDetail | null>(null);
  const [audioUrl, setAudioUrl] = useState<string>("");
  const [audioRequestedFor, setAudioRequestedFor] = useState<string>("");
  const [audioPendingFor, setAudioPendingFor] = useState<string>("");
  const [playbackTimeSeconds, setPlaybackTimeSeconds] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Enter your company ID and API token to get started.",
  );
  const [callsLoading, setCallsLoading] = useState(false);
  const gridRequestId = useRef(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [authChecking, setAuthChecking] = useState(false);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [authMode, setAuthMode] = useState<"user" | "partner">("user");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [isAuthorized, setIsAuthorized] = useState(false);
  const admin = isCompanyAdmin(settings);
  const read = (key: string) => permits(settings, key);
  const write = (key: string) => permits(settings, key, "write");
  const canSeeCalls = read("calls");
  const canReviewKnowledge = canSeeCalls && read("knowledgeChecks");
  const canOpenKnowledge = canReviewKnowledge || read("knowledgeBase");
  const canSeeDetails = canSeeCalls && read("calls.details");
  const canUpload = write("calls.upload");
  const canExportQa = read("exports.qa") && read("qaReviews");
  const showQaEditor = read("qaProfile.editor");
  const showQaScoring = read("qaProfile.scoring");
  const canConfigureQa = showQaEditor || showQaScoring;
  const canOpenQaWizard = showQaEditor && showQaScoring && read("qaProfile.wizard");
  const canManageQaScore = write("qaReviews.corrections");
  const canRunRecalculation = write("qaReviews.recalculation");
  const canManageProcessing = ["stt", "diarization", "redaction", "asrCorrection", "qaEvaluation", "analysis"]
    .some((stage) => read("processingSettings." + stage));
  const canManageStudio = read("agentStudio");
  const routeAllowed: Record<AppRoute, boolean> = {
    dashboard: canSeeCalls, reports: read("reports"), "qa-profile": canConfigureQa || canOpenKnowledge,
    "workflow-automations": read("workflows"), "user-management": read("users"), "access-groups": admin || read("users.groups"),
    "voice-connectors": read("voiceConnectors"), "text-connector-poc": read("textConnectors"),
    "dataset-studio": canSeeCalls && read("audio") && read("annotations"), "agent-studio": canManageStudio,
    "processing-settings": canManageProcessing, "demo-call": write("demoCalls"), account: true,
  };
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isRecordingModalOpen, setIsRecordingModalOpen] = useState(false);
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [copiedSection, setCopiedSection] = useState<string>("");
  const [isHeaderEditorOpen, setIsHeaderEditorOpen] = useState(false);
  const [isKeywordManagerOpen, setIsKeywordManagerOpen] = useState(false);
  const [isQaExportModalOpen, setIsQaExportModalOpen] = useState(false);
  const [isHeaderGraphicCollapsed, setIsHeaderGraphicCollapsed] = useState<boolean>(() => {
    const saved = localStorage.getItem(HEADER_GRAPHIC_COLLAPSED_STORAGE_KEY);
    return saved == null ? true : saved === "true";
  });
  const [headerGraphicConfig, setHeaderGraphicConfig] = useState<HeaderGraphicConfig>(() => {
    const saved = localStorage.getItem(HEADER_GRAPHIC_STORAGE_KEY);
    if (!saved) {
      return defaultHeaderGraphicConfig;
    }

    try {
      return { ...defaultHeaderGraphicConfig, ...(JSON.parse(saved) as Partial<HeaderGraphicConfig>) };
    } catch {
      return defaultHeaderGraphicConfig;
    }
  });
  const [keywordRules, setKeywordRules] = useState<KeywordRule[]>(() => {
    const saved = localStorage.getItem(KEYWORD_RULES_STORAGE_KEY);
    if (!saved) {
      return [];
    }

    try {
      const parsed = JSON.parse(saved) as KeywordRule[];
      return Array.isArray(parsed)
        ? parsed.map((rule) => ({
            ...rule,
            color: rule.color || "#ffc83d",
          }))
        : [];
    } catch {
      return [];
    }
  });
  const [transcriptCache, setTranscriptCache] = useState<Record<string, string>>({});
  const [uploadValidationMessage, setUploadValidationMessage] = useState<string>("");
  const [uploadErrorMessage, setUploadErrorMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [qaExportSubmitting, setQaExportSubmitting] = useState(false);
  const [csvExportSubmitting, setCsvExportSubmitting] = useState(false);
  const [recordingState, setRecordingState] = useState<"idle" | "recording" | "recorded">("idle");
  const [recordingDurationSeconds, setRecordingDurationSeconds] = useState(0);
  const [recordingErrorMessage, setRecordingErrorMessage] = useState("");
  const [recordedAudioUrl, setRecordedAudioUrl] = useState("");
  const [recordedAudioFile, setRecordedAudioFile] = useState<File | null>(null);
  const [recordingUploading, setRecordingUploading] = useState(false);
  const [qaProfile, setQaProfile] = useState<QaProfile | null>(null);
  const [qaReload, setQaReload] = useState(0);
  const [qaProfileLoading, setQaProfileLoading] = useState(false);
  const [qaProfileSaving, setQaProfileSaving] = useState(false);
  const [qaProfileError, setQaProfileError] = useState("");
  const [qaProfileSuccess, setQaProfileSuccess] = useState("");
  const [qaScoringSettings, setQaScoringSettings] = useState<QaScoringSettings | null>(null);
  const [qaScoringSettingsLoading, setQaScoringSettingsLoading] = useState(false);
  const [qaScoringSettingsSaving, setQaScoringSettingsSaving] = useState(false);
  const [qaScoringSettingsError, setQaScoringSettingsError] = useState("");
  const [qaScoringSettingsSuccess, setQaScoringSettingsSuccess] = useState("");
  const [qaRecalculating, setQaRecalculating] = useState(false);
  const [qaRecalculateError, setQaRecalculateError] = useState("");
  const qaRecalculationRef = useRef<AbortController | null>(null);
  useEffect(() => {
    setQaRecalculating(false);
    setQaRecalculateError("");
    return () => {
      qaRecalculationRef.current?.abort();
      qaRecalculationRef.current = null;
    };
  }, [currentRoute, selectedId, detail?.conversationId, isAuthorized, settings.baseUrl, settings.companyId, settings.accessToken]);
  const [textFinalizing, setTextFinalizing] = useState(false);
  const [textFinalizeError, setTextFinalizeError] = useState("");
  const [topbarAskQuestion, setTopbarAskQuestion] = useState("");
  const [topbarAskLoading, setTopbarAskLoading] = useState(false);
  const [topbarAskError, setTopbarAskError] = useState("");
  const [topbarAskHistory, setTopbarAskHistory] = useState<AskHistoryItem[]>([]);
  const [isTopbarAskOpen, setIsTopbarAskOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const diarizationContainerRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);
  const discardRecordingRef = useRef(false);
  const loadedUrlConversationIdRef = useRef("");
  const restoredAccessTokenRef = useRef("");
  const [uploadState, setUploadState] = useState(() =>
    createCallUploadDraft(generateConversationId()),
  );
  const [submissionProgress, setSubmissionProgress] = useState<SubmissionProgress>(
    emptySubmissionProgress,
  );

  const createDefaultUploadDraft = () =>
    createCallUploadDraft(generateConversationId());

  const isUnauthorizedError = (error: unknown) =>
    Boolean(
      error &&
        typeof error === "object" &&
        "status" in error &&
        (error as { status?: number }).status === 401,
    );

  const navigateTo = (route: AppRoute) => {
    if (currentRoute === "agent-studio" && (route === currentRoute || !confirmLeaveStudio())) return;
    const nextPath =
      route === "agent-studio"
        ? "/agent-studio"
        : route === "dataset-studio"
        ? "/dataset-studio"
        : route === "processing-settings"
        ? "/admin/processing-settings"
        : route === "qa-profile"
        ? "/settings/qa-profile"
        : route === "workflow-automations"
          ? "/settings/workflow-automations"
          : route === "demo-call"
            ? "/democall"
            : route === "access-groups"
              ? "/admin/access-groups"
            : route === "user-management"
              ? "/admin/users"
            : route === "voice-connectors"
              ? "/admin/voice-connectors"
            : route === "text-connector-poc"
              ? "/admin/text-connectors"
            : route === "account"
              ? "/account"
            : route === "reports"
              ? "/reports"
            : "/";
    window.history.pushState({}, "", nextPath);
    setCurrentRoute(route);
    // Pick up on-demand checks when the reviewer returns from the QA profile.
    if (currentRoute === "qa-profile" && route === "dashboard" && canReviewKnowledge) {
      void refreshCalls(settings);
    }
  };

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, permissions: undefined }));
    setDraftSettings(settings);
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    void fetchLocalizationOptions(settings.baseUrl || defaultSettings.baseUrl)
      .then((nextOptions) => {
        if (!cancelled) configureOptions(nextOptions);
      })
      .catch(() => {
        // The provider keeps its validated built-in English/Armenian/Russian fallback.
      });
    return () => {
      cancelled = true;
    };
  }, [configureOptions, settings.baseUrl]);

  useEffect(() => {
    localStorage.setItem(HEADER_GRAPHIC_STORAGE_KEY, JSON.stringify(headerGraphicConfig));
  }, [headerGraphicConfig]);

  useEffect(() => {
    localStorage.setItem(
      HEADER_GRAPHIC_COLLAPSED_STORAGE_KEY,
      String(isHeaderGraphicCollapsed),
    );
  }, [isHeaderGraphicCollapsed]);

  useEffect(() => {
    localStorage.setItem(KEYWORD_RULES_STORAGE_KEY, JSON.stringify(keywordRules));
  }, [keywordRules]);

  useEffect(() => {
    document.documentElement.dataset.theme = "light";
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const next = getRouteFromPath(window.location.pathname, window.location.hash);
      if (currentRoute === "agent-studio" && next !== currentRoute && !confirmLeaveStudio()) {
        window.history.pushState({}, "", "/agent-studio");
        return;
      }
      setCurrentRoute(next);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [currentRoute, t]);

  useEffect(
    () => () => {
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }
    },
    [recordedAudioUrl],
  );

  useEffect(() => {
    if (recordingState !== "recording") {
      return;
    }

    const timer = window.setInterval(() => {
      if (recordingStartedAtRef.current != null) {
        setRecordingDurationSeconds(
          Math.max(0, Math.floor((Date.now() - recordingStartedAtRef.current) / 1000)),
        );
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [recordingState]);

  useEffect(() => {
    setDetailPortalTarget(null);
  }, [selectedId]);

  useEffect(() => {
    setTranscriptCache({});
  }, [settings.companyId]);

  useEffect(() => {
    if (!isAuthorized || !canSeeDetails || keywordRules.length === 0 || calls.length === 0) {
      return;
    }

    const missingIds = calls
      .map((call) => call.conversationId)
      .filter((conversationId) => transcriptCache[conversationId] == null);

    if (missingIds.length === 0) {
      return;
    }

    let cancelled = false;

    const hydrateTranscriptCache = async () => {
      for (const conversationId of missingIds) {
        if (cancelled) {
          return;
        }

        try {
          const nextDetail = await fetchCallDetail(settings, conversationId);
          if (!cancelled) {
            setTranscriptCache((current) => ({
              ...current,
              [conversationId]: nextDetail.transcript?.trim() ?? "",
            }));
          }
        } catch (error) {
          if (!cancelled && isUnauthorizedError(error)) {
            handleUnauthorizedSession();
            return;
          }

          if (!cancelled) {
            setTranscriptCache((current) => ({
              ...current,
              [conversationId]: "",
            }));
          }
        }
      }
    };

    void hydrateTranscriptCache();

    return () => {
      cancelled = true;
    };
  }, [calls, isAuthorized, keywordRules, settings, transcriptCache]);

  useEffect(() => {
    if (!settings.companyId) {
      restoredAccessTokenRef.current = "";
      setIsAuthorized(false);
      return;
    }

    if (settings.accessToken) {
      if (restoredAccessTokenRef.current === settings.accessToken) {
        setIsAuthorized(true);
        return;
      }

      let cancelled = false;
      const restoreCurrentUser = async () => {
        setAuthChecking(true);
        try {
          if (settings.apiToken) {
            restoredAccessTokenRef.current = settings.accessToken;
            applyAuthenticatedLocale(settings.preferredLocale);
            setIsAuthorized(true);
            return;
          }
          const currentUser = await fetchCurrentUser(settings);
          if (cancelled) return;
          const preferredLocale = currentUser.preferredLocale ?? "en";
          restoredAccessTokenRef.current = settings.accessToken;
          applyAuthenticatedLocale(preferredLocale);
          setSettings((current) => ({ ...current, ...currentUser, preferredLocale }));
          setIsAuthorized(true);
        } catch (error) {
          if (cancelled) return;
          restoredAccessTokenRef.current = "";
          if (isUnauthorizedError(error)) {
            handleUnauthorizedSession();
          } else {
            setIsAuthorized(false);
            setErrorMessage(
              error instanceof Error ? error.message : "Unable to restore your session.",
            );
          }
        } finally {
          if (!cancelled) setAuthChecking(false);
        }
      };
      void restoreCurrentUser();
      return () => {
        cancelled = true;
      };
    }

    if (!settings.apiToken) {
      restoredAccessTokenRef.current = "";
      setIsAuthorized(false);
      return;
    }

    let cancelled = false;
    const checkAuthorization = async () => {
      setAuthChecking(true);
      try {
        const authorizedSettings = await authorizeSettings(settings);
        if (!cancelled) {
          restoredAccessTokenRef.current = authorizedSettings.accessToken;
          applyAuthenticatedLocale(authorizedSettings.preferredLocale);
          setSettings(authorizedSettings);
          setIsAuthorized(true);
          setStatusMessage(
            authorizedSettings.companyName
              ? t("Authorization successful for {{company}}.", { company: authorizedSettings.companyName })
              : t("Authorization successful."),
          );
        }
      } catch {
        if (!cancelled) setIsAuthorized(false);
      } finally {
        if (!cancelled) setAuthChecking(false);
      }
    };
    void checkAuthorization();
    return () => {
      cancelled = true;
    };
  }, [applyAuthenticatedLocale, settings]);

  useEffect(() => {
    if (!isAuthorized || !canSeeCalls) {
      return;
    }

    const conversationId = getUrlConversationId();
    if (conversationId) {
      const nextFilters = {
        ...filters,
        conversationId,
        page: 1,
      };
      setFilters(nextFilters);
      void refreshCalls(settings, { silent: true, filtersOverride: nextFilters });
      return;
    }

    void refreshCalls(settings, { silent: true });
  }, [isAuthorized, canSeeCalls]);

  useEffect(() => {
    if (!isAuthorized || !canSeeCalls) {
      setCallFilterOptions(emptyCallFilterOptions);
      return;
    }

    let cancelled = false;

    const loadCallFilterOptions = async () => {
      try {
        const nextOptions = await fetchCallFilterOptions(settings);
        if (!cancelled) {
          setCallFilterOptions(nextOptions);
        }
      } catch (error) {
        if (!cancelled && isUnauthorizedError(error)) {
          handleUnauthorizedSession();
          return;
        }

        if (!cancelled) {
          setErrorMessage(
            error instanceof Error ? error.message : "Unable to load call filter options.",
          );
        }
      }
    };

    void loadCallFilterOptions();

    return () => {
      cancelled = true;
    };
  }, [isAuthorized, settings]);

  useEffect(() => {
    if (!isAuthorized || !showQaScoring) {
      setQaScoringSettings(null);
      setQaScoringSettingsLoading(false);
      setQaScoringSettingsSaving(false);
      setQaScoringSettingsError("");
      setQaScoringSettingsSuccess("");
      return;
    }

    let cancelled = false;

    const loadQaScoringSettings = async () => {
      setQaScoringSettingsLoading(true);
      setQaScoringSettingsError("");
      setQaScoringSettingsSuccess("");

      try {
        const scoringSettingsResult = await fetchQaScoringSettings(settings);
        if (!cancelled) {
          setQaScoringSettings(scoringSettingsResult);
        }
      } catch (error) {
        if (!cancelled) {
          if (isUnauthorizedError(error)) {
            handleUnauthorizedSession();
            return;
          }

          setQaScoringSettingsError(
            error instanceof Error
              ? error.message
              : "Unable to load QA scoring settings.",
          );
        }
      } finally {
        if (!cancelled) {
          setQaScoringSettingsLoading(false);
        }
      }
    };

    void loadQaScoringSettings();

    return () => {
      cancelled = true;
    };
  }, [isAuthorized, settings, qaReload]);

  useEffect(() => {
    if (!isAuthorized || !showQaEditor || currentRoute !== "qa-profile") {
      return;
    }

    let cancelled = false;

    const loadQaProfile = async () => {
      setQaProfileLoading(true);
      setQaProfileError("");
      setQaProfileSuccess("");

      try {
        const profileResult = await fetchQaProfile(settings);
        if (!cancelled) {
          setQaProfile(profileResult);
        }
      } catch (error) {
        if (!cancelled) {
          if (isUnauthorizedError(error)) {
            handleUnauthorizedSession();
            return;
          }

          setQaProfileError(
            error instanceof Error ? error.message : "Unable to load QA profile.",
          );
        }
      } finally {
        if (!cancelled) {
          setQaProfileLoading(false);
        }
      }
    };

    void loadQaProfile();

    return () => {
      cancelled = true;
    };
  }, [currentRoute, isAuthorized, settings, qaReload]);

  useEffect(
    () => () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    },
    [audioUrl],
  );

  useEffect(() => {
    if (!isAuthorized || !canSeeDetails) {
      return;
    }

    const conversationIds = new Set<string>();
    if (currentRoute === "dashboard") {
      for (const call of calls) {
        if (isInProgressStatus(call.status)) conversationIds.add(call.conversationId);
      }
      if (detail?.conversationId === selectedId && isInProgressStatus(detail.status)) {
        conversationIds.add(selectedId);
      }
    }
    const submissionId = submissionProgress.conversationId;
    if (submissionId && isInProgressStatus(submissionProgress.stage)) {
      conversationIds.add(submissionId);
    }

    if (conversationIds.size === 0) {
      return;
    }

    let cancelled = false;
    const poll = async () => {
      const results = await Promise.allSettled(
        Array.from(conversationIds, (conversationId) => fetchCallDetail(settings, conversationId)),
      );
      if (cancelled) return;

      const updates = new Map<string, CallDetail>();
      for (const result of results) {
        if (result.status === "fulfilled") {
          const nextDetail = result.value;
          if (conversationIds.has(nextDetail.conversationId) && nextDetail.status !== "Unknown") {
            updates.set(nextDetail.conversationId, nextDetail);
          }
        } else if (isUnauthorizedError(result.reason)) {
          handleUnauthorizedSession();
          return;
        }
      }

      if (updates.size > 0) {
        setCalls((current) => {
          const next = current.map((call) => {
            const update = updates.get(call.conversationId);
            return update && isInProgressStatus(call.status)
              ? updateProcessingCall(call, update)
              : call;
          });
          return next.some((call, index) => call !== current[index]) ? next : current;
        });

        const selectedUpdate = updates.get(selectedId);
        if (selectedUpdate) {
          setDetail((current) => {
            if (current?.conversationId !== selectedId || !isInProgressStatus(current.status)) {
              return current;
            }

            const changed = current.status !== selectedUpdate.status ||
              current.language !== selectedUpdate.language ||
              current.source !== selectedUpdate.source ||
              current.error !== selectedUpdate.error ||
              current.transcript !== selectedUpdate.transcript ||
              current.textLastMessageAt !== selectedUpdate.textLastMessageAt;
            return changed ? selectedUpdate : current;
          });
        }

        setTranscriptCache((current) => {
          let next = current;
          for (const [conversationId, update] of updates) {
            if (conversationId !== selectedId && current[conversationId] == null) continue;
            const transcript = update.transcript?.trim() ?? "";
            if (current[conversationId] !== transcript) {
              if (next === current) next = { ...current };
              next[conversationId] = transcript;
            }
          }
          return next;
        });

        const submissionUpdate = updates.get(submissionId);
        if (submissionUpdate) {
          setSubmissionProgress((current) => updateSubmissionProgress(current, submissionUpdate));
        }
      }

      timer = window.setTimeout(poll, 5000);
    };
    let timer = window.setTimeout(poll, 5000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isAuthorized,
    currentRoute,
    calls,
    detail?.conversationId,
    detail?.status,
    selectedId,
    settings,
    submissionProgress.conversationId,
    submissionProgress.stage,
  ]);

  useEffect(() => {
    const { conversationId, stage } = submissionProgress;
    if (stage === "processing") {
      setStatusMessage(`Analysis is processing for ${conversationId}.`);
    } else if (stage === "completed") {
      setStatusMessage(`Analysis completed for ${conversationId}.`);
    } else if (stage === "failed") {
      setStatusMessage(`Analysis failed for ${conversationId}.`);
    }
  }, [submissionProgress.conversationId, submissionProgress.stage]);

  useEffect(() => {
    if (
      !read("audio") ||
      !selectedId ||
      detail?.conversationId !== selectedId ||
      detail.status !== "Completed" ||
      isTextConversation(detail) ||
      (submissionProgress.conversationId === selectedId &&
        submissionProgress.source === "transcript") ||
      audioUrl ||
      audioLoading ||
      audioRequestedFor === selectedId
    ) {
      return;
    }

    setAudioRequestedFor(selectedId);
    void handleAudioLoad(selectedId);
  }, [
    settings,
    selectedId,
    detail,
    audioUrl,
    audioLoading,
    audioRequestedFor,
    submissionProgress.conversationId,
    submissionProgress.source,
  ]);

  const canQueryApi = useMemo(
    () => Boolean(settings.baseUrl && settings.companyId && settings.accessToken),
    [settings],
  );
  const activeQaScoreMaximum =
    qaScoringSettings?.qaScoreMaximum ??
    qaProfile?.qaScoreMaximum ??
    DEFAULT_QA_SCORE_MAXIMUM;
  const activeQaScoringMode =
    qaScoringSettings?.qaScoringMode ??
    qaProfile?.qaScoringMode ??
    DEFAULT_QA_SCORING_MODE;

  const updateCallFilters = (patch: Partial<CallFilters>) => {
    setFilters((current) => ({
      ...current,
      ...patch,
      page: 1,
    }));
  };

  const updateMultiFilter = (
    pluralKey:
      | "agentNames"
      | "agentExternalIds"
      | "agentPhones"
      | "customerNames"
      | "customerExternalIds"
      | "customerPhones",
    legacyKey:
      | "agentName"
      | "agentExternalId"
      | "agentPhone"
      | "customerName"
      | "customerExternalId"
      | "customerPhone",
    values: string[],
  ) => {
    setFilters((current) => ({
      ...current,
      [pluralKey]: uniqueTextValues(values),
      [legacyKey]: "",
      page: 1,
    }));
  };

  const refreshCalls = async (
    activeSettings: AppSettings = settings,
    options?: { silent?: boolean; filtersOverride?: CallFilters; signal?: AbortSignal },
  ) => {
    if (!activeSettings.baseUrl || !activeSettings.companyId || !activeSettings.accessToken) {
      setErrorMessage("Authorize with a company ID and API token before loading calls.");
      return;
    }

    const requestId = ++gridRequestId.current;
    const superseded = () => requestId !== gridRequestId.current || options?.signal?.aborted;
    if (!options?.silent) {
      setCallsLoading(true);
      setErrorMessage("");
    }

    try {
      const activeFilters = options?.filtersOverride ?? filters;
      const result = await fetchCalls(activeSettings, activeFilters);
      if (superseded()) return;
      const nextCalls = result.items;
      setCalls(nextCalls);
      setCallsTotal(result.total);
      setCallScoreSummary(result.scoreSummary ?? null);

      const sentimentTotalEntries = await Promise.allSettled(
        SENTIMENT_TOTAL_KEYS.map(async (sentiment) => {
          const sentimentResult = await fetchCalls(activeSettings, {
            ...activeFilters,
            page: 1,
            pageSize: 1,
            sentiment,
          });
          return [sentiment, sentimentResult.total] as const;
        }),
      );
      if (superseded()) return;
      const nextSentimentTotals = { ...emptySentimentTotals };

      sentimentTotalEntries.forEach((entry) => {
        if (entry.status === "fulfilled") {
          const [sentiment, total] = entry.value;
          nextSentimentTotals[sentiment] = total;
        } else if (isUnauthorizedError(entry.reason)) {
          throw entry.reason;
        }
      });
      setSentimentTotals(nextSentimentTotals);

      setSelectedConversationIds((current) =>
        current.filter((conversationId) =>
          nextCalls.some(
            (call) => call.conversationId === conversationId && isCompletedStatus(call.status),
          ),
        ),
      );
      if (!options?.silent) {
        setStatusMessage(
          result.total > nextCalls.length
            ? t("Loaded {{shown}} of {{total}} calls.", {
                shown: formatSummaryNumber(nextCalls.length, 0),
                total: formatSummaryNumber(result.total, 0),
              })
            : t(nextCalls.length === 1 ? "Loaded {{count}} call." : "Loaded {{count}} calls.", {
                count: formatSummaryNumber(nextCalls.length, 0),
              }),
        );
      }

      if (selectedId && !nextCalls.some((call) => call.conversationId === selectedId)) {
        setSelectedId("");
        setDetail(null);
      }
    } catch (error) {
      if (superseded()) return;
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      if (!options?.silent) {
        if (options?.filtersOverride && options.filtersOverride.onlyKnowledgeIssues !== filters.onlyKnowledgeIssues) {
          setFilters(current => ({ ...current, onlyKnowledgeIssues: filters.onlyKnowledgeIssues, page: filters.page }));
        }
        setErrorMessage(error instanceof Error ? error.message : "Unable to load calls.");
      }
    } finally {
      if (requestId === gridRequestId.current) setCallsLoading(false);
    }
  };

  const handleSettingsSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMessage("");
    setAuthChecking(true);
    setStatusMessage("Checking authorization...");

    try {
      const session =
        authMode === "user"
          ? await loginUser(draftSettings, loginEmail, loginPassword)
          : await authorizeSettings({
              ...draftSettings,
              accessToken: "",
            });
      const authorizedSettings = authMode === "user"
        ? { ...session, ...await fetchCurrentUser(session) } : session;
      restoredAccessTokenRef.current = authorizedSettings.accessToken;
      const preferredLocale = authorizedSettings.preferredLocale ?? "en";
      applyAuthenticatedLocale(preferredLocale, locale);
      setSettings(authorizedSettings);
      setLoginPassword("");
      setIsAuthorized(true);
      setStatusMessage(
        authorizedSettings.companyName
          ? t("Authorization successful for {{company}}. Loading dashboard...", {
              company: authorizedSettings.companyName,
            })
          : t("Authorization successful. Loading dashboard..."),
      );
    } catch (error) {
      setIsAuthorized(false);
      setErrorMessage(error instanceof Error ? error.message : "Authorization failed.");
    } finally {
      setAuthChecking(false);
    }
  };

  const handleLoadDetail = async (conversationId: string, options?: { silent?: boolean }) => {
    if (!canSeeDetails) return;
    setSelectedId(conversationId);
    if (!options?.silent) {
      setDetailLoading(true);
      setErrorMessage("");
      setTextFinalizeError("");
    }

    if (!options?.silent && audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl("");
    }
    if (!options?.silent) {
      setPlaybackTimeSeconds(0);
    }
    if (!options?.silent) {
      setAudioRequestedFor("");
      setAudioPendingFor("");
    }

    try {
      const nextDetail = await fetchCallDetail(settings, conversationId);
      setDetail(nextDetail);
      setSubmissionProgress((current) => updateSubmissionProgress(current, nextDetail));
      setTranscriptCache((current) => ({
        ...current,
        [conversationId]: nextDetail.transcript?.trim() ?? "",
      }));
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      if (!options?.silent) {
        setErrorMessage(error instanceof Error ? error.message : "Unable to load call details.");
        setDetail(null);
      }
    } finally {
      if (!options?.silent) {
        setDetailLoading(false);
      }
    }
  };

  const handleFinalizeTextConversation = async () => {
    if (
      !detail?.conversationId ||
      !detail.textConnectorAccountId ||
      detail.status.trim().toLowerCase() !== "collecting" ||
      textFinalizing
    ) {
      return;
    }

    setTextFinalizing(true);
    setTextFinalizeError("");
    try {
      await finalizeTextConnectorConversation(
        settings,
        detail.textConnectorAccountId,
        detail.conversationId,
      );
      setStatusMessage(`Conversation ${detail.conversationId} was finalized and queued for analysis.`);
      await refreshCalls(settings, { silent: true });
      await handleLoadDetail(detail.conversationId, { silent: true });
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }
      setTextFinalizeError(
        error instanceof Error
          ? error.message
          : "Unable to finalize this text conversation.",
      );
    } finally {
      setTextFinalizing(false);
    }
  };

  const handleAskCompanyCalls = async (
    question: string,
    options: { maxCalls: number; useSemanticSearch: boolean },
  ) => {
    try {
      return await askCompanyCalls(settings, filters, {
        question,
        responseLocale: locale,
        maxCalls: options.maxCalls,
        useSemanticSearch: options.useSemanticSearch,
        semanticMaxCalls: 75,
      });
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
      }

      throw error;
    }
  };

  const handleAskSingleCall = async (question: string) => {
    if (!detail?.conversationId) {
      throw new Error("Select a call before asking about it.");
    }

    try {
      return await askSingleCall(settings, detail.conversationId, question, locale);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
      }

      throw error;
    }
  };

  const handleTopbarAsk = async () => {
    const question = topbarAskQuestion.trim();
    if (!question || topbarAskLoading || !canQueryApi) {
      return;
    }

    setTopbarAskLoading(true);
    setTopbarAskError("");
    setIsTopbarAskOpen(true);

    try {
      const response = detail?.conversationId
        ? await handleAskSingleCall(question)
        : await handleAskCompanyCalls(question, { maxCalls: 25, useSemanticSearch: false });
      setTopbarAskHistory((current) => [
        {
          id: `${Date.now()}-${current.length}`,
          question,
          response,
        },
        ...current,
      ]);
      setTopbarAskQuestion("");
    } catch (error) {
      setTopbarAskError(error instanceof Error ? error.message : "Unable to answer this question.");
      setIsTopbarAskOpen(true);
    } finally {
      setTopbarAskLoading(false);
    }
  };

  const handleLanguageChange = async (nextLocale: LocaleCode) => {
    if (nextLocale === locale || languageSaving) return;
    const previousLocale = locale;

    if (!isAuthorized || !settings.accessToken || settings.apiToken) {
      setLocale(nextLocale);
      return;
    }

    setLanguageSaving(true);
    try {
      const persistedLocale = await persistLocaleOptimistically({
        previousLocale,
        nextLocale,
        applyLocale: setLocale,
        persist: (candidate) => updatePreferredLocale(settings, candidate),
      });
      setSettings((current) => ({ ...current, preferredLocale: persistedLocale }));
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
      } else {
        setErrorMessage(
          t("Language preference could not be saved. Your previous language was restored."),
        );
      }
    } finally {
      setLanguageSaving(false);
    }
  };

  const handleOpenEvidenceCall = (conversationId: string) => {
    const nextFilters = {
      ...filters,
      conversationId,
      page: 1,
    };
    const searchParams = new URLSearchParams(window.location.search);
    searchParams.set("conversationId", conversationId);
    searchParams.delete("view");
    window.history.pushState({}, "", `${window.location.pathname}?${searchParams.toString()}`);
    loadedUrlConversationIdRef.current = conversationId;
    setFilters(nextFilters);
    void (async () => {
      await refreshCalls(settings, { filtersOverride: nextFilters });
      await handleLoadDetail(conversationId);
    })();
  };

  useEffect(() => {
    if (!isAuthorized || !canSeeCalls || currentRoute !== "dashboard") {
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);
    const conversationId = getUrlConversationId();
    const shouldOpenDetail = canSeeDetails && searchParams.get("view") !== "grid";

    if (!conversationId) {
      return;
    }

    if (
      loadedUrlConversationIdRef.current === conversationId &&
      filters.conversationId === conversationId
    ) {
      return;
    }

    loadedUrlConversationIdRef.current = conversationId;
    const nextFilters = {
      ...filters,
      conversationId,
      page: 1,
    };

    setFilters(nextFilters);
    if (!shouldOpenDetail) {
      setSelectedId("");
      setDetail(null);
      setDetailPortalTarget(null);
    }
    void (async () => {
      await refreshCalls(settings, { filtersOverride: nextFilters });
      if (shouldOpenDetail) {
        await handleLoadDetail(conversationId);
      }
    })();
  }, [currentRoute, filters, isAuthorized, settings]);

  const handleCloseDetail = () => {
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }

    setSelectedId("");
    setDetail(null);
    setDetailPortalTarget(null);
    setAudioUrl("");
    setAudioRequestedFor("");
    setAudioPendingFor("");
    setPlaybackTimeSeconds(0);
  };

  const handleRowClick = (conversationId: string, event?: MouseEvent<HTMLDivElement>) => {
    if (event && window.getSelection()?.toString()) {
      return;
    }

    if (selectedId === conversationId) {
      handleCloseDetail();
      return;
    }

    void handleLoadDetail(conversationId);
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>, conversationId: string) => {
    if (event.target !== event.currentTarget) {
      return;
    }

    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }

    event.preventDefault();
    handleRowClick(conversationId);
  };

  const handlePageChange = (nextPage: number) => {
    const nextFilters = {
      ...filters,
      page: Math.max(1, nextPage),
    };

    setFilters(nextFilters);
    void refreshCalls(settings, { filtersOverride: nextFilters });
  };

  const handleSaveQaProfile = async (profile: QaProfile) => {
    setQaProfileSaving(true);
    setQaProfileError("");
    setQaProfileSuccess("");

    try {
      const savedProfile = await saveQaProfile(settings, profile);
      setQaProfile(savedProfile);
      setQaProfileSuccess("QA profile saved successfully.");
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      setQaProfileError(error instanceof Error ? error.message : "Unable to save QA profile.");
    } finally {
      setQaProfileSaving(false);
    }
  };

  const handleSaveQaScoringSettings = async (
    update: QaScoringSettingsUpdate,
  ) => {
    setQaScoringSettingsSaving(true);
    setQaScoringSettingsError("");
    setQaScoringSettingsSuccess("");

    try {
      const savedSettings = await saveQaScoringSettings(settings, update);
      setQaScoringSettings(savedSettings);
      setQaScoringSettingsSuccess("QA scoring settings saved successfully.");
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      setQaScoringSettingsError(
        error instanceof Error ? error.message : "Unable to save QA scoring settings.",
      );
    } finally {
      setQaScoringSettingsSaving(false);
    }
  };

  const handleRecalculateQa = async () => {
    if (!detail?.conversationId || detail.conversationId !== selectedId || qaRecalculationRef.current) {
      return;
    }
    if (!canRunRecalculation) {
      setQaRecalculateError(t("Administrator access is required to recalculate QA scores."));
      return;
    }

    const controller = new AbortController();
    qaRecalculationRef.current = controller;
    const { signal } = controller;
    setQaRecalculating(true);
    setQaRecalculateError("");

    try {
      const nextQa = await recalculateQaScore(settings, detail.conversationId, signal, locale, detail.qa ?? null);
      if (signal.aborted) return;
      if (!nextQa) {
        setQaRecalculateError(t("Unable to confirm the QA result. Refresh the call in a few minutes before trying again."));
        return;
      }
      setDetail((current) => current?.conversationId === detail.conversationId ? { ...current, qa: nextQa } : current);
      setCalls((current) =>
        current.map((call) =>
          call.conversationId === detail.conversationId
            ? {
                ...call,
                qaScore: nextQa.score ?? null,
                qaIsApplicable: nextQa.isApplicable ?? null,
                qaStatus: nextQa.status ?? null,
                qaNotApplicableReason: nextQa.notApplicableReason ?? null,
                qaEarnedPoints: nextQa.earnedPoints ?? null,
                qaPossiblePoints: nextQa.possiblePoints ?? null,
              }
            : call,
        ),
      );
      if (nextQa.score != null) {
        setStatusMessage(t("QA score recalculated: {{score}}.", {
          score: formatQaScore(nextQa.score, activeQaScoreMaximum),
        }));
      }
      await refreshCalls(settings, { silent: true, signal });
    } catch (error) {
      if (signal.aborted) return;
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      setQaRecalculateError(
        error instanceof Error && error.message.length <= 540 && !/[<>]|&lt;/i.test(error.message)
          ? error.message : t("Unable to recalculate QA score."),
      );
    } finally {
      if (qaRecalculationRef.current === controller) {
        qaRecalculationRef.current = null;
        setQaRecalculating(false);
      }
    }
  };

  const handleSaveManualQa = async (
    reason: string,
    questionResults: import("./types").QaQuestionCorrection[],
  ) => {
    if (!detail?.conversationId) {
      return;
    }
    if (!canManageQaScore) {
      throw Object.assign(
        new Error("Administrator access is required to edit QA questionnaires."),
        { status: 403 },
      );
    }

    const updatedQa = await updateQaScore(
      settings,
      detail.conversationId,
      reason,
      questionResults,
    );
    if (!updatedQa) {
      throw new Error("The server did not return the updated QA questionnaire.");
    }

    setDetail((current) => current ? { ...current, qa: updatedQa } : current);
    setCalls((current) =>
      current.map((call) =>
        call.conversationId === detail.conversationId
          ? {
              ...call,
              qaScore: updatedQa.score ?? null,
              qaIsApplicable: updatedQa.isApplicable ?? null,
              qaStatus: updatedQa.status ?? null,
              qaNotApplicableReason: updatedQa.notApplicableReason ?? null,
              qaEarnedPoints: updatedQa.earnedPoints ?? null,
              qaPossiblePoints: updatedQa.possiblePoints ?? null,
            }
          : call,
      ),
    );
    setStatusMessage(
      updatedQa.score == null
        ? t("QA corrections saved.")
        : t("QA corrections saved. New QA score: {{score}}.", {
            score: formatQaScore(updatedQa.score, activeQaScoreMaximum),
          }),
    );
    void refreshCalls(settings, { silent: true });
  };

  const handleQaApplicabilityChange = async (
    isApplicable: boolean,
    reason?: string,
  ) => {
    if (!detail?.conversationId) {
      return;
    }

    const conversationId = detail.conversationId;
    try {
      const updatedQa = await updateQaApplicability(
        settings,
        conversationId,
        isApplicable,
        reason,
      );

      setDetail((current) =>
        current?.conversationId === conversationId
          ? { ...current, qa: updatedQa }
          : current,
      );
      setCalls((current) =>
        current.map((call) =>
          call.conversationId === conversationId
            ? {
                ...call,
                qaScore: updatedQa.score ?? null,
                qaIsApplicable: updatedQa.isApplicable ?? null,
                qaStatus: updatedQa.status ?? null,
                qaNotApplicableReason: updatedQa.notApplicableReason ?? null,
                qaEarnedPoints: updatedQa.earnedPoints ?? null,
                qaPossiblePoints: updatedQa.possiblePoints ?? null,
              }
            : call,
        ),
      );
      setErrorMessage("");
      setStatusMessage(
        isApplicable
          ? "Call restored for QA. QA recalculation is required to generate a new score."
          : "Call marked as not applicable for QA.",
      );

      void refreshCalls(settings, { silent: true });
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
      }
      throw error;
    }
  };

  const openUploadModal = () => {
    setUploadState(createDefaultUploadDraft());
    setUploadValidationMessage("");
    setUploadErrorMessage("");
    setIsUploadModalOpen(true);
  };

  const closeRecordingModal = () => {
    discardRecordingRef.current = true;

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }

    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    mediaRecorderRef.current = null;
    recordingStartedAtRef.current = null;

    if (recordedAudioUrl) {
      URL.revokeObjectURL(recordedAudioUrl);
    }

    setRecordedAudioUrl("");
    setRecordedAudioFile(null);
    setRecordingDurationSeconds(0);
    setRecordingErrorMessage("");
    setRecordingState("idle");
    setRecordingUploading(false);
    setIsRecordingModalOpen(false);
  };

  const openRecordingModal = async () => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Audio recording is not supported in this browser.");
      return;
    }

    try {
      discardRecordingRef.current = false;

      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunks, { type: mimeType });
        const extension = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
        const file = new File([blob], `recording-${Date.now()}.${extension}`, { type: mimeType });

        mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        recordingStartedAtRef.current = null;

        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          return;
        }

        setRecordedAudioFile(file);
        setRecordedAudioUrl(URL.createObjectURL(blob));
        setRecordingState("recorded");
      };

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recordingStartedAtRef.current = Date.now();
      setRecordingDurationSeconds(0);
      setRecordingErrorMessage("");
      setRecordedAudioUrl("");
      setRecordedAudioFile(null);
      setRecordingState("recording");
      setIsRecordingModalOpen(true);
      recorder.start();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Unable to start audio recording.");
    }
  };

  const stopRecording = () => {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === "inactive") {
      return;
    }

    mediaRecorderRef.current.stop();
  };

  const handleRecordingUpload = async () => {
    if (!recordedAudioFile) {
      setRecordingErrorMessage("Record audio first before uploading.");
      return;
    }

    setRecordingUploading(true);
    setRecordingErrorMessage("");

    try {
      const conversationId = generateConversationId();
      setSubmissionProgress({
        stage: "uploading",
        conversationId,
        source: "audio",
        language: null,
        error: "",
      });
      const uploadedCall = await uploadCall(settings, {
        conversationId,
        url: "",
        file: recordedAudioFile,
      });

      setSubmissionProgress({
        stage: getSubmissionStage(uploadedCall.status),
        conversationId: uploadedCall.conversationId,
        source: uploadedCall.source ?? "audio",
        language: uploadedCall.language ?? null,
        error: uploadedCall.error ?? "",
      });

      setStatusMessage(t("Upload accepted. {{call}} is now queued for analysis.", {
        call: getConversationDisplayName(uploadedCall),
      }));
      closeRecordingModal();
      await refreshCalls();
      await handleLoadDetail(uploadedCall.conversationId);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      setRecordingErrorMessage(
        error instanceof Error ? error.message : "Unable to upload the recorded audio.",
      );
    } finally {
      setRecordingUploading(false);
    }
  };

  const handleAudioLoad = async (conversationId: string) => {
    if (!conversationId) return;

    setAudioLoading(true);
    setAudioPendingFor(conversationId);

    try {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }

      const blob = await fetchAudioBlob(settings, conversationId);
      setAudioUrl(URL.createObjectURL(blob));
      setAudioPendingFor("");
      setPlaybackTimeSeconds(0);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      const maybeStatus = error as Error & { status?: number };
      const message = error instanceof Error ? error.message.toLowerCase() : "";
      const isNotReadyYet =
        maybeStatus.status === 404 ||
        message.includes("not found") ||
        message.includes("404");

      if (!isNotReadyYet) {
        setAudioPendingFor("");
        setErrorMessage(error instanceof Error ? error.message : "Unable to load audio.");
      }
    } finally {
      setAudioLoading(false);
    }
  };

  const handleUpload = async (event: FormEvent) => {
    event.preventDefault();

    const validationError = validateCallUploadDraft(uploadState);
    if (validationError) {
      setUploadErrorMessage(validationError);
      return;
    }

    setErrorMessage("");
    setUploadValidationMessage("");
    setUploadErrorMessage("");
    setUploadSubmitting(true);
    setStatusMessage("Uploading call and queuing analysis...");
    let activeConversationId = uploadState.conversationId;

    try {
      const uploadedCalls: CallUploadResult[] = [];
      const billSeconds = uploadState.billSeconds.trim()
        ? Number(uploadState.billSeconds)
        : undefined;
      const metadata = {
        agentName: uploadState.agentName,
        agentExternalId: uploadState.agentExternalId,
        agentPhone: uploadState.agentPhone,
        customerName: uploadState.customerName,
        customerExternalId: uploadState.customerExternalId,
        customerPhone: uploadState.customerPhone,
        isInbound:
          uploadState.isInbound === "" ? undefined : uploadState.isInbound === "true",
        billSeconds,
      };

      if (uploadState.source === "audio-file") {
        for (const [index, file] of uploadState.files.entries()) {
          const conversationId = generateConversationId();
          activeConversationId = conversationId;
          setSubmissionProgress({
            stage: "uploading",
            conversationId,
            source: "audio",
            language: null,
            error: "",
          });
          setStatusMessage(t("Uploading {{current}} of {{total}}: {{file}}", {
            current: formatSummaryNumber(index + 1, 0),
            total: formatSummaryNumber(uploadState.files.length, 0),
            file: file.name,
          }));

          const sampleRate = await validateAudioFileSampleRate(file);
          if (sampleRate != null) {
            setUploadValidationMessage(t("Validated local audio at {{rate}} Hz.", {
              rate: formatSummaryNumber(sampleRate, 0),
            }));
          }

          const uploadedCall = await uploadCall(settings, {
            conversationId,
            url: "",
            file,
            language: uploadState.language,
            enhancement: uploadState.enhancement,
            metadata,
          });

          uploadedCalls.push(uploadedCall);
        }
      } else {
        setSubmissionProgress({
          stage: "uploading",
          conversationId: uploadState.conversationId,
          source: uploadState.source === "transcript" ? "transcript" : "audio",
          language: null,
          error: "",
        });
        const uploadedCall = await uploadCall(settings, {
          conversationId: uploadState.conversationId,
          url: uploadState.source === "audio-url" ? uploadState.url : "",
          file: null,
          transcript: uploadState.source === "transcript" ? uploadState.transcript : "",
          language: uploadState.language,
          enhancement: uploadState.enhancement,
          metadata,
        });
        uploadedCalls.push(uploadedCall);
      }

      const latestUploadedCall = uploadedCalls[uploadedCalls.length - 1];
      setSubmissionProgress({
        stage: getSubmissionStage(latestUploadedCall.status),
        conversationId: latestUploadedCall.conversationId,
        source:
          latestUploadedCall.source ??
          (uploadState.source === "transcript" ? "transcript" : "audio"),
        language: latestUploadedCall.language ?? null,
        error: latestUploadedCall.error ?? "",
      });

      setStatusMessage(
        uploadedCalls.length === 1
          ? t("Upload accepted. {{call}} is now queued for analysis.", {
              call: getConversationDisplayName(uploadedCalls[0]),
            })
          : t("Upload accepted. {{count}} calls are now queued for analysis: {{calls}}.", {
              count: formatSummaryNumber(uploadedCalls.length, 0),
              calls: uploadedCalls.map(getConversationDisplayName).join("; "),
            }),
      );
      setIsUploadModalOpen(false);
      setUploadState(createDefaultUploadDraft());
      setUploadValidationMessage("");
      setUploadErrorMessage("");
      await refreshCalls();
      await handleLoadDetail(latestUploadedCall.conversationId);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      const message = error instanceof Error ? error.message : "Unable to upload the call.";
      setSubmissionProgress((current) => ({
        ...current,
        stage: "failed",
        conversationId: current.conversationId || activeConversationId,
        error: message,
      }));
      setUploadErrorMessage(message);
    } finally {
      setUploadSubmitting(false);
    }
  };

  const handleCopy = async (label: string, value?: string | null) => {
    if (!value?.trim()) {
      return;
    }

    try {
      await navigator.clipboard.writeText(value);
      setCopiedSection(label);
      window.setTimeout(() => {
        setCopiedSection((current) => (current === label ? "" : current));
      }, 1800);
    } catch {
      setErrorMessage("Unable to copy text to clipboard.");
    }
  };

  const handleSeekToSegment = (startMs?: number | null) => {
    if (!audioRef.current || startMs == null) {
      return;
    }

    const nextTime = startMs / 1000;
    audioRef.current.currentTime = nextTime;
    setPlaybackTimeSeconds(nextTime);
    void audioRef.current.play().catch(() => undefined);
  };

  const handleLogout = () => {
    if (currentRoute === "agent-studio" && !confirmLeaveStudio()) return;
    datasetAccess.revoke();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());

    localStorage.removeItem(STORAGE_KEY);
    restoredAccessTokenRef.current = "";
    setSettings(defaultSettings);
    setDraftSettings(defaultSettings);
    ++gridRequestId.current;
    setCallsLoading(false);
    setCalls([]);
    setFilters(current => ({ ...current, onlyKnowledgeIssues: false }));
    setCallsTotal(null);
    setCallScoreSummary(null);
    setSentimentTotals(emptySentimentTotals);
    setCallFilterOptions(emptyCallFilterOptions);
    setSelectedId("");
    setSelectedConversationIds([]);
    setDetail(null);
    setAudioUrl("");
    setAudioRequestedFor("");
    setAudioPendingFor("");
    setIsAuthorized(false);
    setTopbarAskHistory([]);
    setTopbarAskError("");
    setTopbarAskQuestion("");
    setIsTopbarAskOpen(false);
    setFilters(getDefaultFilters());
    setLoginPassword("");
    setIsUploadModalOpen(false);
    setIsRecordingModalOpen(false);
    setUploadSubmitting(false);
    setUploadValidationMessage("");
    setUploadErrorMessage("");
    setErrorMessage("");
    setQaExportSubmitting(false);
    setCsvExportSubmitting(false);
    setQaProfile(null);
    setQaProfileLoading(false);
    setQaProfileSaving(false);
    setQaProfileError("");
    setQaProfileSuccess("");
    setQaRecalculating(false);
    setQaRecalculateError("");
    setTranscriptCache({});
    setCurrentRoute("dashboard");
    setStatusMessage("You have been logged out.");
    setUploadState(createCallUploadDraft(generateConversationId()));
    setSubmissionProgress(emptySubmissionProgress);
  };

  const handleUnauthorizedSession = () => {
    datasetAccess.revoke();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());

    localStorage.removeItem(STORAGE_KEY);
    restoredAccessTokenRef.current = "";
    setSettings(defaultSettings);
    setDraftSettings(defaultSettings);
    ++gridRequestId.current;
    setCallsLoading(false);
    setCalls([]);
    setFilters(current => ({ ...current, onlyKnowledgeIssues: false }));
    setCallsTotal(null);
    setCallScoreSummary(null);
    setSentimentTotals(emptySentimentTotals);
    setCallFilterOptions(emptyCallFilterOptions);
    setSelectedId("");
    setSelectedConversationIds([]);
    setDetail(null);
    setAudioUrl("");
    setAudioRequestedFor("");
    setAudioPendingFor("");
    setIsAuthorized(false);
    setTopbarAskHistory([]);
    setTopbarAskError("");
    setTopbarAskQuestion("");
    setIsTopbarAskOpen(false);
    setFilters(getDefaultFilters());
    setLoginPassword("");
    setIsUploadModalOpen(false);
    setIsRecordingModalOpen(false);
    setIsKeywordManagerOpen(false);
    setIsHeaderEditorOpen(false);
    setIsQaExportModalOpen(false);
    setUploadSubmitting(false);
    setQaExportSubmitting(false);
    setCsvExportSubmitting(false);
    setQaProfile(null);
    setQaProfileLoading(false);
    setQaProfileSaving(false);
    setQaProfileError("");
    setQaProfileSuccess("");
    setQaRecalculating(false);
    setQaRecalculateError("");
    setUploadValidationMessage("");
    setUploadErrorMessage("");
    setTranscriptCache({});
    setCurrentRoute("dashboard");
    setErrorMessage("Your session expired. Please sign in again.");
    setStatusMessage("Authorization required.");
    setUploadState(createCallUploadDraft(generateConversationId()));
    setSubmissionProgress(emptySubmissionProgress);
  };

  const sttSettings = useCompanySttSettings(
    settings,
    isAuthorized && read("processingSettings.stt"),
    currentRoute === "processing-settings" && read("processingSettings.stt"),
    handleUnauthorizedSession,
  );
  const companySttSettings = sttSettings.value;
  const renderTranscriptionError = (message: string) => (
    <>
      <span>{message}</span>
      {isRetiredVertexModelError(message) ? (
        <><br /><span>{t(write("processingSettings.stt")
          ? "In Settings under STT Settings, select Gemini 3.8 Flash and save."
          : "Ask a company administrator to select Gemini 3.8 Flash under STT Settings.")}</span></>
      ) : null}
    </>
  );

  const datasetAccess = useDatasetStudioAccess(settings, isAuthorized);
  datasetWorkspaceRef.current = datasetAccess.workspace;
  const hasDatasetStudioAccess = datasetAccess.status === "allowed" && !datasetAccess.workspace?.revoked;
  useEffect(() => {
    if (isAuthorized && currentRoute === "dataset-studio" && datasetAccess.status === "denied") {
      window.history.replaceState({}, "", "/");
      setCurrentRoute("dashboard");
    }
  }, [isAuthorized, currentRoute, datasetAccess.status]);

  const addKeywordRule = () => {
    setKeywordRules((current) => [...current, defaultKeywordRule()]);
  };

  const updateKeywordRule = (
    ruleId: string,
    field: "phrase" | "alertLabel" | "actionText" | "color" | "enabled",
    value: string | boolean,
  ) => {
    setKeywordRules((current) =>
      current.map((rule) => (rule.id === ruleId ? { ...rule, [field]: value } : rule)),
    );
  };

  const removeKeywordRule = (ruleId: string) => {
    setKeywordRules((current) => current.filter((rule) => rule.id !== ruleId));
  };

  const toggleConversationSelection = (conversationId: string) => {
    setSelectedConversationIds((current) =>
      current.includes(conversationId)
        ? current.filter((id) => id !== conversationId)
        : [...current, conversationId],
    );
  };

  const openQaExportModal = () => {
    setSelectedConversationIds((current) =>
      current.filter((conversationId) =>
        exportableCalls.some((call) => call.conversationId === conversationId),
      ),
    );
    setIsQaExportModalOpen(true);
  };

  const downloadBlobFile = (blob: Blob, fileName: string) => {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const handleQaExport = async () => {
    if (selectedConversationIds.length === 0) {
      setErrorMessage("Select at least one completed conversation to export the QA questionnaire.");
      return;
    }

    setQaExportSubmitting(true);
    setErrorMessage("");

    try {
      let exportedCount = 0;

      for (const [index, conversationId] of selectedConversationIds.entries()) {
        setStatusMessage(t("Exporting QA questionnaire {{current}} of {{total}}: {{call}}", {
          current: formatSummaryNumber(index + 1, 0),
          total: formatSummaryNumber(selectedConversationIds.length, 0),
          call: conversationId,
        }));
        const result = await exportQaQuestionnaire(settings, conversationId);
        downloadBlobFile(result.blob, result.fileName);
        exportedCount += 1;
      }

      setStatusMessage(t(
        exportedCount === 1
          ? "Downloaded {{count}} QA monitoring questionnaire."
          : "Downloaded {{count}} QA monitoring questionnaires.",
        { count: formatSummaryNumber(exportedCount, 0) },
      ));
      setIsQaExportModalOpen(false);
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      setErrorMessage(
        error instanceof Error ? error.message : "Unable to export QA monitoring questionnaire.",
      );
    } finally {
      setQaExportSubmitting(false);
    }
  };

  const handleCallsCsvExport = async () => {
    setCsvExportSubmitting(true);
    setErrorMessage("");

    try {
      setStatusMessage("Exporting calls CSV with current filters...");
      const result = await exportCallsCsv(settings, filters);
      downloadBlobFile(result.blob, result.fileName);
      setStatusMessage(t("Downloaded {{file}}.", { file: result.fileName }));
    } catch (error) {
      if (isUnauthorizedError(error)) {
        handleUnauthorizedSession();
        return;
      }

      setErrorMessage(error instanceof Error ? error.message : "Unable to export calls CSV.");
    } finally {
      setCsvExportSubmitting(false);
    }
  };

  const transcript = detail?.transcript?.trim();
  const redactedTranscript = detail?.redactedTranscript?.trim();
  const summary = detail?.summary?.trim();
  const detailIsText = isTextConversation(detail);
  const detailConversationSegments = getTextConversationSegments(detail);
  const detailProviderChannel = getProviderChannelLabel(detail);
  const keywordMatches: KeywordMatch[] = useMemo(() => {
    if (!transcript) {
      return [];
    }

    return keywordRules
      .filter((rule) => rule.enabled && rule.phrase.trim())
      .map((rule) => {
        const matches = transcript.match(new RegExp(escapeRegExp(rule.phrase.trim()), "gi"));
        return {
          rule,
          count: matches?.length ?? 0,
        };
      })
      .filter((match) => match.count > 0);
  }, [keywordRules, transcript]);
  const exportableCalls = useMemo(
    () => calls.filter((call) => isCompletedStatus(call.status)),
    [calls],
  );
  const allExportableSelected =
    exportableCalls.length > 0 &&
    exportableCalls.every((call) => selectedConversationIds.includes(call.conversationId));
  const agentPhoneValues = selectedFilterValues(filters.agentPhones, filters.agentPhone);
  const customerPhoneValues = selectedFilterValues(filters.customerPhones, filters.customerPhone);
  const agentPhoneOptions = useMemo(
    () =>
      toPhoneMultiSelectOptions(
        callFilterOptions.agents,
        calls.map((call) => call.agentInfo?.phone),
      ),
    [callFilterOptions.agents, calls],
  );
  const customerPhoneOptions = useMemo(
    () =>
      toPhoneMultiSelectOptions(
        callFilterOptions.customers,
        calls.map((call) => call.customerInfo?.phone),
      ),
    [callFilterOptions.customers, calls],
  );
  const scoreSummaryMetrics: Array<{
    label: string;
    summary?: ScoreMetricSummary | null;
    isQa?: boolean;
  }> = [
    {
      label: "Customer Satisfaction",
      summary: callScoreSummary?.customerSatisfactionScore,
    },
    {
      label: "Agent Friendliness",
      summary: callScoreSummary?.agentFriendlinessScore,
    },
    {
      label: "QA Score",
      summary: callScoreSummary?.qaScore,
      isQa: true,
    },
  ];
  const canLoadNextCallsPage =
    callsTotal == null ? calls.length >= filters.pageSize : filters.page * filters.pageSize < callsTotal;
  const pagerSummary =
    callsTotal == null
      ? t("{{count}} shown", { count: formatSummaryNumber(calls.length, 0) })
      : t("{{shown}} shown of {{total}}", {
          shown: formatSummaryNumber(calls.length, 0),
          total: formatSummaryNumber(callsTotal, 0),
        });
  const positiveCount = calls.filter((call) => call.sentiment?.toLowerCase() === "positive").length;
  const neutralCount = calls.filter((call) => call.sentiment?.toLowerCase() === "neutral").length;
  const negativeCount = calls.filter((call) => call.sentiment?.toLowerCase() === "negative").length;
  const positiveSentimentCount = sentimentTotals.positive ?? positiveCount;
  const neutralSentimentCount = sentimentTotals.neutral ?? neutralCount;
  const negativeSentimentCount = sentimentTotals.negative ?? negativeCount;
  const avgScore = (() => {
    const scoredCalls = calls.filter((call) => typeof call.satisfactionScore === "number");
    if (scoredCalls.length === 0) {
      return null;
    }

    const total = scoredCalls.reduce((sum, call) => sum + (call.satisfactionScore ?? 0), 0);
    return (total / scoredCalls.length).toFixed(1);
  })();
  const avgFriendliness = (() => {
    const scoredCalls = calls.filter((call) => typeof call.friendlinessScore === "number");
    if (scoredCalls.length === 0) {
      return null;
    }

    const total = scoredCalls.reduce((sum, call) => sum + (call.friendlinessScore ?? 0), 0);
    return (total / scoredCalls.length).toFixed(1);
  })();
  const averageSatisfactionScore =
    callScoreSummary?.customerSatisfactionScore?.average ??
    (avgScore ? Number(avgScore) : null);
  const averageFriendlinessScore =
    callScoreSummary?.agentFriendlinessScore?.average ??
    (avgFriendliness ? Number(avgFriendliness) : null);
  const averageQaScore =
    callScoreSummary?.qaScore?.average ??
    (() => {
      const scoredCalls = calls.filter((call) => typeof call.qaScore === "number");
      if (scoredCalls.length === 0) {
        return null;
      }

      return (
        scoredCalls.reduce((sum, call) => sum + (call.qaScore ?? 0), 0) /
        scoredCalls.length
      );
    })();
  const completedCount = calls.filter((call) => call.status?.toLowerCase() === "completed").length;
  const failedCount = calls.filter((call) => call.status?.toLowerCase() === "failed").length;
  const inProgressCount = calls.filter((call) => isInProgressStatus(call.status)).length;
  const totalCallCount = callsTotal ?? callScoreSummary?.callCount ?? calls.length;
  const metricValues: Record<
    HeaderMetric,
    { value: number | null; max: number; formatted: string; description: string }
  > = {
    total_calls: {
      value: totalCallCount,
      max: Math.max(totalCallCount, 1),
      formatted: String(totalCallCount),
      description: "Total calls matching the current filters",
    },
    completed_calls: {
      value: completedCount,
      max: Math.max(calls.length, 1),
      formatted: String(completedCount),
      description: "Calls with completed analysis",
    },
    failed_calls: {
      value: failedCount,
      max: Math.max(calls.length, 1),
      formatted: String(failedCount),
      description: "Calls that finished with an error",
    },
    in_progress_calls: {
      value: inProgressCount,
      max: Math.max(calls.length, 1),
      formatted: String(inProgressCount),
      description: "Calls still queued or processing",
    },
    positive_calls: {
      value: positiveSentimentCount,
      max: Math.max(totalCallCount, positiveSentimentCount, 1),
      formatted: String(positiveSentimentCount),
      description: "Calls matching the current filters with positive sentiment",
    },
    neutral_calls: {
      value: neutralSentimentCount,
      max: Math.max(totalCallCount, neutralSentimentCount, 1),
      formatted: String(neutralSentimentCount),
      description: "Calls matching the current filters with neutral sentiment",
    },
    negative_calls: {
      value: negativeSentimentCount,
      max: Math.max(totalCallCount, negativeSentimentCount, 1),
      formatted: String(negativeSentimentCount),
      description: "Calls matching the current filters with negative sentiment",
    },
    avg_satisfaction: {
      value: averageSatisfactionScore,
      max: 10,
      formatted:
        averageSatisfactionScore == null
          ? "N/A"
          : `${formatSummaryNumber(averageSatisfactionScore, 1)}/10`,
      description: "Average satisfaction score across filtered calls",
    },
    avg_friendliness: {
      value: averageFriendlinessScore,
      max: 10,
      formatted:
        averageFriendlinessScore == null
          ? "N/A"
          : `${formatSummaryNumber(averageFriendlinessScore, 1)}/10`,
      description: "Average friendliness score across filtered calls",
    },
    avg_qa: {
      value: averageQaScore,
      max: activeQaScoreMaximum,
      formatted:
        averageQaScore == null
          ? "N/A"
          : formatQaScore(averageQaScore, activeQaScoreMaximum),
      description: "Average QA score across filtered calls",
    },
  };
  const activeSegmentIndex = detail?.segments.findIndex((segment) => {
    const start = (segment.startMs ?? 0) / 1000;
    const end = (segment.endMs ?? Number.MAX_SAFE_INTEGER) / 1000;
    return playbackTimeSeconds >= start && playbackTimeSeconds <= end;
  }) ?? -1;
  const entityEntries = Object.entries(detail?.entities ?? {}).filter(([, value]) =>
    Array.isArray(value) ? value.length > 0 : Boolean(value),
  );
  const topics = Array.isArray(detail?.analysis?.topics)
    ? (detail?.analysis?.topics as string[])
    : [];
  const mainTopicRaw =
    typeof detail?.analysis?.mainTopic === "string"
      ? detail.analysis.mainTopic
      : typeof detail?.analysis?.manTopic === "string"
        ? detail.analysis.manTopic
        : "";
  const mainTopic = mainTopicRaw.trim();
  const secondaryTopics = mainTopic
    ? topics.filter((topic) => topic.trim().toLowerCase() !== mainTopic.toLowerCase())
    : topics;
  const customerConcerns = Array.isArray(detail?.analysis?.customerConcerns)
    ? (detail?.analysis?.customerConcerns as Array<Record<string, unknown>>)
    : [];
  const coachingAssistance = Array.isArray(detail?.analysis?.coachingAssistance)
    ? (detail?.analysis?.coachingAssistance as string[])
    : [];
  const videoStats = getDetailVideoStats(detail);
  const videoQuality = asDetailRecord(videoStats?.quality);
  const videoEmotionDistribution = asDetailRecord(videoStats?.emotionDistribution);
  const videoAverageAttributes = asDetailRecord(videoStats?.averageAttributes);
  const latestVideoStats =
    asDetailRecord(videoStats?.latest) ??
    asDetailRecord(videoStats?.latestMood) ??
    asDetailRecord(videoStats?.latestEmotion);
  const latestVideoMood =
    readDetailString(latestVideoStats, "mood", "emotion", "label", "dominantEmotion") ??
    readDetailString(videoStats, "latestMood", "latestEmotion");
  const latestVideoScore =
    readDetailNumber(latestVideoStats, "score", "faceScore", "confidence") ??
    readDetailNumber(videoStats, "latestScore", "latestFaceScore");
  const latestVideoLabel = latestVideoMood ? formatEmotionLabel(latestVideoMood) : "";
  const latestVideoScoreLabel = latestVideoScore != null ? formatVideoPercent(latestVideoScore) : "";
  const videoDominantEmotion =
    readDetailString(videoStats, "dominantEmotion", "dominantMood", "emotion") ?? "";
  const videoOverviewCards = videoStats
    ? [
        {
          label: "Dominant emotion",
          value: videoDominantEmotion ? formatEmotionLabel(videoDominantEmotion) : "-",
        },
        {
          label: "Frames analyzed",
          value: formatSummaryNumber(readDetailNumber(videoStats, "framesAnalyzed", "frameCount"), 0),
        },
        {
          label: "Face frames",
          value: formatSummaryNumber(
            readDetailNumber(videoStats, "faceDetectedFrames", "detectedFrames"),
            0,
          ),
        },
        {
          label: "Face presence",
          value: formatVideoPercent(readDetailNumber(videoStats, "facePresenceRatio", "presenceRatio")),
        },
        {
          label: "Average score",
          value: formatVideoPercent(readDetailNumber(videoStats, "averageFaceScore", "faceScore")),
        },
      ]
    : [];
  const videoQualityEntries = getVideoRecordEntries(videoQuality);
  const videoEmotionEntries = getVideoRecordEntries(videoEmotionDistribution);
  const videoAverageAttributeEntries = getVideoRecordEntries(videoAverageAttributes);
  const roleMapping = getDetailRoleMapping(detail);
  const roleMappingEntries = Object.entries(roleMapping ?? {});
  const agentTipsHistory = getDetailAgentTipsHistory(detail);
  const recentAgentTipsHistory = agentTipsHistory
    .slice(-3)
    .reverse()
    .map((block) => asDetailRecord(block))
    .filter((block): block is Record<string, unknown> => Boolean(block));
  const relatedDepartment =
    typeof detail?.analysis?.department === "string" ? detail.analysis.department : null;
  const taskUrgency =
    typeof detail?.analysis?.taskUrgency === "string" ? detail.analysis.taskUrgency : null;
  const agentSummary = getPartySummary(detail?.agentInfo);
  const customerSummary = getPartySummary(detail?.customerInfo);
  const customerOverview =
    [
      detail?.customerInfo?.phone?.trim(),
      detail?.customerInfo?.name?.trim() || detail?.customerInfo?.externalId?.trim(),
    ]
      .filter(Boolean)
      .join(" / ") || customerSummary.primary;
  const callDirection =
    detail?.isInbound == null
      ? t("Unknown")
      : enumLabel("direction", detail.isInbound);

  const addHeaderBar = () => {
    setHeaderGraphicConfig((current) => ({
      ...current,
      bars: [...current.bars, "total_calls"],
    }));
  };

  const removeHeaderBar = (index: number) => {
    setHeaderGraphicConfig((current) => ({
      ...current,
      bars: current.bars.length > 1 ? current.bars.filter((_, currentIndex) => currentIndex !== index) : current.bars,
    }));
  };

  const addHeaderSummary = () => {
    setHeaderGraphicConfig((current) => ({
      ...current,
      summaries: [...current.summaries, "avg_satisfaction"],
    }));
  };

  const removeHeaderSummary = (index: number) => {
    setHeaderGraphicConfig((current) => ({
      ...current,
      summaries:
        current.summaries.length > 1
          ? current.summaries.filter((_, currentIndex) => currentIndex !== index)
          : current.summaries,
    }));
  };

  useEffect(() => {
    if (activeSegmentIndex < 0 || !diarizationContainerRef.current) {
      return;
    }

    const activeElement = diarizationContainerRef.current.querySelector<HTMLElement>(
      `[data-segment-index="${activeSegmentIndex}"]`,
    );

    if (!activeElement) {
      return;
    }

    activeElement.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: "smooth",
    });
  }, [activeSegmentIndex]);

  if (isAuthorized && currentRoute === "demo-call" && routeAllowed[currentRoute]) {
    return <DemoCallPage />;
  }

  if (!isAuthorized) {
    return (
      <div className="app-shell auth-shell">
        <section className="auth-card">
          <LanguageSelector
            className="auth-language-selector"
            onChange={handleLanguageChange}
            disabled={languageSaving}
          />
          <div className="auth-brand">
            <EyeLogo />
          </div>
          <p className="eyebrow">Authorization</p>
          <h1>Call Analytics Dashboard</h1>
          <p className="hero-copy">
            Sign in with your company user account, or use a partner API token.
          </p>

          <form className="grid-form" onSubmit={handleSettingsSubmit}>
            <div className="auth-mode-switch full-width" role="group" aria-label="Sign-in method">
              <button type="button" className={authMode === "user" ? "active" : ""} onClick={() => setAuthMode("user")}>User account</button>
              <button type="button" className={authMode === "partner" ? "active" : ""} onClick={() => setAuthMode("partner")}>Partner API token</button>
            </div>
            <label>
              Base URL
              <input
                value={draftSettings.baseUrl}
                onChange={(event) =>
                  setDraftSettings((current) => ({ ...current, baseUrl: event.target.value }))
                }
                placeholder="https://ca.satisfai.cx"
              />
            </label>

            <label>
              Company ID
              <input
                value={draftSettings.companyId}
                onChange={(event) =>
                  setDraftSettings((current) => ({ ...current, companyId: event.target.value }))
                }
              />
            </label>

            {authMode === "user" ? (
              <>
                <label className="full-width">Email<input type="email" autoComplete="username" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} required /></label>
                <label className="full-width">Password<input type="password" autoComplete="current-password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} minLength={8} required /></label>
              </>
            ) : (
              <label className="full-width">
                API token
                <input
                  type="password"
                  value={draftSettings.apiToken}
                  onChange={(event) =>
                    setDraftSettings((current) => ({ ...current, apiToken: event.target.value }))
                  }
                  required
                />
              </label>
            )}

            <button className="full-width" type="submit" disabled={authChecking}>
              {authChecking ? "Signing in..." : authMode === "user" ? "Sign in" : "Authorize"}
            </button>
          </form>

          <div className="status-strip">
            <span>{statusMessage}</span>
            {errorMessage ? <strong>{errorMessage}</strong> : null}
          </div>
        </section>
      </div>
    );
  }

  const companyInitials = (settings.companyName || "Workspace")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");

  const navItems: Array<{
    key: AppNavKey;
    label: string;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      key: "dashboard",
      label: "Dashboard",
      active: currentRoute === "dashboard" && !isHeaderGraphicCollapsed,
      onClick: () => {
        navigateTo("dashboard");
        setIsHeaderGraphicCollapsed(false);
      },
    },
    { key: "upload", label: "Upload call", active: false, onClick: openUploadModal },
    {
      key: "record",
      label: "Record call",
      active: false,
      onClick: () => void openRecordingModal(),
    },
    {
      key: "reports",
      label: "Reports",
      active: currentRoute === "reports",
      onClick: () => navigateTo("reports"),
    },
    ...(canManageStudio ? [{
      key: "agent-studio" as const,
      label: "Agent Studio",
      active: currentRoute === "agent-studio",
      onClick: () => navigateTo("agent-studio"),
    }] : []),
    ...(hasDatasetStudioAccess ? [{
      key: "dataset" as const,
      label: "Dataset Studio",
      active: currentRoute === "dataset-studio",
      onClick: () => navigateTo("dataset-studio"),
    }] : []),
    {
      key: "demo",
      label: "Demo call",
      active: false,
      onClick: () => navigateTo("demo-call"),
    },
    {
      key: "keyword",
      label: "Keyword rules",
      active: false,
      onClick: () => setIsKeywordManagerOpen(true),
    },
    {
      key: "grid",
      label: "Grid",
      active: currentRoute === "dashboard" && isHeaderGraphicCollapsed,
      onClick: () => {
        navigateTo("dashboard");
        setIsHeaderGraphicCollapsed(true);
      },
    },
    {
      key: "qa",
      label: "QA settings",
      active: currentRoute === "qa-profile",
      onClick: () => navigateTo("qa-profile"),
    },
    {
      key: "workflow",
      label: "Workflows",
      active: currentRoute === "workflow-automations",
      onClick: () => navigateTo("workflow-automations"),
    },
    ...(canManageProcessing
      ? [{
          key: "processing" as const,
          label: t("Settings"),
          active: currentRoute === "processing-settings",
          onClick: () => navigateTo("processing-settings"),
        }]
      : []),
          {
            key: "text" as const,
            label: "TEXT CONNECTORS",
            active: currentRoute === "text-connector-poc",
            onClick: () => navigateTo("text-connector-poc" as AppRoute),
          },
          {
            key: "voice" as const,
            label: "Voice Connectors",
            active: currentRoute === "voice-connectors",
            onClick: () => navigateTo("voice-connectors" as AppRoute),
          },
          {
            key: "users" as const,
            label: groupMessages(locale).text("management"),
            active: currentRoute === "user-management" || currentRoute === "access-groups",
            onClick: () => navigateTo(routeAllowed["user-management"] ? "user-management" : "access-groups"),
          },
  ];
  const visible: Record<AppNavKey, boolean> = {
    dashboard: canSeeCalls, grid: canSeeCalls, keyword: canSeeDetails, upload: canUpload, record: canUpload,
    reports: routeAllowed.reports, "agent-studio": canManageStudio, dataset: hasDatasetStudioAccess,
    demo: routeAllowed["demo-call"], qa: routeAllowed["qa-profile"], workflow: routeAllowed["workflow-automations"],
    processing: canManageProcessing, users: routeAllowed["user-management"] || routeAllowed["access-groups"],
    voice: routeAllowed["voice-connectors"], text: routeAllowed["text-connector-poc"], logout: true,
  };

  return (
    <div className="app-shell" data-studio-active={currentRoute === "agent-studio" && canManageStudio ? "true" : undefined}>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <EyeLogo />
        </div>
        <nav className="sidebar-nav">
          {navItems.filter(item => visible[item.key]).map((item) => (
            <Fragment key={item.key}>
              <button
                type="button"
                className={`nav-item ${item.active ? "nav-item-active" : ""}`}
                aria-labelledby={currentRoute === "agent-studio" ? `nav-${item.key}` : undefined}
                onClick={item.onClick}
              >
                <NavIcon name={item.key} />
                <span id={`nav-${item.key}`}>{item.label}</span>
              </button>
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button type="button" className="nav-item" aria-labelledby={currentRoute === "agent-studio" ? "nav-logout" : undefined} onClick={handleLogout}>
            <NavIcon name="logout" />
            <span id="nav-logout">Log out</span>
          </button>
          <LanguageSelector
            className="sidebar-language-selector"
            onChange={handleLanguageChange}
            disabled={languageSaving}
          />
        </div>
      </aside>

      <div className="app-main">
        <div className="topbar">
          {canSeeCalls && read("ask") && <div className="topbar-search">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="topbar-search-icon">
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="m20 20-3.2-3.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={topbarAskQuestion}
              onChange={(event) => setTopbarAskQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleTopbarAsk();
                } else if (event.key === "Escape") {
                  setIsTopbarAskOpen(false);
                }
              }}
              onFocus={() => {
                if (topbarAskError || topbarAskHistory.length > 0) {
                  setIsTopbarAskOpen(true);
                }
              }}
              disabled={!canQueryApi || topbarAskLoading}
              placeholder="Ask Anything..."
              aria-label="Ask Anything"
            />
            {isTopbarAskOpen && (topbarAskLoading || topbarAskError || topbarAskHistory.length > 0) ? (
              <div className="topbar-ask-popover">
                <div className="topbar-ask-popover-head">
                  <span>{topbarAskLoading ? "Asking" : "Answer"}</span>
                  <button
                    type="button"
                    className="topbar-ask-close"
                    onClick={() => setIsTopbarAskOpen(false)}
                    aria-label="Close answer"
                  >
                    Close
                  </button>
                </div>
                {topbarAskLoading ? <p className="ask-empty">Asking...</p> : null}
                {topbarAskError ? <p className="ask-error">{topbarAskError}</p> : null}
                {topbarAskHistory.slice(0, 3).map((item) => (
                  <article key={item.id} className="ask-answer topbar-ask-answer">
                    <p className="ask-question" data-i18n-skip>{item.question}</p>
                    <p className="ask-answer-copy" data-i18n-skip>
                      {item.response.answer.trim() || "No answer was returned."}
                    </p>
                    {item.response.usedCalls != null || item.response.semanticSearchUsed != null ? (
                      <p className="topbar-ask-meta">
                        {item.response.usedCalls != null
                          ? t("{{count}} calls used", {
                              count: formatSummaryNumber(item.response.usedCalls, 0),
                            })
                          : "Single call"}
                        {" / "}
                        semantic search {item.response.semanticSearchUsed ? "on" : "off"}
                      </p>
                    ) : null}
                    {item.response.evidence.length > 0 ? (
                      <div className="ask-evidence-list">
                        {item.response.evidence.slice(0, 4).map((evidence, index) => (
                          <AskEvidenceRow
                            key={`${item.id}-${index}`}
                            evidence={evidence}
                            onEvidenceOpen={handleOpenEvidenceCall}
                            getConversationTitle={(conversationId) => {
                              const call =
                                calls.find(
                                  (item) =>
                                    item.conversationId === conversationId,
                                ) ??
                                (detail?.conversationId === conversationId
                                  ? detail
                                  : null);
                              return call
                                ? getConversationDisplayName(call)
                                : conversationId;
                            }}
                          />
                        ))}
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : null}
          </div>}
          {settings.apiToken ? (
            <div className="topbar-user">
              <div className="topbar-user-text">
                <strong data-i18n-skip={settings.companyName ? "true" : undefined}>{settings.companyName || "Workspace"}</strong>
                <span>{settings.companyId || settings.baseUrl}</span>
              </div>
              <div className="topbar-avatar" aria-hidden="true">{companyInitials || "CA"}</div>
            </div>
          ) : (
            <button
              type="button"
              className={`topbar-user topbar-account-button ${currentRoute === "account" ? "is-active" : ""}`}
              onClick={() => navigateTo("account")}
              aria-label="Open account settings"
              aria-current={currentRoute === "account" ? "page" : undefined}
            >
              <span className="topbar-user-text">
                <strong data-i18n-skip={settings.companyName ? "true" : undefined}>{settings.companyName || "Workspace"}</strong>
                <span>{settings.companyId || settings.baseUrl}</span>
              </span>
              <span className="topbar-avatar" aria-hidden="true">{companyInitials || "CA"}</span>
            </button>
          )}
        </div>

        {submissionProgress.stage !== "idle" ? (
          <section
            className={`analysis-progress analysis-progress-${submissionProgress.stage}`}
            aria-live="polite"
            aria-label="Call analysis progress"
          >
            <div className="analysis-progress-state">
              <span className="analysis-progress-dot" aria-hidden="true" />
              <div>
                <strong>
                  {submissionProgress.stage === "uploading"
                    ? "Uploading"
                    : submissionProgress.stage.charAt(0).toUpperCase() + submissionProgress.stage.slice(1)}
                </strong>
                <span data-i18n-skip>{submissionProgress.conversationId}</span>
              </div>
            </div>
            <dl>
              <div>
                <dt>Source</dt>
                <dd>{submissionProgress.source === "transcript" ? "Transcript/chat" : "Audio"}</dd>
              </div>
              <div>
                <dt>Language</dt>
                <dd>{getAnalysisLanguageLabel(submissionProgress.language)}</dd>
              </div>
            </dl>
            {submissionProgress.error ? (
              <p className="analysis-progress-error">{renderTranscriptionError(submissionProgress.error)}</p>
            ) : null}
            {submissionProgress.stage === "completed" || submissionProgress.stage === "failed" ? (
              <button
                type="button"
                className="secondary-button small-button"
                onClick={() => setSubmissionProgress(emptySubmissionProgress)}
              >
                Dismiss
              </button>
            ) : null}
          </section>
        ) : null}

          {canSeeCalls && currentRoute === "dashboard" ? (
          <header className="dashboard-head">
            <div className="dashboard-head-title">
              <span className="dashboard-head-icon">
                <NavIcon name="dashboard" />
              </span>
              <div>
                <h1>Call Analytics Dashboard</h1>
                <p className="hero-copy">
                  Upload audio, monitor processing, and inspect transcripts, diarization,
                  sentiment, and satisfaction scores from your backend.
                </p>
              </div>
            </div>
            <div className="dashboard-head-actions">
              <button
                type="button"
                className="secondary-button small-button button-with-icon"
                onClick={() => setIsHeaderEditorOpen(true)}
              >
                <BurgerIcon />
                <span>Filter</span>
              </button>
            </div>
          </header>
        ) : null}

        {canSeeCalls && currentRoute === "dashboard" && !isHeaderGraphicCollapsed ? (
          <section className="hero-graphic" aria-label="Sentiment overview">
            <div className="hero-bars">
              {headerGraphicConfig.bars.map((metric) => {
                const metricData = metricValues[metric];
                const optionLabel =
                  headerMetricOptions.find((option) => option.value === metric)?.label ?? metric;
                const heightPercent =
                  metricData.value == null || metricData.max <= 0
                    ? 24
                    : 24 +
                      Math.max(0, Math.min(1, metricData.value / metricData.max)) *
                        76;

                return (
                  <div key={metric} className="hero-bar-col">
                    <label className="hero-bar-label">{optionLabel}</label>
                    <div
                      className={`hero-bar-group ${headerBarClassByMetric(metric)}`}
                      style={{ height: `${heightPercent}%` }}
                    >
                      <strong>{metricData.formatted}</strong>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hero-strip">
              <button
                type="button"
                className="secondary-button small-button button-with-icon hero-collapse"
                onClick={() => setIsHeaderGraphicCollapsed(true)}
              >
                <BurgerIcon />
                <span>Collapse</span>
              </button>
              {headerGraphicConfig.summaries.map((metric) => {
                const metricData = metricValues[metric];
                const optionLabel =
                  headerMetricOptions.find((option) => option.value === metric)?.label ?? metric;
                const showsMaximum =
                  metric === "avg_satisfaction" ||
                  metric === "avg_friendliness" ||
                  metric === "avg_qa";
                const maximumLabel =
                  metric === "avg_qa"
                    ? formatQaScoreNumber(activeQaScoreMaximum)
                    : "10";
                const arrowTone =
                  metric === "avg_satisfaction"
                    ? "trend-blue"
                    : metric === "avg_friendliness"
                      ? "trend-purple"
                      : "trend-muted";

                return (
                  <div key={metric} className="hero-strip-stat">
                    <div className="hero-strip-label">
                      <span>{optionLabel}</span>
                      {showsMaximum ? <small>overall</small> : null}
                    </div>
                    <div className="hero-strip-value">
                      <strong>
                        {showsMaximum
                          ? formatQaScoreNumber(metricData.value)
                          : metricData.formatted}
                      </strong>
                      <TrendArrow className={arrowTone} />
                      {showsMaximum ? <small>{maximumLabel}</small> : null}
                    </div>
                  </div>
                );
              })}
              <div className="hero-strip-stat hero-strip-visible">
                <div className="hero-strip-label">
                  <span>Visible calls</span>
                </div>
                <div className="hero-strip-value">
                  <strong>{calls.length}</strong>
                </div>
              </div>
            </div>
          </section>
        ) : null}

      <main className="layout">
        {!routeAllowed[currentRoute] ? (
          <section className="panel permission-denied" role="alert">
            <h1>{t("Permission denied")}</h1>
            {canSeeCalls && <button type="button" onClick={() => navigateTo("dashboard")}>{t("Return to dashboard")}</button>}
          </section>
        ) : currentRoute === "access-groups" || currentRoute === "user-management" ? (
          <UserManagementTabs active={currentRoute} onSelect={navigateTo}
            users={routeAllowed["user-management"]} groups={routeAllowed["access-groups"]}>
            {currentRoute === "access-groups"
              ? <AccessGroupsPage settings={settings} onUnauthorized={handleUnauthorizedSession} />
              : <UserManagementPage settings={settings} onUnauthorized={handleUnauthorizedSession} />}
          </UserManagementTabs>
        ) : currentRoute === "dataset-studio" ? (
          hasDatasetStudioAccess && datasetAccess.workspace ? <DatasetStudioPage
            settings={settings}
            onUnauthorized={handleUnauthorizedSession}
            onForbidden={datasetAccess.revoke}
            workspace={datasetAccess.workspace}
          /> : datasetAccess.status === "loading" ? <p role="status">Checking annotation access…</p> : null
        ) : currentRoute === "account" ? (
          settings.apiToken ? (
            <section className="panel permission-denied" role="alert">
              <h1>Account unavailable</h1>
              <p>API-token credentials cannot change a user password.</p>
              <button type="button" onClick={() => navigateTo("dashboard")}>Return to dashboard</button>
            </section>
          ) : (
            <AccountPage settings={settings} onUnauthorized={handleUnauthorizedSession} />
          )
        ) : currentRoute === "agent-studio" ? (
            <Suspense fallback={<section className="panel" role="status">{t("Loading...")}</section>}>
              <AgentStudioPage
                key={`${settings.baseUrl}:${settings.companyId}:${settings.userId}`}
                settings={settings}
                onUnauthorized={handleUnauthorizedSession}
                onDirtyChange={dirty => { studioDirty.current = dirty; }}
              />
            </Suspense>
        ) : currentRoute === "processing-settings" ? (
            <ProcessingSettingsPage
              settings={settings}
              sttSettings={sttSettings}
              onUnauthorized={handleUnauthorizedSession}
            />
        ) : currentRoute === "text-connector-poc" ? (
            <TextConnectorPocPage settings={settings} onUnauthorized={handleUnauthorizedSession} />
        ) : currentRoute === "voice-connectors" ? (
            <VoiceConnectorsPage settings={settings} onUnauthorized={handleUnauthorizedSession} />
        ) : currentRoute === "qa-profile" ? (
          <QaProfilePage
            canEdit={write("qaProfile.editor")}
            showEditor={showQaEditor}
            showScoring={showQaScoring}
            canEditScoring={write("qaProfile.scoring")}
            knowledgeOnly={!canConfigureQa}
            knowledgeSettings={canOpenKnowledge ? settings : undefined}
            wizardSettings={canOpenQaWizard ? settings : undefined}
            onReload={() => setQaReload((value) => value + 1)}
            profile={qaProfile}
            qaScoringSettings={qaScoringSettings}
            loading={qaProfileLoading}
            saving={qaProfileSaving}
            qaScoringSettingsLoading={qaScoringSettingsLoading}
            qaScoringSettingsSaving={qaScoringSettingsSaving}
            errorMessage={qaProfileError}
            successMessage={qaProfileSuccess}
            qaScoringSettingsErrorMessage={qaScoringSettingsError}
            qaScoringSettingsSuccessMessage={qaScoringSettingsSuccess}
            onSave={handleSaveQaProfile}
            onSaveQaScoringSettings={handleSaveQaScoringSettings}
          />
        ) : currentRoute === "workflow-automations" ? (
          <WorkflowAutomationsPage settings={settings} onUnauthorized={handleUnauthorizedSession} />
        ) : currentRoute === "reports" ? (
          <CallSummaryReportPage
            settings={settings}
            onUnauthorized={handleUnauthorizedSession}
            qaScoreMaximum={activeQaScoreMaximum}
          />
        ) : currentRoute === "dashboard" ? (
          <section className="panel">
            <div className="section-heading">
              <h2>Call explorer</h2>
              <p>Filter your company calls, then open one to inspect the full analysis.</p>
            </div>

            <div className="explorer-actions">
              {canReviewKnowledge && (
                <label className="knowledge-issue-toggle" title={t("Only current checks with a contradiction to an approved policy")}>
                  <input
                    type="checkbox"
                    checked={!!filters.onlyKnowledgeIssues}
                    disabled={callsLoading || !canQueryApi}
                    onChange={event => {
                      const nextFilters = { ...filters, onlyKnowledgeIssues: event.target.checked, page: 1 };
                      setFilters(nextFilters);
                      void refreshCalls(settings, { filtersOverride: nextFilters });
                    }}
                  />
                  {t("Knowledge issues only")}
                </label>
              )}
              {read("exports.calls") &&
              <button
                type="button"
                className="export-button button-with-icon"
                onClick={() => void handleCallsCsvExport()}
                disabled={csvExportSubmitting || callsLoading}
              >
                <span>{csvExportSubmitting ? "Exporting CSV..." : "Export calls CSV"}</span>
                <ExternalArrowIcon />
              </button>}
              {canExportQa && <button
                type="button"
                className="export-button button-with-icon"
                onClick={openQaExportModal}
                disabled={exportableCalls.length === 0}
              >
                <span>Export QA monitoring questionnaire</span>
                <ExternalArrowIcon />
              </button>}
            </div>

            <form
              className="filters"
              onSubmit={(event) => {
                event.preventDefault();
                const nextFilters = { ...filters, page: 1 };
                setFilters(nextFilters);
                void refreshCalls(settings, { filtersOverride: nextFilters });
              }}
            >
            <input
              value={filters.search}
              onChange={(event) => updateCallFilters({ search: event.target.value })}
              placeholder="Search transcript or metadata"
            />
            <input
              value={filters.conversationId}
              onChange={(event) =>
                updateCallFilters({ conversationId: event.target.value })
              }
              placeholder="Conversation ID"
            />
            <input
              type="date"
              value={filters.createdFromUtc}
              onChange={(event) =>
                updateCallFilters({ createdFromUtc: event.target.value })
              }
              aria-label="Created from date"
              title="Created from"
            />
            <input
              type="date"
              value={filters.createdToUtc}
              onChange={(event) =>
                updateCallFilters({ createdToUtc: event.target.value })
              }
              aria-label="Created to date"
              title="Created to"
            />
            <select
              value={filters.status}
              onChange={(event) => updateCallFilters({ status: event.target.value })}
            >
              <option value="">All statuses</option>
              <option value="Collecting">Collecting</option>
              <option value="Queued">Queued</option>
              <option value="Processing">Processing</option>
              <option value="Completed">Completed</option>
              <option value="Failed">Failed</option>
            </select>
            <select
              value={filters.sentiment}
              onChange={(event) =>
                updateCallFilters({ sentiment: event.target.value })
              }
            >
              <option value="">All sentiment</option>
              <option value="positive">Positive</option>
              <option value="neutral">Neutral</option>
              <option value="negative">Negative</option>
            </select>
            <input
              type="number"
              max={activeQaScoreMaximum}
              value={filters.minQaScore}
              onChange={(event) => updateCallFilters({ minQaScore: event.target.value })}
              placeholder="Min QA score"
            />
            <input
              type="number"
              max={activeQaScoreMaximum}
              value={filters.maxQaScore}
              onChange={(event) => updateCallFilters({ maxQaScore: event.target.value })}
              placeholder="Max QA score"
            />
            <MultiSelectDropdown
              label={t("Agent phones")}
              options={agentPhoneOptions}
              selectedValues={agentPhoneValues}
              onChange={(values) => updateMultiFilter("agentPhones", "agentPhone", values)}
            />
            <MultiSelectDropdown
              label={t("Customer phones")}
              options={customerPhoneOptions}
              selectedValues={customerPhoneValues}
              onChange={(values) => updateMultiFilter("customerPhones", "customerPhone", values)}
            />
            <button
              type="submit"
              className="refresh-button button-with-icon"
              disabled={!canQueryApi || callsLoading}
            >
              <span>{callsLoading ? "Loading..." : "Refresh"}</span>
              <RefreshIcon spinning={callsLoading} />
            </button>
            </form>

            <div className="score-summary-grid" aria-label="Score summary">
              {scoreSummaryMetrics.map((metric) => (
                <article key={metric.label}>
                  <span>{metric.label}</span>
                  <strong>
                    {metric.isQa
                      ? formatQaScore(
                          metric.summary?.average,
                          activeQaScoreMaximum,
                        )
                      : formatSummaryNumber(metric.summary?.average)}
                  </strong>
                  <small>Cumulative {formatSummaryNumber(metric.summary?.cumulative)}</small>
                  {metric.summary?.missingCount != null ? (
                    <small>Missing {formatSummaryNumber(metric.summary.missingCount, 0)}</small>
                  ) : null}
                  {metric.summary?.notApplicableCount != null ? (
                    <small>
                      Not applicable {formatSummaryNumber(metric.summary.notApplicableCount, 0)}
                    </small>
                  ) : null}
                </article>
              ))}
            </div>

            <div className="workspace">
              <div className="list-column">
                {calls.length === 0 ? (
                  <div className="empty-state">
                    {canReviewKnowledge && filters.onlyKnowledgeIssues ? (
                      <>
                        <h3>{callsLoading ? t("Loading...") : t("No knowledge issues found")}</h3>
                        {!callsLoading && <p>{t("No current contradictions match these filters. Clear Knowledge issues only to see other calls.")}</p>}
                      </>
                    ) : (
                      <>
                        <h3>No calls loaded yet</h3>
                        <p>
                          {settings.userRole?.toLowerCase() === "user"
                            ? "No agents have been assigned to your account. Contact your administrator."
                            : "Save your connection settings, then load or upload a call."}
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="calls-grid" role="table" aria-label="Conversations">
                    <div className="calls-grid-header" role="row">
                      <span>Conversation</span>
                      <span>Agent</span>
                      <span>Status</span>
                      <span>Sentiment</span>
                      <span>CSAT Score</span>
                      <span>QA Score</span>
                      <span>Language</span>
                      <span>Datetime</span>
                    </div>

                    {calls.map((call) => {
                      const gridDate = formatGridDate(call.createdUtc);
                      const displayName = getConversationDisplayName(call);

                      return (
                        <Fragment key={call.conversationId}>
                          <div
                            className={`call-row ${call.sentiment ? `row-${call.sentiment.toLowerCase()}` : ""} ${selectedId === call.conversationId ? "selected" : ""}`}
                            onClick={canSeeDetails ? (event) => handleRowClick(call.conversationId, event) : undefined}
                            onKeyDown={canSeeDetails ? (event) => handleRowKeyDown(event, call.conversationId) : undefined}
                            role="row"
                            style={canSeeDetails ? undefined : { cursor: "default" }}
                            tabIndex={canSeeDetails ? 0 : undefined}
                          >
                            <span className="call-row-primary">
                              <span className="call-row-id" data-i18n-skip>{displayName}</span>
                              <span className="conversation-source-line">
                                <span className={`source-badge ${isTextConversation(call) ? "source-badge-text" : "source-badge-voice"}`}>
                                  {getConversationSourceLabel(call)}
                                </span>
                                {canReviewKnowledge && (call.knowledgeContradictionCount ?? 0) > 0 && (
                                  <span className="call-knowledge-flag" title={t("Open the call to review the agent’s statement and the approved policy")}>
                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                      <path d="M8 2 1.5 14h13L8 2ZM8 6.5v3M8 12v-.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                    {t("Knowledge issues")} · {call.knowledgeContradictionCount}
                                  </span>
                                )}
                                {isTextConversation(call) && getProviderChannelLabel(call) ? (
                                  <span className="source-provider-channel" data-i18n-skip>{getProviderChannelLabel(call)}</span>
                                ) : null}
                              </span>
                            </span>
                            <span className="call-row-agent" data-i18n-skip>
                              {getPartySummary(call.agentInfo).primary}
                            </span>
                            <span className={`tag ${isInProgressStatus(call.status) ? "tag-progress" : ""}`}>
                              {isInProgressStatus(call.status) ? (
                                <span className="status-inline">
                                  <span className="status-pulse" />
                                  {enumLabel("status", call.status)}
                                </span>
                              ) : (
                                enumLabel("status", call.status)
                              )}
                            </span>
                            <span className={classForSentiment(call.sentiment)}>
                              {enumLabel("sentiment", call.sentiment)}
                            </span>
                            <span>
                              {call.satisfactionScore == null ? (
                                <span className="muted-cell">-</span>
                              ) : (
                                <span className={`csat-pill ${csatTone(call.satisfactionScore)}`}>
                                  {call.satisfactionScore}
                                </span>
                              )}
                            </span>
                            <QaScoreBadge
                              score={call.qaScore}
                              earnedPoints={call.qaEarnedPoints}
                              possiblePoints={call.qaPossiblePoints}
                              isApplicable={call.qaIsApplicable}
                              status={call.qaStatus}
                              notApplicableReason={call.qaNotApplicableReason}
                              maximumScore={activeQaScoreMaximum}
                              compact
                            />
                            <span className="call-row-language">{call.language ?? "No language"}</span>
                            <span className="call-row-date">
                              <span>{gridDate.date}</span>
                              {gridDate.time ? <span>{gridDate.time}</span> : null}
                            </span>
                            {call.error ? <span className="error-text call-row-error">{call.error}</span> : null}
                          </div>
                          {selectedId === call.conversationId ? (
                            <div
                              className="inline-detail-target"
                              ref={(node) => {
                                if (node && detailPortalTarget !== node) {
                                  setDetailPortalTarget(node);
                                }
                              }}
                            />
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid-pager">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => handlePageChange(filters.page - 1)}
                  disabled={callsLoading || filters.page <= 1}
                >
                  Previous
                </button>
                <span>
                  {t("Page {{page}} - {{summary}} - {{size}} per page", {
                    page: formatSummaryNumber(filters.page, 0),
                    summary: pagerSummary,
                    size: formatSummaryNumber(filters.pageSize, 0),
                  })}
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => handlePageChange(filters.page + 1)}
                  disabled={callsLoading || !canLoadNextCallsPage}
                >
                  Next
                </button>
              </div>

              {canSeeDetails && detailPortalTarget
                ? createPortal(
                    <div className="detail-column inline-detail">
              {!selectedId ? (
                <div className="empty-state">
                  <h3>Select a call</h3>
                  <p>The call detail view will appear here.</p>
                </div>
              ) : detailLoading ? (
                <div className="empty-state">
                  <h3>Loading analysis</h3>
                  <p>Fetching transcript, diarization, and scoring data.</p>
                </div>
              ) : detail ? (
                <>
                  <header className="call-detail-header">
                    <div className="call-detail-heading-row">
                      <div>
                        <p className="eyebrow">{detailIsText ? "Conversation detail" : "Call detail"}</p>
                        <h3>{getConversationDisplayName(detail)}</h3>
                        <span className="conversation-source-line">
                          <span className={`source-badge ${detailIsText ? "source-badge-text" : "source-badge-voice"}`}>
                            {getConversationSourceLabel(detail)}
                          </span>
                          {detailProviderChannel ? <span className="source-provider-channel" data-i18n-skip>{detailProviderChannel}</span> : null}
                        </span>
                      </div>
                      <div className="call-detail-heading-actions">
                        <span className={`tag ${isInProgressStatus(detail.status) ? "tag-progress" : ""}`}>
                          {enumLabel("status", detail.status)}
                        </span>
                        {write("textConnectors.finalize") && detailIsText && detail.status.trim().toLowerCase() === "collecting" && detail.textConnectorAccountId ? (
                          <button type="button" onClick={() => void handleFinalizeTextConversation()} disabled={textFinalizing}>
                            {textFinalizing ? "Finalizing…" : "Finalize and analyze"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {textFinalizeError ? <p className="error-text text-finalize-error" role="alert">{textFinalizeError}</p> : null}
                  </header>

                  {canReviewKnowledge && read("knowledgeBase") && selectedId === detail.conversationId &&
                    calls.some(call => call.conversationId === selectedId && (call.knowledgeContradictionCount ?? 0) > 0) && (
                      <KnowledgeIssues settings={settings} conversationId={selectedId} />
                    )}

                  <section className="conversation-summary-card" aria-label="Conversation summarization">
                    <dl className="conversation-summary-meta">
                      <div>
                        <dt>Main Topic:</dt>
                        <dd data-i18n-skip={mainTopic ? "true" : undefined}>{mainTopic || "N/A"}</dd>
                      </div>
                      <div>
                        <dt>Direction:</dt>
                        <dd className="conversation-summary-direction">
                          <span>{callDirection}</span>
                          {detail.isInbound == null ? null : (
                            <span
                              className={`direction-badge ${detail.isInbound ? "direction-inbound" : "direction-outbound"}`}
                              aria-hidden="true"
                            >
                              {detail.isInbound ? "←" : "→"}
                            </span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Agent:</dt>
                        <dd data-i18n-skip>{agentSummary.primary}</dd>
                      </div>
                      <div>
                        <dt>Customer:</dt>
                        <dd data-i18n-skip>{customerOverview}</dd>
                      </div>
                      <div>
                        <dt>Related Department:</dt>
                        <dd data-i18n-skip={relatedDepartment ? "true" : undefined}>{relatedDepartment ?? "N/A"}</dd>
                      </div>
                      <div>
                        <dt>Task Urgency:</dt>
                        <dd>
                          {taskUrgency ? (
                            <span className={`urgency-badge urgency-${taskUrgency.toLowerCase()}`}>
                              {enumLabel("urgency", taskUrgency)}
                            </span>
                          ) : (
                            "N/A"
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Topics:</dt>
                        <dd>
                          {secondaryTopics.length > 0 ? (
                            <span className="summary-topic-list">
                              {secondaryTopics.map((topic, index) => (
                                <span key={`${topic}-${index}`} className="summary-topic-chip" data-i18n-skip>
                                  {topic}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className="summary-topic-empty">N/A</span>
                          )}
                        </dd>
                      </div>
                    </dl>

                    <div className="conversation-summary-copy">
                      <div className="conversation-summary-heading">
                        <ConversationSummaryIcon />
                        <h4>Conversation Summarization</h4>
                      </div>
                      {summary ? <p data-i18n-skip>{summary}</p> : <p>No conversation summary available yet.</p>}
                    </div>
                  </section>

                  {read("audio") && !detailIsText &&
                  !(
                    submissionProgress.conversationId === detail.conversationId &&
                    submissionProgress.source === "transcript"
                  ) ? (
                    <ConversationPlayback
                      audioUrl={audioUrl}
                      audioDownloadFileName={
                        detail.originalAudioFileName ??
                        getConversationDisplayName(detail)
                      }
                      audioRef={audioRef}
                      segments={detail.segments}
                      durationSeconds={detail.durationSeconds}
                      playbackTimeSeconds={playbackTimeSeconds}
                      isPreparing={audioLoading || audioPendingFor === detail.conversationId}
                      onPlaybackTimeChange={setPlaybackTimeSeconds}
                    />
                  ) : null}

                  <SttDiagnostics stt={detail.stt} />

                  {videoStats ? (
                    <section className="detail-section video-analysis-section">
                      <div className="video-analysis-heading">
                        <h4>Video Analysis</h4>
                        {latestVideoLabel || latestVideoScoreLabel ? (
                          <span className="video-analysis-latest">
                            Latest: {[latestVideoLabel, latestVideoScoreLabel].filter(Boolean).join(" / ")}
                          </span>
                        ) : null}
                      </div>

                      <div className="video-analysis-grid">
                        {videoOverviewCards.map((card) => (
                          <article key={card.label} className="routing-card video-analysis-card">
                            <label>{card.label}</label>
                            <strong>{card.value}</strong>
                          </article>
                        ))}
                      </div>

                      <div className="video-analysis-columns">
                        {videoEmotionEntries.length > 0 ? (
                          <article className="video-analysis-block">
                            <h5>Emotion distribution</h5>
                            <div className="video-metric-list">
                              {videoEmotionEntries.map(([key, value]) => (
                                <div key={key} className="video-metric-row">
                                  <span>{formatVideoMetricLabel(key)}</span>
                                  <strong>{formatVideoMetricValue(value)}</strong>
                                </div>
                              ))}
                            </div>
                          </article>
                        ) : null}

                        {videoAverageAttributeEntries.length > 0 ? (
                          <article className="video-analysis-block">
                            <h5>Average attributes</h5>
                            <div className="video-metric-list">
                              {videoAverageAttributeEntries.map(([key, value]) => (
                                <div key={key} className="video-metric-row">
                                  <span>{formatVideoMetricLabel(key)}</span>
                                  <strong>{formatVideoMetricValue(value)}</strong>
                                </div>
                              ))}
                            </div>
                          </article>
                        ) : null}

                        {videoQualityEntries.length > 0 ? (
                          <article className="video-analysis-block">
                            <h5>Quality</h5>
                            <div className="video-metric-list">
                              {videoQualityEntries.map(([key, value]) => (
                                <div key={key} className="video-metric-row">
                                  <span>{formatVideoMetricLabel(key)}</span>
                                  <strong>{formatVideoMetricValue(value)}</strong>
                                </div>
                              ))}
                            </div>
                          </article>
                        ) : null}
                      </div>

                      {roleMappingEntries.length > 0 || recentAgentTipsHistory.length > 0 ? (
                        <div className="video-analysis-meta">
                          {roleMappingEntries.length > 0 ? (
                            <div className="video-analysis-meta-row">
                              <span>Role mapping</span>
                              <div className="token-panel">
                                {roleMappingEntries.map(([speaker, role]) => (
                                  <span key={speaker} className="token-chip">
                                    {speaker}: {role}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          {recentAgentTipsHistory.length > 0 ? (
                            <div className="video-analysis-meta-row">
                              <span>Agent Assist history</span>
                              <div className="video-tips-history">
                                {recentAgentTipsHistory.map((block, blockIndex) => {
                                  const tips = Array.isArray(block.tips)
                                    ? block.tips.map((tip) => String(tip)).filter(Boolean)
                                    : [];
                                  const topic = readDetailString(block, "topic") ?? "general";
                                  const customerIntent =
                                    readDetailString(block, "customerIntent", "customer_intent") ?? "";
                                  const updatedAt = readDetailString(block, "updatedAt");

                                  return (
                                    <details
                                      key={`${topic}-${updatedAt ?? blockIndex}`}
                                      className="video-tips-block"
                                    >
                                      <summary>
                                        <strong>{formatVideoMetricLabel(topic)}</strong>
                                        {customerIntent ? (
                                          <span>{formatVideoMetricLabel(customerIntent)}</span>
                                        ) : null}
                                      </summary>
                                      {tips.length > 0 ? (
                                        <ol>
                                          {tips.map((tip, tipIndex) => (
                                            <li key={`${topic}-${tipIndex}`} data-i18n-skip>{tip}</li>
                                          ))}
                                        </ol>
                                      ) : (
                                        <p>No tips recorded for this update.</p>
                                      )}
                                      {updatedAt ? <small>Updated {formatDate(updatedAt)}</small> : null}
                                    </details>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </section>
                  ) : null}

                  <div className="detail-panels figma-detail-panels">
                    {!detailIsText ? (
                      <section className="detail-section emotion-timeline-section">
                        <h4>Emotional Timeline</h4>
                        <div className="scroll-panel emotion-timeline-panel">
                          <EmotionalTimeline
                            segments={detail.segments}
                            durationSeconds={detail.durationSeconds}
                            playbackTimeSeconds={playbackTimeSeconds}
                            onSeek={handleSeekToSegment}
                          />
                        </div>
                      </section>
                    ) : null}

                    <div className="detail-lower-grid">
                      <section className="detail-section diarization-section">
                        <h4>{detailIsText ? "Conversation" : "Diarization"}</h4>
                        <div ref={diarizationContainerRef} className={`scroll-panel chat-panel figma-chat-panel ${detailIsText ? "text-chat-panel" : ""}`}>
                          {detailConversationSegments.length === 0 ? (
                            <p>{detailIsText ? "No messages available yet." : "No speaker segments available."}</p>
                          ) : (
                            detailConversationSegments.map((segment, index) => {
                              const confidence =
                                !detailIsText && typeof segment.emotion?.confidence === "number"
                                  ? formatPercentage(segment.emotion.confidence)
                                  : "";
                              const emotionClass = hasDisplayEmotion(segment.emotion)
                                ? classForEmotion(segment.emotion.label)
                                : "emotion-neutral";
                              const roleLabel =
                                segment.role === "AGENT"
                                  ? "Agent"
                                  : segment.role === "CUSTOMER"
                                    ? "Customer"
                                    : segment.speaker;

                              return (
                                <article
                                  data-segment-index={index}
                                  aria-current={!detailIsText && activeSegmentIndex === index ? "true" : undefined}
                                  key={`${segment.speaker}-${index}`}
                                  className={`segment-card detail-segment-card role-${(segment.role ?? "UNKNOWN").toLowerCase()} ${!detailIsText && activeSegmentIndex === index ? "segment-active" : ""}`}
                                  onClick={detailIsText ? undefined : () => handleSeekToSegment(segment.startMs)}
                                >
                                  <div className="detail-segment-head">
                                    <strong>{roleLabel}</strong>
                                    {confidence ? (
                                      <span className={`emotion-confidence ${emotionClass}`}>
                                        {confidence}
                                      </span>
                                    ) : null}
                                  </div>
                                  <p data-i18n-skip>{segment.text}</p>
                                  {!detailIsText ? (
                                    <span className="detail-segment-time">
                                      {formatTimestamp(segment.startMs)}-{formatTimestamp(segment.endMs)}
                                    </span>
                                  ) : null}
                                </article>
                              );
                            })
                          )}
                        </div>
                      </section>

                      <div className="detail-right-stack">
                        <section className="detail-section keyword-alerts-section">
                          <h4>Keyword Alerts</h4>
                          <div className="scroll-panel keyword-panel figma-keyword-panel">
                            {keywordMatches.length > 0 ? (
                              keywordMatches.map((match) => (
                                <article key={match.rule.id} className="keyword-alert-row">
                                  <div className="keyword-alert-labels" aria-hidden="true">
                                    <span>Alert label:</span>
                                    <span>Keyword:</span>
                                    <span>Action:</span>
                                  </div>
                                  <div
                                    className="keyword-alert-card"
                                    style={{
                                      backgroundColor: `${match.rule.color}33`,
                                    }}
                                  >
                                    <strong data-i18n-skip>{match.rule.alertLabel || match.rule.phrase}</strong>
                                    <p data-i18n-skip>{match.rule.phrase}</p>
                                    {match.rule.actionText
                                      ? <p data-i18n-skip>{match.rule.actionText}</p>
                                      : <p>No action set.</p>}
                                  </div>
                                </article>
                              ))
                            ) : keywordRules.length > 0 ? (
                              <p>No configured keywords were found in this transcript.</p>
                            ) : (
                              <p>No keyword rules yet. Add them from the dashboard to trigger transcript alerts.</p>
                            )}
                          </div>
                        </section>

                        <section className="detail-section">
                          <h4>Customer Concerns</h4>
                          <div className="scroll-panel concern-panel figma-concern-panel">
                            {customerConcerns.length > 0 ? (
                              customerConcerns.map((concern, index) => {
                                const resolved = Boolean(concern.resolved);
                                const actionsTaken = Array.isArray(concern.actionsTaken)
                                  ? (concern.actionsTaken as string[])
                                  : [];
                                const solution =
                                  actionsTaken.length > 0
                                    ? actionsTaken.join(" ")
                                    : String(concern.solution ?? concern.resolution ?? "No solution recorded.");

                                return (
                                  <article key={`concern-${index}`} className="concern-card figma-concern-card">
                                    <span className={`bool-badge ${resolved ? "bool-true" : "bool-false"}`}>
                                      {resolved ? "Resolved" : "Not resolved"}
                                    </span>
                                    <dl>
                                      <div>
                                        <dt>Topic:</dt>
                                        <dd data-i18n-skip={concern.concern ? "true" : undefined}>{String(concern.concern ?? t("Concern {{number}}", {
                                          number: formatSummaryNumber(index + 1, 0),
                                        }))}</dd>
                                      </div>
                                      {concern.customerQuestion ? (
                                        <div>
                                          <dt>Question:</dt>
                                          <dd data-i18n-skip>{String(concern.customerQuestion)}</dd>
                                        </div>
                                      ) : null}
                                      <div>
                                        <dt>Solution:</dt>
                                        <dd data-i18n-skip>{solution}</dd>
                                      </div>
                                    </dl>
                                  </article>
                                );
                              })
                            ) : (
                              <p>No customer concerns available.</p>
                            )}
                          </div>
                        </section>

                        <section className="detail-section">
                          <h4>Coaching Assistance</h4>
                          <div className="scroll-panel coaching-panel figma-coaching-panel">
                            {coachingAssistance.length > 0 ? (
                              coachingAssistance.map((item, index) => (
                                <article key={`coaching-${index}`} className="coaching-card figma-coaching-card">
                                  <span>[{index + 1}]</span>
                                  <p data-i18n-skip>{item}</p>
                                </article>
                              ))
                            ) : (
                              <p>No coaching assistance available.</p>
                            )}
                          </div>
                        </section>

                        <DetailAccordion title="Original Transcription">
                          <div className="scroll-panel prose-block copy-panel detail-transcript-panel">
                            <button
                              type="button"
                              className={`icon-button ${copiedSection === "transcript" ? "is-copied" : ""}`}
                              onClick={() => void handleCopy("transcript", transcript)}
                              disabled={!transcript}
                              aria-label="Copy original transcription"
                              title={copiedSection === "transcript" ? "Copied" : "Copy"}
                            >
                              <CopyIcon />
                            </button>
                            {transcript ? <span data-i18n-skip>{transcript}</span> : "No original transcription available yet."}
                          </div>
                        </DetailAccordion>

                        <DetailAccordion title="Redacted Transcription">
                          <div className="scroll-panel prose-block redacted-panel detail-transcript-panel">
                            {redactedTranscript
                              ? <span data-i18n-skip>{renderRedactedTranscript(redactedTranscript)}</span>
                              : "No redacted transcription available yet."}
                          </div>
                        </DetailAccordion>

                        <DetailAccordion title="Raw Analysis">
                          <div className="raw-analysis-grid">
                            <article className="routing-card">
                              <label>Status</label>
                              <strong className={isInProgressStatus(detail.status) ? "status-animated-text" : ""}>
                                {detail.status}
                              </strong>
                            </article>
                            <article className="routing-card">
                              <label>Direction</label>
                              <strong>{callDirection}</strong>
                            </article>
                            <article className="routing-card">
                              <label>Sentiment</label>
                              <strong>{detail.sentiment ? enumLabel("sentiment", detail.sentiment) : "-"}</strong>
                            </article>
                            <article className="routing-card">
                              <label>Satisfaction</label>
                              <strong>{detail.satisfactionScore ?? "-"}</strong>
                            </article>
                            <article className="routing-card">
                              <label>Friendliness</label>
                              <strong><FriendlinessIndicator value={detail.friendlinessScore} /></strong>
                            </article>
                            <article className="routing-card">
                              <label>Department</label>
                              <strong>{relatedDepartment ?? "N/A"}</strong>
                            </article>
                            <article className="routing-card">
                              <label>Task urgency</label>
                              <strong className={`urgency-badge ${taskUrgency ? `urgency-${taskUrgency.toLowerCase()}` : ""}`}>
                                {taskUrgency ? enumLabel("urgency", taskUrgency) : "N/A"}
                              </strong>
                            </article>
                            <article className="routing-card">
                              <label>Agent</label>
                              <strong>{agentSummary.primary}</strong>
                              {agentSummary.meta.map((item) => (
                                <span key={item} className="routing-meta">{item}</span>
                              ))}
                            </article>
                            <article className="routing-card">
                              <label>Customer</label>
                              <strong>{customerSummary.primary}</strong>
                              {customerSummary.meta.map((item) => (
                                <span key={item} className="routing-meta">{item}</span>
                              ))}
                            </article>
                            {summary ? (
                              <article className="routing-card raw-analysis-wide">
                                <label>Summary</label>
                                <p>{summary}</p>
                              </article>
                            ) : null}
                            {mainTopic || secondaryTopics.length > 0 ? (
                              <article className="routing-card raw-analysis-wide">
                                <label>Topics</label>
                                <div className="token-panel">
                                  {mainTopic ? (
                                    <span className="main-topic-badge">
                                      <span className="main-topic-label">Main topic</span>
                                      <strong>{mainTopic}</strong>
                                    </span>
                                  ) : null}
                                  {secondaryTopics.map((topic, index) => (
                                    <span key={`${topic}-${index}`} className="token-chip">
                                      {topic}
                                    </span>
                                  ))}
                                </div>
                              </article>
                            ) : null}
                            {entityEntries.length > 0 ? (
                              <article className="routing-card raw-analysis-wide">
                                <label>Entities</label>
                                <div className="entity-panel">
                                  {entityEntries.map(([key, value]) => (
                                    <div key={key} className="entity-group">
                                      <strong>{key}</strong>
                                      <div className="token-panel">
                                        {Array.isArray(value) ? (
                                          value.map((item, index) => (
                                            <span key={`${key}-${index}`} className="token-chip">
                                              {String(item)}
                                            </span>
                                          ))
                                        ) : (
                                          <span className="token-chip">{String(value)}</span>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </article>
                            ) : null}
                          </div>
                          <pre className="scroll-panel code-block raw-analysis-code">
                            {JSON.stringify(detail.analysis, null, 2)}
                          </pre>
                        </DetailAccordion>
                      </div>
                    </div>

                    {read("qaReviews") && <DetailAccordion title="QA Evaluation" className="qa-evaluation-accordion">
                      <QaEvaluationPanel
                        qa={detail.qa}
                        isCompleted={isCompletedStatus(detail.status)}
                        isRecalculating={qaRecalculating}
                        onRecalculate={() => void handleRecalculateQa()}
                        recalculateError={qaRecalculateError}
                        generatedAtLabel={formatDate(detail.qa?.evaluation?.generatedAtUtc)}
                        initiallyExpanded
                        canManageQaScore={canManageQaScore}
                        canRunRecalculation={canRunRecalculation}
                        qaScoreMaximum={activeQaScoreMaximum}
                        qaScoringMode={activeQaScoringMode}
                        onSaveManualCorrection={handleSaveManualQa}
                        onApplicabilityChange={handleQaApplicabilityChange}
                      />
                    </DetailAccordion>}
                  </div>

                  {detail.error ? <p className="error-text">{t("Processing error:")} {renderTranscriptionError(detail.error)}</p> : null}
                </>
              ) : (
                <div className="empty-state">
                  <h3>Call not available</h3>
                  <p>Try refreshing the list or selecting a different conversation.</p>
                </div>
              )}
                    </div>,
                    detailPortalTarget,
                  )
                : null}
            </div>
          </section>
        ) : null}
      </main>

      {canUpload && isUploadModalOpen ? (
        <div className="modal-backdrop" onClick={() => setIsUploadModalOpen(false)}>
          <section className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>Upload call</h2>
              <p>The conversation ID is generated automatically for each upload.</p>
            </div>

            <form className="grid-form" onSubmit={handleUpload}>
              <label>
                Conversation ID
                <input value={uploadState.conversationId} readOnly />
              </label>

              <label>
                Generate new ID
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    setUploadState((current) => ({
                      ...current,
                      conversationId: generateConversationId(),
                    }))
                  }
                >
                  Regenerate
                </button>
              </label>

              <fieldset className="input-source-selector full-width">
                <legend>Input source</legend>
                <div className="input-source-options" role="radiogroup" aria-label="Input source">
                  {([
                    ["audio-file", "Audio file"],
                    ["audio-url", "Audio URL"],
                    ["transcript", "Transcript/chat text"],
                  ] as const).map(([value, label]) => (
                    <label key={value} className={uploadState.source === value ? "selected" : ""}>
                      <input
                        type="radio"
                        name="inputSource"
                        value={value}
                        checked={uploadState.source === value}
                        onChange={() => {
                          setUploadValidationMessage("");
                          setUploadErrorMessage("");
                          setUploadState((current) => selectCallInputSource(current, value));
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              {uploadState.source === "audio-url" ? (
                <label className="full-width">
                  Audio URL
                  <input
                    type="url"
                    value={uploadState.url}
                    onChange={(event) => {
                      setUploadErrorMessage("");
                      setUploadState((current) => ({ ...current, url: event.target.value }));
                    }}
                    placeholder="https://storage.example.com/call.wav?signature=..."
                    required
                  />
                </label>
              ) : null}

              {uploadState.source === "audio-file" ? (
                <label className="full-width">
                  Local audio or MOV files
                  <input
                    type="file"
                    accept="audio/*,.mov,video/quicktime"
                    multiple
                    onChange={(event) => {
                      setUploadValidationMessage("");
                      setUploadErrorMessage("");
                      setUploadState((current) => ({
                        ...current,
                        files: Array.from(event.target.files ?? []),
                      }));
                    }}
                  />
                </label>
              ) : null}

              {uploadState.source === "transcript" ? (
                <div className="transcript-input full-width">
                  <label htmlFor="call-transcript">Transcript/chat text</label>
                  <textarea
                    id="call-transcript"
                    value={uploadState.transcript}
                    maxLength={MAX_TRANSCRIPT_LENGTH}
                    rows={10}
                    onChange={(event) => {
                      setUploadErrorMessage("");
                      setUploadState((current) => ({
                        ...current,
                        transcript: event.target.value,
                      }));
                    }}
                    placeholder={"AGENT: Hello, how can I help?\nCUSTOMER: My payment failed.\nI see an error message.\nI will check your account."}
                    required
                  />
                  <div className="transcript-counter" data-i18n-skip>
                    {formatSummaryNumber(uploadState.transcript.length, 0)} / {formatSummaryNumber(MAX_TRANSCRIPT_LENGTH, 0)} characters
                  </div>
                  <div className="transcript-help">
                    <p>Every non-empty line is one chat message. Speaker labels are optional, and unlabeled messages are inferred independently.</p>
                    <p>Explicit AGENT/CUSTOMER, Operator/Client, Russian, and Armenian role labels are preserved. Agent and customer names below are also recognized as speaker labels.</p>
                    <pre data-i18n-skip>{"AGENT: Hello, how can I help?\nCUSTOMER: My payment failed.\nI see an error message.\nI will check your account."}</pre>
                  </div>
                </div>
              ) : null}

              {uploadState.source === "audio-file" && uploadState.files.length > 0 ? (
                <div className="upload-selection full-width">
                  <strong>{uploadState.files.length} file(s) selected</strong>
                  <ul className="upload-file-list">
                    {uploadState.files.map((file) => (
                      <li key={`${file.name}-${file.lastModified}`}>
                        <span>{file.name}</span>
                        <span>{formatSummaryNumber(file.size / 1024 / 1024, 2)} MB</span>
                      </li>
                    ))}
                  </ul>
                  <p>
                    A separate random conversation ID will be generated for each local file during upload.
                  </p>
                </div>
              ) : null}

              <details className="upload-metadata upload-stt-options full-width">
                <summary>Advanced transcription controls</summary>
                <div className="upload-metadata-grid">
                  <label className={uploadState.source === "transcript" ? "full-width" : ""}>
                    Language
                    <select
                      value={uploadState.language}
                      onChange={(event) =>
                        setUploadState((current) => ({
                          ...current,
                          language: event.target.value,
                        }))
                      }
                    >
                      <option value="">
                        {companySttSettings
                          ? `Company default (${getAnalysisLanguageLabel(companySttSettings.defaultLanguage)})`
                          : "Company default"}
                      </option>
                      {uploadState.language && !["auto", "en", "hy", "ru"].includes(uploadState.language) ? (
                        <option value={uploadState.language}>{uploadState.language.toUpperCase()} (company default)</option>
                      ) : null}
                      <option value="auto">Automatic / multilingual (recommended)</option>
                      <option value="hy">Armenian</option>
                      <option value="ru">Russian</option>
                      <option value="en">English</option>
                    </select>
                    <small>
                      {companySttSettings
                        ? `Company default: ${getAnalysisLanguageLabel(companySttSettings.defaultLanguage)}.`
                        : "Automatic mode lets the backend choose the language."}
                    </small>
                  </label>

                  {uploadState.source !== "transcript" ? (
                    <label>
                      Audio enhancement
                      <select
                        value={uploadState.enhancement}
                        onChange={(event) =>
                          setUploadState((current) => ({
                            ...current,
                            enhancement: event.target.value,
                          }))
                        }
                      >
                        <option value="">
                          {companySttSettings
                            ? `Company default (${companySttSettings.enableAudioEnhancement ? "automatic" : "off"})`
                            : "Company default"}
                        </option>
                        <option value="auto">Automatic (recommended)</option>
                        <option value="off">Off — always use original audio</option>
                        <optgroup label="Advanced / testing">
                          <option value="sidon">Try enhanced audio</option>
                          <option value="force-sidon">Force enhanced audio (testing only)</option>
                        </optgroup>
                      </select>
                      <small>
                        Enhancement can improve poor-quality audio. “Force enhanced audio” is for
                        testing and should not normally be used in production.
                      </small>
                    </label>
                  ) : null}
                </div>
              </details>

              <details className="upload-metadata full-width">
                <summary>Optional call metadata</summary>
                <div className="upload-metadata-grid">
                  <label>Agent name<input value={uploadState.agentName} onChange={(event) => setUploadState((current) => ({ ...current, agentName: event.target.value }))} /></label>
                  <label>Agent external ID<input value={uploadState.agentExternalId} onChange={(event) => setUploadState((current) => ({ ...current, agentExternalId: event.target.value }))} /></label>
                  <label>Agent phone<input type="tel" value={uploadState.agentPhone} onChange={(event) => setUploadState((current) => ({ ...current, agentPhone: event.target.value }))} /></label>
                  <label>Customer name<input value={uploadState.customerName} onChange={(event) => setUploadState((current) => ({ ...current, customerName: event.target.value }))} /></label>
                  <label>Customer external ID<input value={uploadState.customerExternalId} onChange={(event) => setUploadState((current) => ({ ...current, customerExternalId: event.target.value }))} /></label>
                  <label>Customer phone<input type="tel" value={uploadState.customerPhone} onChange={(event) => setUploadState((current) => ({ ...current, customerPhone: event.target.value }))} /></label>
                  <label>
                    Direction
                    <select value={uploadState.isInbound} onChange={(event) => setUploadState((current) => ({ ...current, isInbound: event.target.value as typeof current.isInbound }))}>
                      <option value="">Not specified</option>
                      <option value="true">Inbound</option>
                      <option value="false">Outbound</option>
                    </select>
                  </label>
                  <label>Bill seconds<input type="number" min="0" step="1" value={uploadState.billSeconds} onChange={(event) => setUploadState((current) => ({ ...current, billSeconds: event.target.value }))} /></label>
                </div>
              </details>

              {uploadState.source !== "transcript" ? (
                <p className="upload-note full-width">
                  Audio and MOV files are supported. Client-side sample-rate validation is
                  temporarily disabled for local uploads. Audio URLs are queued as-is because the
                  browser cannot inspect remote files before upload.
                </p>
              ) : (
                <p className="upload-note full-width">
                  The company transcription language is used unless you explicitly choose an override above.
                </p>
              )}

              {uploadValidationMessage ? (
                <p className="upload-validation full-width">{uploadValidationMessage}</p>
              ) : null}

              {uploadErrorMessage ? (
                <p className="upload-error full-width">{renderTranscriptionError(uploadErrorMessage)}</p>
              ) : null}

              <div className="modal-actions full-width">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setIsUploadModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" disabled={!canQueryApi || uploadSubmitting}>
                  {uploadSubmitting
                    ? "Uploading..."
                    : uploadState.files.length > 1
                      ? "Queue analyses"
                      : "Queue analysis"}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {canUpload && isRecordingModalOpen ? (
        <div className="modal-backdrop" onClick={closeRecordingModal}>
          <section className="modal-card recording-modal" onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>Record call</h2>
              <p>Use your microphone to capture a call recording, then upload it directly.</p>
            </div>

            {recordingState === "recording" ? (
              <div className="recording-splash">
                <div className="recording-orb">
                  <span className="recording-orb-core" />
                </div>
                <div className="recording-bars" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
                <strong>Recording in progress</strong>
                <p>{formatRecordingDuration(recordingDurationSeconds)}</p>
                <button type="button" onClick={stopRecording}>
                  Stop recording
                </button>
              </div>
            ) : (
              <div className="recording-preview">
                <div className="recording-preview-copy">
                  <strong>Recording ready</strong>
                  <p>
                    Duration: {formatRecordingDuration(recordingDurationSeconds)}. Review it, then upload
                    it to the dashboard.
                  </p>
                </div>
                {recordedAudioUrl ? (
                  <audio controls src={recordedAudioUrl} className="audio-player" />
                ) : null}
                {recordingErrorMessage ? <p className="upload-error">{renderTranscriptionError(recordingErrorMessage)}</p> : null}
                <div className="recording-preview-actions">
                  <button type="button" className="secondary-button" onClick={closeRecordingModal}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void openRecordingModal()}
                  >
                    Record again
                  </button>
                  <button type="button" onClick={() => void handleRecordingUpload()} disabled={recordingUploading}>
                    {recordingUploading ? "Uploading..." : "Upload recording"}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {canSeeDetails && isKeywordManagerOpen ? (
        <div className="modal-backdrop" onClick={() => setIsKeywordManagerOpen(false)}>
          <section className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>Keyword rules</h2>
              <p>
                Configure transcript keywords that should trigger alerts and recommended actions.
                These rules are saved only in this browser for now.
              </p>
            </div>

            <div className="keyword-manager">
              <div className="editor-group-head">
                <h3>Rules</h3>
                <button type="button" className="secondary-button small-button" onClick={addKeywordRule}>
                  Add keyword
                </button>
              </div>

              {keywordRules.length > 0 ? (
                <div className="keyword-rule-list">
                  {keywordRules.map((rule, index) => (
                    <article key={rule.id} className="keyword-rule-card">
                      <div className="editor-group-head">
                        <h3>Rule {index + 1}</h3>
                        <button
                          type="button"
                          className="secondary-button small-button"
                          onClick={() => removeKeywordRule(rule.id)}
                        >
                          Remove
                        </button>
                      </div>

                      <div className="grid-form keyword-rule-grid">
                        <label>
                          Keyword or phrase
                          <input
                            value={rule.phrase}
                            onChange={(event) =>
                              updateKeywordRule(rule.id, "phrase", event.target.value)
                            }
                            placeholder="chargeback"
                          />
                        </label>

                        <label>
                          Alert label
                          <input
                            value={rule.alertLabel}
                            onChange={(event) =>
                              updateKeywordRule(rule.id, "alertLabel", event.target.value)
                            }
                            placeholder="Fraud escalation"
                          />
                        </label>

                        <label>
                          Badge color
                          <input
                            type="color"
                            value={rule.color}
                            onChange={(event) =>
                              updateKeywordRule(rule.id, "color", event.target.value)
                            }
                            className="keyword-color-input"
                          />
                        </label>

                        <label className="full-width">
                          Required action
                          <textarea
                            value={rule.actionText}
                            onChange={(event) =>
                              updateKeywordRule(rule.id, "actionText", event.target.value)
                            }
                            placeholder="Notify fraud operations and review the call immediately."
                            rows={3}
                          />
                        </label>

                        <label className="keyword-toggle">
                          <span>Enabled</span>
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(event) =>
                              updateKeywordRule(rule.id, "enabled", event.target.checked)
                            }
                          />
                        </label>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="empty-state compact-empty-state">
                  <h3>No keyword rules yet</h3>
                  <p>Add a rule to watch transcripts for important words or phrases.</p>
                </div>
              )}
            </div>

            <div className="modal-actions full-width">
              <button type="button" className="secondary-button" onClick={() => setKeywordRules([])}>
                Clear all
              </button>
              <button type="button" onClick={() => setIsKeywordManagerOpen(false)}>
                Done
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {canExportQa && isQaExportModalOpen ? (
        <div className="modal-backdrop" onClick={() => setIsQaExportModalOpen(false)}>
          <section className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>Export QA monitoring questionnaire</h2>
              <p>
                Select completed conversations that already have transcript and analysis data, then
                download the generated questionnaire files.
              </p>
            </div>

            <div className="qa-export-modal">
              <label className="selection-toggle">
                <input
                  type="checkbox"
                  checked={allExportableSelected}
                  onChange={(event) =>
                    setSelectedConversationIds(
                      event.target.checked ? exportableCalls.map((call) => call.conversationId) : [],
                    )
                  }
                  disabled={exportableCalls.length === 0}
                />
                <span>Select all completed conversations</span>
              </label>

              <div className="qa-export-list">
                {exportableCalls.length > 0 ? (
                  exportableCalls.map((call) => (
                    <label key={call.conversationId} className="qa-export-item">
                      <input
                        type="checkbox"
                        checked={selectedConversationIds.includes(call.conversationId)}
                        onChange={() => toggleConversationSelection(call.conversationId)}
                      />
                      <div className="qa-export-copy">
                        <strong>{getConversationDisplayName(call)}</strong>
                        <span>
                          {enumLabel("sentiment", call.sentiment)} · score {call.satisfactionScore ?? "-"} · created{" "}
                          {formatDate(call.createdUtc)}
                        </span>
                      </div>
                    </label>
                  ))
                ) : (
                  <div className="empty-state compact-empty-state">
                    <h3>No completed conversations</h3>
                    <p>Only completed calls can be exported as QA monitoring questionnaires.</p>
                  </div>
                )}
              </div>
            </div>

            <div className="modal-actions full-width">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setIsQaExportModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleQaExport()}
                disabled={selectedConversationIds.length === 0 || qaExportSubmitting}
              >
                {qaExportSubmitting
                  ? "Exporting QA questionnaires..."
                  : selectedConversationIds.length > 0
                    ? t(
                        selectedConversationIds.length === 1
                          ? "Export {{count}} questionnaire"
                          : "Export {{count}} questionnaires",
                        { count: formatSummaryNumber(selectedConversationIds.length, 0) },
                      )
                    : "Export questionnaires"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {isHeaderEditorOpen ? (
        <div className="modal-backdrop" onClick={() => setIsHeaderEditorOpen(false)}>
          <section className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>Edit header graphic</h2>
              <p>Choose which metrics appear in the built-in dashboard graphic. Changes are saved in this browser.</p>
            </div>

            <div className="header-editor-grid">
              <div className="editor-group">
                <div className="editor-group-head">
                  <h3>Bars</h3>
                  <button type="button" className="secondary-button small-button" onClick={addHeaderBar}>
                    Add bar
                  </button>
                </div>

                <div className="editor-list">
                  {headerGraphicConfig.bars.map((metric, index) => (
                    <div key={`bar-${index}`} className="editor-row">
                      <label>
                        Bar {index + 1}
                        <select
                          value={metric}
                          onChange={(event) =>
                            setHeaderGraphicConfig((current) => {
                              const nextBars = [...current.bars];
                              nextBars[index] = event.target.value as HeaderMetric;
                              return { ...current, bars: nextBars };
                            })
                          }
                        >
                          {headerMetricOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="secondary-button small-button"
                        onClick={() => removeHeaderBar(index)}
                        disabled={headerGraphicConfig.bars.length <= 1}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="editor-group">
                <div className="editor-group-head">
                  <h3>Summaries</h3>
                  <button type="button" className="secondary-button small-button" onClick={addHeaderSummary}>
                    Add summary
                  </button>
                </div>

                <div className="editor-list">
                  {headerGraphicConfig.summaries.map((metric, index) => (
                    <div key={`summary-${index}`} className="editor-row">
                      <label>
                        Summary {index + 1}
                        <select
                          value={metric}
                          onChange={(event) =>
                            setHeaderGraphicConfig((current) => {
                              const nextSummaries = [...current.summaries];
                              nextSummaries[index] = event.target.value as HeaderMetric;
                              return { ...current, summaries: nextSummaries };
                            })
                          }
                        >
                          {headerMetricOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="secondary-button small-button"
                        onClick={() => removeHeaderSummary(index)}
                        disabled={headerGraphicConfig.summaries.length <= 1}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="modal-actions full-width">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setHeaderGraphicConfig(defaultHeaderGraphicConfig)}
              >
                Reset defaults
              </button>
              <button type="button" onClick={() => setIsHeaderEditorOpen(false)}>
                Done
              </button>
            </div>
          </section>
        </div>
      ) : null}
      </div>
    </div>
  );
}

export default App;
