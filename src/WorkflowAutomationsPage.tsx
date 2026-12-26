import { permits } from "./permissions";
import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  createWorkflowDestination,
  deleteWorkflowDestination,
  fetchWorkflowDeliveries,
  fetchWorkflowDestinations,
  fetchWorkflowEmailOptions,
  type WorkflowEmailOptions,
  testWorkflowDestination,
  updateWorkflowDestination,
} from "./api";
import type {
  AmoCrmLeadOptions,
  AppSettings,
  WorkflowDelivery,
  WorkflowDestination,
  WorkflowDestinationInput,
  WorkflowPlatform,
  WorkflowTestResult,
} from "./types";
import { getIntlLocale, useI18n } from "./i18n";
import {
  buildWorkflowDestinationRequest,
  emptyAmoCrmLead,
  emptyBitrix24Lead,
  emptyJiraIssue,
  emptyWebhookOptions,
  getAmoCrmAccountOrigin,
  isWebhookPlatform,
  platformLabel,
} from "./workflowDestinationModel";

type WorkflowAutomationsPageProps = {
  settings: AppSettings;
  onUnauthorized: () => void;
};

type KeyValueRow = {
  id: string;
  key: string;
  value: string;
};

type WorkflowDraft = WorkflowDestinationInput;

const alertEvent = "alert.created";
const mailText = {
  en: {
    platform: "Email (SMTP)", destination: "Destination", recipient: "Recipient", user: "User",
    name: "Notify a supervisor", select: "Choose a company user", unavailable: "Recipient unavailable",
    help: "Send a link when a call matches these filters. The recipient must sign in and have access to the call. The email contains no customer details or transcript.",
    setup: "Configure outgoing email under Settings → SMTP to enable email workflows.",
    settings: "Open SMTP settings", loading: "Checking SMTP and loading recipients…",
    failed: "Could not load email options.", retry: "Try again", empty: "No eligible users in this company.",
    shared: "Uses the SMTP server in Settings. Manage keyword notifications under Alerts.",
    actions: "Route completed analyses by email, webhook, Jira, Bitrix24 or amoCRM.",
  },
  hy: {
    platform: "Էլ․ փոստ (SMTP)", destination: "Հասցեատեր", recipient: "Ստացող", user: "Օգտատեր",
    name: "Ծանուցել ղեկավարին", select: "Ընտրեք ընկերության օգտատիրոջը", unavailable: "Ստացողն անհասանելի է",
    help: "Եթե զանգը համապատասխանում է զտիչներին, ուղարկվում է հղում։ Ստացողը պետք է մուտք գործի և ունենա զանգի հասանելիություն։ Նամակը չի ներառում հաճախորդի տվյալները կամ վերծանումը։",
    setup: "Էլ․ փոստով ծանուցումներ ուղարկելու համար կարգավորեք ելքային փոստը «Կարգավորումներ → SMTP» բաժնում։",
    settings: "Բացել SMTP կարգավորումները", loading: "Ստուգվում է SMTP-ն և բեռնվում է ստացողների ցանկը…",
    failed: "Չհաջողվեց բեռնել փոստի կարգավորումները։", retry: "Կրկին փորձել", empty: "Ընկերությունում համապատասխան օգտատերեր չկան։",
    shared: "Օգտագործվում է կարգավորումներում նշված SMTP սերվերը։ Հիմնաբառերի ծանուցումները կառավարեք «Ահազանգեր» բաժնում։",
    actions: "Ավարտված վերլուծություններն ուղարկեք էլ․ փոստով, webhook-ի, Jira-ի, Bitrix24-ի կամ amoCRM-ի միջոցով։",
  },
  ru: {
    platform: "Электронная почта (SMTP)", destination: "Назначение", recipient: "Получатель", user: "Пользователь",
    name: "Уведомить руководителя", select: "Выберите сотрудника компании", unavailable: "Получатель недоступен",
    help: "Если звонок соответствует фильтрам, получатель увидит ссылку в письме. Для просмотра нужно войти в систему и иметь доступ к звонку. Письмо не содержит данных клиента или расшифровки.",
    setup: "Для отправки писем настройте исходящую почту в разделе «Настройки → SMTP».",
    settings: "Открыть настройки SMTP", loading: "Проверяем SMTP и загружаем получателей…",
    failed: "Не удалось загрузить настройки почты.", retry: "Повторить", empty: "В компании нет подходящих пользователей.",
    shared: "Используется SMTP-сервер из настроек. Уведомления о ключевых словах настраиваются в разделе «Оповещения».",
    actions: "Отправляйте результаты анализа по почте, через вебхук, Jira, Bitrix24 или amoCRM.",
  },
};

const alertText = {
  en: {
    intro: "Email a link to a completed analysis or route analyses and alerts to a webhook, Jira, Bitrix24 or amoCRM.",
    help: "Save this HTTPS destination, then select it in an alert rule. New and escalated alerts include a link and severity. Customer details and transcripts stay in SatisfAI.",
    relay: "For Teams, Slack or Telegram, map the webhook’s text field in n8n, Make or Power Automate.",
    url: "Enter a public HTTPS URL without embedded credentials.",
    headers: "Use Authorization, Api-Key or X-* headers. Leave all fields blank to keep saved headers.",
    remove: "Delete this destination and stop delivering alerts to it?",
  },
  hy: {
    intro: "Վերլուծության հղումն ուղարկեք էլ․ փոստով կամ փոխանցեք վերլուծություններն ու ահազանգերը webhook-ի, Jira-ի, Bitrix24-ի կամ amoCRM-ի միջոցով։",
    help: "Պահպանեք այս HTTPS հասցեն, ապա ընտրեք այն ահազանգի կանոնում։ Նոր և վերադասին փոխանցված ահազանգերը պարունակում են հղում և կարևորության աստիճան։ Հաճախորդի տվյալներն ու վերծանումը մնում են SatisfAI-ում։",
    relay: "Teams, Slack կամ Telegram ուղարկելու համար n8n-ում, Make-ում կամ Power Automate-ում ընտրեք webhook-ի text դաշտը։",
    url: "Մուտքագրեք հանրային HTTPS հասցե՝ առանց մուտքային տվյալների։",
    headers: "Օգտագործեք Authorization, Api-Key կամ X-* վերնագրեր։ Պահպանված վերնագրերը չփոխելու համար դաշտերը թողեք դատարկ։",
    remove: "Ջնջե՞լ այս հասցեն և դադարեցնե՞լ ահազանգերի ուղարկումը։",
  },
  ru: {
    intro: "Отправляйте ссылку на анализ по почте или передавайте результаты и оповещения через вебхук, Jira, Bitrix24 или amoCRM.",
    help: "Сохраните этот HTTPS-адрес и выберите его в правиле оповещений. При создании и эскалации оповещения отправляются ссылка и уровень важности. Данные клиента и расшифровка остаются в SatisfAI.",
    relay: "Для Teams, Slack или Telegram передайте поле text вебхука через n8n, Make или Power Automate.",
    url: "Укажите публичный HTTPS-адрес без встроенных учётных данных.",
    headers: "Используйте заголовки Authorization, Api-Key или X-*. Оставьте поля пустыми, чтобы сохранить прежние заголовки.",
    remove: "Удалить этот адрес и прекратить отправку оповещений на него?",
  },
};

// Remove hidden analysis settings, even when the event changed halfway through editing.
const alertRequest = (request: WorkflowDraft): WorkflowDraft => {
  const { jiraIssue, bitrix24Lead, amoCrmLead } = request.payloadOptions;
  const payloadOptions: WorkflowDraft["payloadOptions"] = {
    includeTranscript: false, includeRedactedTranscript: false, includeAnalysisJson: false,
    includeDiarization: false, includeQaEvaluationJson: false, customFields: {},
  };
  if (jiraIssue) payloadOptions.jiraIssue = {
    ...emptyJiraIssue(), projectKey: jiraIssue.projectKey, issueType: jiraIssue.issueType,
    priorityName: jiraIssue.priorityName, assigneeAccountId: jiraIssue.assigneeAccountId,
    includeAnalysisSummaryInDescription: false,
  };
  if (bitrix24Lead) payloadOptions.bitrix24Lead = {
    ...emptyBitrix24Lead(), sourceId: bitrix24Lead.sourceId, statusId: bitrix24Lead.statusId,
    assignedById: bitrix24Lead.assignedById, opened: bitrix24Lead.opened, includeAnalysisSummaryInComments: false,
  };
  if (amoCrmLead) payloadOptions.amoCrmLead = {
    ...emptyAmoCrmLead(), pipelineId: amoCrmLead.pipelineId,
    statusId: amoCrmLead.statusId, responsibleUserId: amoCrmLead.responsibleUserId,
  };
  return { ...request, payloadOptions, filters: emptyDraft().filters, metadata: {} };
};

const platformPresets: { value: WorkflowPlatform; label: string }[] = [
  { value: "email", label: "Email (SMTP)" },
  { value: "Zapier", label: "Zapier" },
  { value: "Make", label: "Make" },
  { value: "n8n", label: "n8n" },
  { value: "Pipedream", label: "Pipedream" },
  { value: "Power Automate", label: "Power Automate" },
  { value: "Custom Webhook", label: "Custom Webhook" },
  { value: "jira", label: "Jira" },
  { value: "bitrix24", label: "Bitrix24" },
  { value: "amocrm", label: "amoCRM" },
];

const platformUrlFields: Partial<Record<WorkflowPlatform, { label: string; placeholder: string }>> = {
  jira: { label: "Jira site URL", placeholder: "https://company.atlassian.net" },
  bitrix24: { label: "Incoming webhook URL", placeholder: "https://company.bitrix24.com/rest/7/secret/" },
  amocrm: { label: "amoCRM account URL", placeholder: "https://company.amocrm.ru" },
};

const amoCrmNumberFields = [
  { key: "pipelineId", label: "Pipeline ID", min: 1 },
  { key: "statusId", label: "Stage ID", min: 1 },
  { key: "responsibleUserId", label: "Responsible user ID", min: 1 },
  { key: "price", label: "Deal value", min: 0 },
  { key: "analysisSummaryFieldId", label: "Analysis summary field ID", min: 1 },
  { key: "transcriptFieldId", label: "Full transcript field ID", min: 1 },
] as const;

const sentimentOptions = ["positive", "neutral", "negative"];
const urgencyOptions = ["low", "medium", "high", "critical"];

const createRowId = () =>
  `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const emptyDraft = (): WorkflowDraft => ({
  name: "",
  platform: "Custom Webhook",
  eventType: "analysis.completed",
  isEnabled: true,
  webhookUrl: "",
  headers: {},
  filters: {
    sentiments: [],
    taskUrgencies: [],
    departments: [],
    minSatisfactionScore: null,
    maxSatisfactionScore: null,
    minFriendlinessScore: null,
    maxFriendlinessScore: null,
    minQaScore: null,
    maxQaScore: null,
    qaApplicable: null,
    isInbound: null,
  },
  payloadOptions: {
    ...emptyWebhookOptions(),
    jiraIssue: emptyJiraIssue(),
    bitrix24Lead: emptyBitrix24Lead(),
    amoCrmLead: emptyAmoCrmLead(),
  },
  metadata: {},
});

const toKeyValueRows = (record: Record<string, string>): KeyValueRow[] => {
  const rows = Object.entries(record).map(([key, value]) => ({
    id: createRowId(),
    key,
    value,
  }));

  return rows.length > 0 ? rows : [{ id: createRowId(), key: "", value: "" }];
};

const fromKeyValueRows = (rows: KeyValueRow[]) =>
  rows.reduce<Record<string, string>>((result, row) => {
    const key = row.key.trim();
    if (key) {
      result[key] = row.value;
    }
    return result;
  }, {});

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getIntlLocale(), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

const truncateUrl = (value: string) => {
  if (!value) return "-";
  return value.length > 52 ? `${value.slice(0, 30)}...${value.slice(-16)}` : value;
};

const isUnauthorizedError = (error: unknown) =>
  Boolean(
    error &&
      typeof error === "object" &&
      "status" in error &&
      (error as { status?: number }).status === 401,
  );

const parseNullableNumber = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

const numberInputValue = (value: number | null) => (value == null ? "" : String(value));

function OptionChips({
  options,
  selected,
  onChange,
}: {
  options: string[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  return (
    <div className="workflow-chip-group">
      {options.map((option) => (
        <label key={option} className="workflow-chip">
          <input
            type="checkbox"
            checked={selected.includes(option)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...selected, option]
                  : selected.filter((item) => item !== option),
              )
            }
          />
          <span>{option}</span>
        </label>
      ))}
    </div>
  );
}

function KeyValueEditor({
  rows,
  keyPlaceholder,
  valuePlaceholder,
  onChange,
}: {
  rows: KeyValueRow[];
  keyPlaceholder: string;
  valuePlaceholder: string;
  onChange: (rows: KeyValueRow[]) => void;
}) {
  return (
    <div className="workflow-kv-list">
      {rows.map((row, index) => (
        <div key={row.id} className="workflow-kv-row">
          <input
            value={row.key}
            onChange={(event) => {
              const nextRows = [...rows];
              nextRows[index] = { ...row, key: event.target.value };
              onChange(nextRows);
            }}
            placeholder={keyPlaceholder}
            aria-label="Field name"
          />
          <input
            value={row.value}
            onChange={(event) => {
              const nextRows = [...rows];
              nextRows[index] = { ...row, value: event.target.value };
              onChange(nextRows);
            }}
            placeholder={valuePlaceholder}
            aria-label="Field value"
          />
          <button
            type="button"
            className="secondary-button small-button"
            onClick={() =>
              onChange(rows.length === 1 ? [{ id: createRowId(), key: "", value: "" }] : rows.filter((item) => item.id !== row.id))
            }
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary-button small-button workflow-add-row"
        onClick={() => onChange([...rows, { id: createRowId(), key: "", value: "" }])}
      >
        Add row
      </button>
    </div>
  );
}

export function WorkflowAutomationsPage({
  settings,
  onUnauthorized,
}: WorkflowAutomationsPageProps) {
  const { t, enumLabel, locale } = useI18n();
  const labels = alertText[locale];
  const mail = mailText[locale];
  const canReadCalls = permits(settings, "calls");
  const canEdit = canReadCalls && permits(settings, "workflows", "write");
  const canUseQa = permits(settings, "qaReviews");
  const canEditAlerts = canEdit && permits(settings, "alerts.notifications", "write");
  const canManage = (destination: WorkflowDestination) =>
    destination.eventType === alertEvent ? canEditAlerts : canEdit;
  const canTest = canReadCalls && permits(settings, "workflows.test", "write");
  const canSeeHistory = canReadCalls && permits(settings, "workflows.history");
  const [destinations, setDestinations] = useState<WorkflowDestination[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [editingDestination, setEditingDestination] = useState<WorkflowDestination | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [draft, setDraft] = useState<WorkflowDraft>(() => emptyDraft());
  const isAlert = draft.eventType === alertEvent;
  const isEmail = draft.platform === "email";
  const [emailOptions, setEmailOptions] = useState<WorkflowEmailOptions | null>(null);
  const [emailError, setEmailError] = useState(false);
  const [emailRetry, setEmailRetry] = useState(0);
  const emailRecipient = draft.payloadOptions.emailRecipientId;
  const hasRecipient = emailOptions?.users.some(user => user.id === emailRecipient);
  const [headersRows, setHeadersRows] = useState<KeyValueRow[]>(() => toKeyValueRows({}));
  const [customFieldRows, setCustomFieldRows] = useState<KeyValueRow[]>(() =>
    toKeyValueRows({ source: "call-analytics" }),
  );
  const [integrationFieldRows, setIntegrationFieldRows] = useState<KeyValueRow[]>(() =>
    toKeyValueRows({}),
  );
  const [jiraEmail, setJiraEmail] = useState("");
  const [jiraApiToken, setJiraApiToken] = useState("");
  const [jiraLabels, setJiraLabels] = useState("");
  const [amoCrmAccessToken, setAmoCrmAccessToken] = useState("");
  const [amoCrmTags, setAmoCrmTags] = useState("");
  const [showBitrixUrl, setShowBitrixUrl] = useState(false);
  const [departmentInput, setDepartmentInput] = useState("");
  const [testingDestination, setTestingDestination] = useState<WorkflowDestination | null>(null);
  const [testConversationId, setTestConversationId] = useState("");
  const [testResult, setTestResult] = useState<WorkflowTestResult | null>(null);
  const [testLoading, setTestLoading] = useState(false);
  const [historyDestination, setHistoryDestination] = useState<WorkflowDestination | null>(null);
  const [deliveries, setDeliveries] = useState<WorkflowDelivery[]>([]);
  const [deliveriesLoading, setDeliveriesLoading] = useState(false);
  const [deliveriesError, setDeliveriesError] = useState("");

  const amoCrmToken = amoCrmAccessToken.trim();
  const amoCrmLead = draft.payloadOptions.amoCrmLead ?? emptyAmoCrmLead();
  const platformUrlField = platformUrlFields[draft.platform] ?? {
    label: "Webhook URL",
    placeholder: "https://example.com/hooks/call-analysis",
  };

  const requestBody = useMemo(() => {
    const jiraIssue = draft.payloadOptions.jiraIssue ?? emptyJiraIssue();
    const bitrix24Lead = draft.payloadOptions.bitrix24Lead ?? emptyBitrix24Lead();
    const payloadOptions = {
      ...draft.payloadOptions,
      customFields: draft.platform === "amocrm"
        ? editingDestination?.payloadOptions.customFields
        : fromKeyValueRows(customFieldRows),
      jiraIssue: {
        ...jiraIssue,
        labels: jiraLabels.split(",").map((item) => item.trim()).filter(Boolean),
        additionalFields:
          draft.platform === "jira"
            ? fromKeyValueRows(integrationFieldRows)
            : jiraIssue.additionalFields,
      },
      bitrix24Lead: {
        ...bitrix24Lead,
        additionalFields:
          draft.platform === "bitrix24"
            ? fromKeyValueRows(integrationFieldRows)
            : bitrix24Lead.additionalFields,
      },
      amoCrmLead: {
        ...(draft.payloadOptions.amoCrmLead ?? emptyAmoCrmLead()),
        tags: amoCrmTags.split(",").map((item) => item.trim()).filter(Boolean),
      },
    };

    const request = buildWorkflowDestinationRequest(
      { ...draft, headers: fromKeyValueRows(headersRows), payloadOptions },
      { email: jiraEmail, apiToken: jiraApiToken },
      amoCrmToken,
    );
    return request.eventType === alertEvent ? alertRequest(request) : request;
  }, [
    amoCrmTags, amoCrmToken, customFieldRows, draft, editingDestination,
    headersRows, integrationFieldRows, jiraApiToken, jiraEmail, jiraLabels,
  ]);

  const configuredHeaders = (editingDestination?.raw as { headerConfiguration?: Record<string, boolean> } | null)
    ?.headerConfiguration;
  const hasConfiguredJiraAuth = editingDestination?.platform === "jira" && (
    Object.keys(editingDestination.headers).some((key) => key.toLowerCase() === "authorization") ||
    Object.entries(configuredHeaders ?? {}).some(([key, enabled]) => key.toLowerCase() === "authorization" && enabled)
  );
  const amoCrmAccountOrigin =
    draft.platform === "amocrm" ? getAmoCrmAccountOrigin(requestBody.webhookUrl) : null;
  const hasSavedAmoCrmToken =
    editingDestination?.platform === "amocrm" && editingDestination.hasAuthorization === true;
  const canReuseAmoCrmToken = Boolean(
    hasSavedAmoCrmToken && amoCrmAccountOrigin &&
      amoCrmAccountOrigin === getAmoCrmAccountOrigin(editingDestination.webhookUrl),
  );

  const validationError = useMemo(() => {
    if (!requestBody.name.trim()) {
      return "Name is required.";
    }

    if (requestBody.platform === "email") {
      if (emailError) return mail.failed;
      if (!emailOptions) return mail.loading;
      if (!emailOptions.configured) return mail.setup;
      if (!emailOptions.users.length) return mail.empty;
      return hasRecipient ? "" : mail.select;
    }

    if (requestBody.eventType === alertEvent) {
      if (!getAmoCrmAccountOrigin(requestBody.webhookUrl) || requestBody.webhookUrl.includes("#")) return labels.url;
      if (Object.keys(requestBody.headers).some((name) =>
        !/^(?:authorization|api-key|x-(?!callanalytics-)[a-z0-9_-]+)$/i.test(name))) return labels.headers;
    }

    if (requestBody.platform === "amocrm") {
      if (!amoCrmAccountOrigin) return "Enter an HTTPS amoCRM account URL without embedded credentials.";
      if (!amoCrmToken && !canReuseAmoCrmToken) {
        return hasSavedAmoCrmToken
          ? "Enter a new access token for the changed amoCRM account."
          : "amoCRM access token is required.";
      }
      if (/\s/.test(amoCrmToken)) return "Enter the amoCRM access token without spaces or a Bearer prefix.";
      return "";
    }

    if (requestBody.platform === "jira") {
      const jira = requestBody.payloadOptions.jiraIssue;
      const isNewAuthorization = !hasConfiguredJiraAuth;
      if (!jiraEmail.trim() && isNewAuthorization) return "Jira account email is required.";
      if (!jiraApiToken && isNewAuthorization) return "Jira API token is required.";
      if ((jiraEmail.trim() && !jiraApiToken) || (!jiraEmail.trim() && jiraApiToken)) {
        return "Enter both Jira email and API token to replace the configured credentials.";
      }
      if (!jira?.projectKey.trim()) return "Jira project key is required.";
      if (!jira?.issueType.trim()) return "Jira issue type is required.";
    }

    try {
      const url = new URL(requestBody.webhookUrl);
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        return "URL must start with http:// or https://.";
      }
    } catch {
      return `Enter a valid ${platformUrlField.label}.`;
    }

    return "";
  }, [
    amoCrmAccountOrigin, amoCrmToken, canReuseAmoCrmToken, hasSavedAmoCrmToken,
    hasConfiguredJiraAuth, jiraApiToken, jiraEmail, platformUrlField.label, requestBody, labels,
    emailOptions, emailError, mail, hasRecipient,
  ]);

  const loadDestinations = async () => {
    setLoading(true);
    setErrorMessage("");

    try {
      setDestinations(await fetchWorkflowDestinations(settings));
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onUnauthorized();
        return;
      }

      setErrorMessage(
        error instanceof Error ? error.message : "Unable to load workflow automations.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDestinations();
  }, [settings]);

  useEffect(() => {
    setEmailOptions(null);
    setEmailError(false);
    if (!isFormOpen || !isEmail || !canEdit) return;
    const controller = new AbortController();
    void fetchWorkflowEmailOptions(settings, controller.signal).then(options => {
      if (!Array.isArray(options.users)) throw new Error("Invalid recipient directory");
      if (!controller.signal.aborted) setEmailOptions(options);
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (isUnauthorizedError(error)) onUnauthorized();
      else setEmailError(true);
    });
    return () => controller.abort();
  }, [isFormOpen, isEmail, canEdit, settings, emailRetry]);

  const openCreateForm = () => {
    const nextDraft = emptyDraft();
    setEditingDestination(null);
    setDraft(nextDraft);
    setHeadersRows(toKeyValueRows(nextDraft.headers));
    setCustomFieldRows(toKeyValueRows(nextDraft.payloadOptions.customFields ?? {}));
    setIntegrationFieldRows(toKeyValueRows({}));
    setJiraEmail("");
    setJiraApiToken("");
    setJiraLabels("");
    setAmoCrmAccessToken("");
    setAmoCrmTags("");
    setShowBitrixUrl(false);
    setDepartmentInput("");
    setIsFormOpen(true);
    setErrorMessage("");
    setSuccessMessage("");
  };

  const openEditForm = (destination: WorkflowDestination) => {
    setEditingDestination(destination);
    setDraft({
      name: destination.name,
      platform: destination.platform,
      eventType: destination.eventType || "analysis.completed",
      isEnabled: destination.isEnabled,
      webhookUrl: destination.webhookUrl,
      headers: destination.headers,
      filters: destination.filters,
      payloadOptions: destination.payloadOptions,
      metadata: destination.metadata,
    });
    setHeadersRows(toKeyValueRows(destination.headers));
    setCustomFieldRows(toKeyValueRows(destination.payloadOptions.customFields ?? {}));
    setIntegrationFieldRows(
      toKeyValueRows(
        destination.platform === "jira"
          ? destination.payloadOptions.jiraIssue?.additionalFields ?? {}
          : destination.platform === "bitrix24"
            ? destination.payloadOptions.bitrix24Lead?.additionalFields ?? {}
            : {},
      ),
    );
    setJiraEmail("");
    setJiraApiToken("");
    setJiraLabels(destination.payloadOptions.jiraIssue?.labels.join(", ") ?? "");
    setAmoCrmAccessToken("");
    setAmoCrmTags(destination.payloadOptions.amoCrmLead?.tags.join(", ") ?? "");
    setShowBitrixUrl(false);
    setDepartmentInput(destination.filters.departments.join(", "));
    setIsFormOpen(true);
    setErrorMessage("");
    setSuccessMessage("");
  };

  const closeForm = () => {
    setAmoCrmAccessToken("");
    setIsFormOpen(false);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || (isAlert && !canEditAlerts) || validationError) {
      return;
    }

    setSaving(true);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const shouldPreserveJiraHeaders =
        editingDestination && requestBody.platform === "jira" && !jiraEmail.trim() && !jiraApiToken;
      const shouldPreserveAmoCrmHeaders =
        requestBody.platform === "amocrm" && canReuseAmoCrmToken && !amoCrmToken;
      const keepAlertHeaders = isAlert && isWebhookPlatform(requestBody.platform) &&
        editingDestination?.platform === requestBody.platform && !Object.keys(requestBody.headers).length &&
        Object.values(configuredHeaders ?? {}).some(Boolean);
      const { headers: _preservedHeaders, ...requestWithoutHeaders } = requestBody;
      const saved = editingDestination
        ? await updateWorkflowDestination(
            settings,
            editingDestination.id,
            shouldPreserveJiraHeaders || shouldPreserveAmoCrmHeaders || keepAlertHeaders ? requestWithoutHeaders : requestBody,
          )
        : await createWorkflowDestination(settings, requestBody);

      setDestinations((current) => {
        if (!editingDestination) {
          return [saved, ...current];
        }

        return current.map((item) => (item.id === saved.id ? saved : item));
      });
      setSuccessMessage(
        editingDestination ? "Workflow automation updated." : "Workflow automation created.",
      );
      closeForm();
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onUnauthorized();
        return;
      }

      const message = error instanceof Error ? error.message : "Unable to save workflow automation.";
      setErrorMessage(requestBody.platform === "amocrm" && amoCrmToken
        ? message.replaceAll(amoCrmToken, "[redacted]")
        : message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (destination: WorkflowDestination, isEnabled: boolean) => {
    if (!canManage(destination)) return;
    setDestinations((current) =>
      current.map((item) => (item.id === destination.id ? { ...item, isEnabled } : item)),
    );
    setErrorMessage("");
    setSuccessMessage("");

    try {
      const saved = await updateWorkflowDestination(settings, destination.id, { isEnabled });
      setDestinations((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    } catch (error) {
      setDestinations((current) =>
        current.map((item) =>
          item.id === destination.id ? { ...item, isEnabled: destination.isEnabled } : item,
        ),
      );

      if (isUnauthorizedError(error)) {
        onUnauthorized();
        return;
      }

      setErrorMessage(error instanceof Error ? error.message : "Unable to update workflow status.");
    }
  };

  const handleDelete = async (destination: WorkflowDestination) => {
    if (!canManage(destination)) return;
    const confirmed = window.confirm(destination.eventType === alertEvent ? labels.remove :
      `Delete "${destination.name}"? This destination will stop receiving analyses.`);
    if (!confirmed) {
      return;
    }

    setErrorMessage("");
    setSuccessMessage("");

    try {
      await deleteWorkflowDestination(settings, destination.id);
      setDestinations((current) => current.filter((item) => item.id !== destination.id));
      setSuccessMessage("Workflow automation deleted.");
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onUnauthorized();
        return;
      }

      setErrorMessage(error instanceof Error ? error.message : "Unable to delete workflow automation.");
    }
  };

  const handleSendTest = async () => {
    if (!canTest || !testingDestination || testingDestination.eventType === alertEvent || testingDestination.platform === "email") {
      return;
    }

    setTestLoading(true);
    setTestResult(null);

    try {
      setTestResult(
        await testWorkflowDestination(
          settings,
          testingDestination.id,
          testConversationId.trim() || null,
        ),
      );
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onUnauthorized();
        return;
      }

      setTestResult({
        ok: false,
        status: 0,
        error: error instanceof Error ? error.message : "Unable to send test workflow.",
      });
    } finally {
      setTestLoading(false);
    }
  };

  const openDeliveries = async (destination: WorkflowDestination) => {
    if (!canSeeHistory) return;
    setHistoryDestination(destination);
    setDeliveries([]);
    setDeliveriesError("");
    setDeliveriesLoading(true);

    try {
      setDeliveries(await fetchWorkflowDeliveries(settings, destination.id));
    } catch (error) {
      if (isUnauthorizedError(error)) {
        onUnauthorized();
        return;
      }

      setDeliveriesError(
        error instanceof Error ? error.message : "Unable to load delivery history.",
      );
    } finally {
      setDeliveriesLoading(false);
    }
  };

  const updateFilter = <Key extends keyof WorkflowDraft["filters"]>(
    key: Key,
    value: WorkflowDraft["filters"][Key],
  ) => {
    setDraft((current) => ({
      ...current,
      filters: {
        ...current.filters,
        [key]: value,
      },
    }));
  };

  const updatePayloadOption = <Key extends keyof WorkflowDraft["payloadOptions"]>(
    key: Key,
    value: WorkflowDraft["payloadOptions"][Key],
  ) => {
    setDraft((current) => ({
      ...current,
      payloadOptions: {
        ...current.payloadOptions,
        [key]: value,
      },
    }));
  };

  const updateJiraIssue = (
    patch: Partial<NonNullable<WorkflowDraft["payloadOptions"]["jiraIssue"]>>,
  ) => {
    setDraft((current) => ({
      ...current,
      payloadOptions: {
        ...current.payloadOptions,
        jiraIssue: { ...(current.payloadOptions.jiraIssue ?? emptyJiraIssue()), ...patch },
      },
    }));
  };

  const updateBitrix24Lead = (
    patch: Partial<NonNullable<WorkflowDraft["payloadOptions"]["bitrix24Lead"]>>,
  ) => {
    setDraft((current) => ({
      ...current,
      payloadOptions: {
        ...current.payloadOptions,
        bitrix24Lead: {
          ...(current.payloadOptions.bitrix24Lead ?? emptyBitrix24Lead()),
          ...patch,
        },
      },
    }));
  };

  const updateAmoCrmLead = (patch: Partial<AmoCrmLeadOptions>) => {
    updatePayloadOption("amoCrmLead", { ...amoCrmLead, ...patch });
  };

  const handlePlatformChange = (platform: WorkflowPlatform) => {
    if (editingDestination && (platform === "email" || editingDestination.platform === "email")) return;
    if (platform === "email" && isAlert) return;
    setDraft((current) => ({ ...current, platform }));
    if (platform !== "amocrm") setAmoCrmAccessToken("");
    setIntegrationFieldRows(
      toKeyValueRows(
        platform === "jira"
          ? draft.payloadOptions.jiraIssue?.additionalFields ?? {}
          : platform === "bitrix24"
            ? draft.payloadOptions.bitrix24Lead?.additionalFields ?? {}
            : {},
      ),
    );
  };

  const updateDepartments = (value: string) => {
    setDepartmentInput(value);
    updateFilter(
      "departments",
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    );
  };

  return (
    <section className="panel workflow-settings-panel">
      <div className="workflow-page-head">
        <div className="section-heading">
          <h2>Workflow Automations</h2>
          <p>{canEditAlerts ? labels.intro : mail.actions}</p>
        </div>
        <button type="button" disabled={!canEdit} onClick={openCreateForm}>
          Create workflow
        </button>
      </div>

      {errorMessage ? <p className="upload-error">{errorMessage}</p> : null}
      {successMessage ? <p className="qa-success-text">{successMessage}</p> : null}

      {loading ? (
        <div className="empty-state compact-empty-state">
          <h3>Loading workflows</h3>
          <p>Fetching configured workflow destinations.</p>
        </div>
      ) : destinations.length === 0 ? (
        <div className="empty-state">
          <h3>No workflow automations</h3>
          {!canEditAlerts && <p>Create a workflow to deliver completed analyses to a connected destination.</p>}
          <button type="button" disabled={!canEdit} onClick={openCreateForm}>
            Create workflow
          </button>
        </div>
      ) : (
        <div className="workflow-table-wrap">
          <div className="workflow-table workflow-table-header">
            <span>Name</span>
            <span>{mail.destination}</span>
            <span>Status</span>
            <span>Updated</span>
            <span>Actions</span>
          </div>
          {destinations.map((destination) => (
            <article key={destination.id} className="workflow-table workflow-row" aria-label={destination.name || "Untitled workflow"}>
              <div className="workflow-identity">
                <strong>{destination.name || "Untitled workflow"}</strong>
                <small>{destination.eventType}</small>
              </div>
              <div className="workflow-target">
                <span>{destination.platform === "email" ? mail.platform : platformLabel(destination.platform)}</span>
                <small>
                  {destination.platform === "email" ? (
                    <span>{destination.payloadOptions.emailRecipientId
                      ? `${mail.user} #${destination.payloadOptions.emailRecipientId}` : mail.unavailable}</span>
                  ) : (
                    <span title={destination.platform === "bitrix24" || destination.eventType === alertEvent ? undefined : destination.webhookUrl}>
                      {destination.platform === "bitrix24" || destination.eventType === alertEvent ? "Configured" : truncateUrl(destination.webhookUrl)}
                    </span>
                  )}
                </small>
              </div>
              <label className="workflow-inline-toggle">
                <input
                  type="checkbox"
                  checked={destination.isEnabled}
                  disabled={!canManage(destination)}
                  onChange={(event) => void handleToggleEnabled(destination, event.target.checked)}
                />
                <span>{destination.isEnabled ? "Enabled" : "Disabled"}</span>
              </label>
              <div className="workflow-updated" title={`${t("Created")} ${formatDate(destination.createdAt)}`}>
                <span>{t("Updated")} </span>
                {formatDate(destination.updatedAt ?? destination.createdAt)}
              </div>
              <div className="workflow-actions">
                {canManage(destination) && <button type="button" className="secondary-button" aria-label="Edit" title="Edit" onClick={() => openEditForm(destination)}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 5l4 4M4 20l4.5-1 12-12a2.83 2.83 0 0 0-4-4l-12 12L4 20Z" /></svg>
                </button>}
                {canTest && destination.eventType !== alertEvent && destination.platform !== "email" && <button type="button" className="secondary-button" aria-label="Test Integration" title="Test Integration"
                  onClick={() => {
                    setTestingDestination(destination);
                    setTestConversationId("");
                    setTestResult(null);
                  }}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 3h6M10 3v6L4 19a1.4 1.4 0 0 0 1.2 2h13.6a1.4 1.4 0 0 0 1.2-2L14 9V3M8 14h8" /></svg>
                </button>}
                {canSeeHistory && destination.eventType !== alertEvent && <button type="button" className="secondary-button" aria-label="History" title="History" onClick={() => void openDeliveries(destination)}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4v5h5M3.5 9A9 9 0 1 1 3 15M12 7v5l3 2" /></svg>
                </button>}
                {canManage(destination) && <button type="button" className="secondary-button workflow-delete" aria-label="Delete" title="Delete" onClick={() => void handleDelete(destination)}>
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7" /></svg>
                </button>}
              </div>
            </article>
          ))}
        </div>
      )}

      {canEdit && (!isAlert || canEditAlerts) && isFormOpen ? (
        <div className="modal-backdrop" onClick={closeForm}>
          <form className="modal-card workflow-modal-card" onSubmit={handleSubmit} onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>{editingDestination ? "Edit workflow" : "Create workflow"}</h2>
              <p>{isEmail ? mail.help : isAlert ? labels.help : "Choose a platform, configure its fields, and control which analyses are delivered."}</p>
              {isAlert && isWebhookPlatform(draft.platform) && <p>{labels.relay}</p>}
            </div>

            <div className="workflow-form-grid">
              <label>
                <span className="qa-field-label">Name</span>
                <input
                  value={draft.name}
                  onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
                  placeholder={isEmail ? mail.name : isAlert ? "SatisfAI → n8n" : "Send unhappy calls to Zapier"}
                />
              </label>
              <label>
                <span className="qa-field-label">Platform</span>
                <select
                  value={draft.platform}
                  disabled={editingDestination?.platform === "email"}
                  onChange={(event) => handlePlatformChange(event.target.value as WorkflowPlatform)}
                >
                  {platformPresets.filter(platform => platform.value !== "email" ||
                    (!isAlert && (!editingDestination || editingDestination.platform === "email"))).map((platform) => (
                    <option key={platform.value} value={platform.value}>
                      {platform.value === "email" ? mail.platform : platform.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="qa-field-label">Event type</span>
                <select
                  value={draft.eventType}
                  disabled={isEmail || !canEditAlerts || !!editingDestination}
                  onChange={(event) => setDraft((current) => ({ ...current, eventType: event.target.value }))}
                >
                  <option value="analysis.completed">analysis.completed</option>
                  {canEditAlerts && !isEmail && <option value={alertEvent}>{alertEvent}</option>}
                </select>
              </label>
              <label className="qa-scoring-toggle workflow-enabled-toggle">
                <span>
                  <span className="qa-field-label">Enabled</span>
                  <small className="qa-field-helper">Disabled destinations are saved but do not deliver events.</small>
                </span>
                <input
                  type="checkbox"
                  checked={draft.isEnabled}
                  onChange={(event) => setDraft((current) => ({ ...current, isEnabled: event.target.checked }))}
                />
              </label>
              {isEmail ? (
                <div className="full-width">
                  <label>
                    <span className="qa-field-label">{mail.recipient}</span>
                    <select disabled={!emailOptions?.configured || !emailOptions.users.length}
                      value={emailRecipient ?? ""}
                      onChange={event => updatePayloadOption("emailRecipientId", Number(event.target.value) || null)}>
                      <option value="">{mail.select}</option>
                      {emailRecipient != null && !hasRecipient && emailOptions &&
                        <option disabled value={emailRecipient}>{mail.unavailable} #{emailRecipient}</option>}
                      {emailOptions?.users.map(user =>
                        <option key={user.id} value={user.id}>{user.name} · #{user.id}</option>)}
                    </select>
                  </label>
                  <small className="qa-field-helper" role="status">
                    {emailError ? mail.failed : !emailOptions ? mail.loading : !emailOptions.configured
                      ? mail.setup : !emailOptions.users.length ? mail.empty : mail.shared}
                  </small>
                  {(emailError || (emailOptions && (!emailOptions.configured || !emailOptions.users.length))) &&
                    <button type="button" className="secondary-button small-button"
                    onClick={() => setEmailRetry(n => n + 1)}>{mail.retry}</button>}
                  {emailOptions && !emailOptions.configured && permits(settings, "smtpSettings") &&
                    <a href="/admin/processing-settings#smtp" target="_blank" rel="noopener noreferrer">{mail.settings}</a>}
                </div>
              ) : <label className="full-width">
                <span className="qa-field-label">
                  {platformUrlField.label}
                </span>
                <input
                  type={draft.platform === "bitrix24" && !showBitrixUrl ? "password" : "url"}
                  value={draft.webhookUrl}
                  onChange={(event) => setDraft((current) => ({ ...current, webhookUrl: event.target.value }))}
                  placeholder={platformUrlField.placeholder}
                />
                {draft.platform === "bitrix24" ? (
                  <button type="button" className="workflow-inline-reveal" onClick={() => setShowBitrixUrl((value) => !value)}>
                    {showBitrixUrl ? "Hide URL" : "Reveal URL"}
                  </button>
                ) : null}
              </label>}
            </div>

            {isWebhookPlatform(draft.platform) ? <div className="editor-group workflow-form-section">
              <div className="editor-group-head">
                <h3>Headers</h3>
              </div>
              {isAlert && <small className="qa-field-helper">{labels.headers}</small>}
              <KeyValueEditor
                rows={headersRows}
                onChange={setHeadersRows}
                keyPlaceholder="X-Source"
                valuePlaceholder="call-analytics"
              />
            </div> : null}

            {draft.platform === "jira" ? (
              <div className="editor-group workflow-form-section" data-testid="jira-fields">
                <div className="editor-group-head"><h3>Jira issue</h3></div>
                <div className="workflow-form-grid">
                  <label>
                    <span className="qa-field-label">Jira account email</span>
                    <input type="email" value={jiraEmail} onChange={(event) => setJiraEmail(event.target.value)} placeholder="agent@company.com" autoComplete="off" />
                    {hasConfiguredJiraAuth ? <small className="qa-field-helper">Configured. Enter email and token only to replace credentials.</small> : null}
                  </label>
                  <label>
                    <span className="qa-field-label">Jira API token</span>
                    <input type="password" value={jiraApiToken} onChange={(event) => setJiraApiToken(event.target.value)} placeholder={hasConfiguredJiraAuth ? "Configured" : "Required"} autoComplete="new-password" />
                  </label>
                  <label>
                    <span className="qa-field-label">Project key</span>
                    <input value={draft.payloadOptions.jiraIssue?.projectKey ?? ""} onChange={(event) => updateJiraIssue({ projectKey: event.target.value })} placeholder="SUP" />
                  </label>
                  <label>
                    <span className="qa-field-label">Issue type</span>
                    <input value={draft.payloadOptions.jiraIssue?.issueType ?? "Task"} onChange={(event) => updateJiraIssue({ issueType: event.target.value })} placeholder="Task" />
                  </label>
                  {!isAlert && <label className="full-width">
                    <span className="qa-field-label">Custom summary</span>
                    <input value={draft.payloadOptions.jiraIssue?.summary ?? ""} onChange={(event) => updateJiraIssue({ summary: event.target.value || null })} placeholder="Optional; generated from the analysis by default" />
                  </label>}
                  <label>
                    <span className="qa-field-label">Priority name</span>
                    <input value={draft.payloadOptions.jiraIssue?.priorityName ?? ""} onChange={(event) => updateJiraIssue({ priorityName: event.target.value || null })} placeholder="High" />
                  </label>
                  <label>
                    <span className="qa-field-label">Assignee account ID</span>
                    <input value={draft.payloadOptions.jiraIssue?.assigneeAccountId ?? ""} onChange={(event) => updateJiraIssue({ assigneeAccountId: event.target.value || null })} placeholder="Optional account ID" />
                  </label>
                  {!isAlert && <label className="full-width">
                    <span className="qa-field-label">Labels</span>
                    <input value={jiraLabels} onChange={(event) => setJiraLabels(event.target.value)} placeholder="call-analytics, support" />
                    <small className="qa-field-helper">Separate labels with commas.</small>
                  </label>}
                </div>
                {!isAlert && <>
                <div className="workflow-checkbox-grid">
                  <label className="selection-toggle"><input type="checkbox" checked={draft.payloadOptions.jiraIssue?.includeAnalysisSummaryInDescription ?? true} onChange={(event) => updateJiraIssue({ includeAnalysisSummaryInDescription: event.target.checked })} /><span>Include analysis summary in description</span></label>
                  <label className="selection-toggle"><input type="checkbox" checked={draft.payloadOptions.jiraIssue?.includeTranscriptInDescription ?? false} onChange={(event) => {
                    if (event.target.checked && !window.confirm("Transcripts may contain sensitive information. Include the transcript in Jira issues?")) return;
                    updateJiraIssue({ includeTranscriptInDescription: event.target.checked });
                  }} /><span>Include transcript in description</span></label>
                </div>
                <div className="editor-group-head"><h3>Advanced additional fields</h3></div>
                <KeyValueEditor rows={integrationFieldRows} onChange={setIntegrationFieldRows} keyPlaceholder="customfield_10001" valuePlaceholder="Value" />
                </>}
              </div>
            ) : null}

            {draft.platform === "bitrix24" ? (
              <div className="editor-group workflow-form-section" data-testid="bitrix24-fields">
                <div className="editor-group-head"><h3>Bitrix24 lead</h3></div>
                <div className="workflow-form-grid">
                  {!isAlert && <label className="full-width"><span className="qa-field-label">Lead title</span><input value={draft.payloadOptions.bitrix24Lead?.title ?? ""} onChange={(event) => updateBitrix24Lead({ title: event.target.value || null })} placeholder="Optional; generated from the analysis by default" /></label>}
                  <label><span className="qa-field-label">Source ID</span><input value={draft.payloadOptions.bitrix24Lead?.sourceId ?? ""} onChange={(event) => updateBitrix24Lead({ sourceId: event.target.value || null })} placeholder="CALL" /></label>
                  <label><span className="qa-field-label">Status ID</span><input value={draft.payloadOptions.bitrix24Lead?.statusId ?? ""} onChange={(event) => updateBitrix24Lead({ statusId: event.target.value || null })} placeholder="Optional" /></label>
                  <label><span className="qa-field-label">Assigned user ID</span><input type="number" min="1" step="1" value={numberInputValue(draft.payloadOptions.bitrix24Lead?.assignedById ?? null)} onChange={(event) => updateBitrix24Lead({ assignedById: parseNullableNumber(event.target.value) })} /></label>
                  <label><span className="qa-field-label">Opened</span><select value={draft.payloadOptions.bitrix24Lead?.opened == null ? "default" : draft.payloadOptions.bitrix24Lead.opened ? "yes" : "no"} onChange={(event) => updateBitrix24Lead({ opened: event.target.value === "default" ? null : event.target.value === "yes" })}><option value="default">Default</option><option value="yes">Yes</option><option value="no">No</option></select></label>
                </div>
                {!isAlert && <>
                <div className="workflow-checkbox-grid"><label className="selection-toggle"><input type="checkbox" checked={draft.payloadOptions.bitrix24Lead?.includeAnalysisSummaryInComments ?? true} onChange={(event) => updateBitrix24Lead({ includeAnalysisSummaryInComments: event.target.checked })} /><span>Include analysis summary in comments</span></label></div>
                <div className="editor-group-head"><h3>Additional lead fields</h3></div>
                <KeyValueEditor rows={integrationFieldRows} onChange={setIntegrationFieldRows} keyPlaceholder="UF_CRM_CALL_ID" valuePlaceholder="external-value" />
                </>}
              </div>
            ) : null}

            {draft.platform === "amocrm" ? (
              <div className="editor-group workflow-form-section" data-testid="amocrm-fields">
                <div className="editor-group-head"><h3>amoCRM deal</h3></div>
                <div className="workflow-form-grid">
                  <label className="full-width">
                    <span className="qa-field-label">amoCRM access token</span>
                    <input
                      type="password"
                      value={amoCrmAccessToken}
                      onChange={(event) => setAmoCrmAccessToken(event.target.value)}
                      placeholder={canReuseAmoCrmToken ? "Saved token" : "Long-lived access token"}
                      autoComplete="new-password"
                      aria-describedby={canReuseAmoCrmToken ? "amocrm-token-help" : undefined}
                    />
                  </label>
                  {canReuseAmoCrmToken ? (
                    <small id="amocrm-token-help" className="qa-field-helper full-width">
                      Leave blank to keep the saved token.
                    </small>
                  ) : null}
                  {!isAlert && <label className="full-width">
                    <span className="qa-field-label">Deal title</span>
                    <input
                      value={amoCrmLead.name ?? ""}
                      onChange={(event) => updateAmoCrmLead({ name: event.target.value || null })}
                      placeholder="Optional"
                    />
                  </label>}
                  {amoCrmNumberFields.filter(({ key }) => !isAlert || ["pipelineId", "statusId", "responsibleUserId"].includes(key)).map(({ key, label, min }) => (
                    <label key={key}>
                      <span className="qa-field-label">{label}</span>
                      <input
                        type="number"
                        min={min}
                        max={Number.MAX_SAFE_INTEGER}
                        step="1"
                        value={numberInputValue(amoCrmLead[key])}
                        onChange={(event) => updateAmoCrmLead({ [key]: parseNullableNumber(event.target.value) })}
                        placeholder="Optional"
                      />
                    </label>
                  ))}
                  {!isAlert && <label className="full-width">
                    <span className="qa-field-label">Tags</span>
                    <input
                      value={amoCrmTags}
                      onChange={(event) => setAmoCrmTags(event.target.value)}
                      placeholder="call-analytics, support"
                    />
                    <small className="qa-field-helper">Separate tags with commas.</small>
                  </label>}
                </div>
                {!isAlert && <div className="workflow-checkbox-grid">
                  <label className="selection-toggle">
                    <input
                      type="checkbox"
                      checked={amoCrmLead.createCustomerContact}
                      onChange={(event) => updateAmoCrmLead({ createCustomerContact: event.target.checked })}
                    />
                    <span>Create a contact from the customer's name and phone</span>
                  </label>
                </div>}
              </div>
            ) : null}

            {!isAlert && <div className="editor-group workflow-form-section">
              <div className="editor-group-head">
                <h3>Filters</h3>
              </div>
              <div className="workflow-form-grid">
                <label>
                  <span className="qa-field-label">Sentiments</span>
                  <OptionChips
                    options={sentimentOptions}
                    selected={draft.filters.sentiments}
                    onChange={(values) => updateFilter("sentiments", values)}
                  />
                </label>
                <label>
                  <span className="qa-field-label">Task urgencies</span>
                  <OptionChips
                    options={urgencyOptions}
                    selected={draft.filters.taskUrgencies}
                    onChange={(values) => updateFilter("taskUrgencies", values)}
                  />
                </label>
                <label className="full-width">
                  <span className="qa-field-label">Departments</span>
                  <input
                    value={departmentInput}
                    onChange={(event) => updateDepartments(event.target.value)}
                    placeholder="Support, Billing, Sales"
                  />
                  <small className="qa-field-helper">Separate department tags with commas.</small>
                </label>
                {[
                  ["minSatisfactionScore", "Min satisfaction score"],
                  ["maxSatisfactionScore", "Max satisfaction score"],
                  ["minFriendlinessScore", "Min friendliness score"],
                  ["maxFriendlinessScore", "Max friendliness score"],
                  ...(canUseQa ? [["minQaScore", "Min QA score"], ["maxQaScore", "Max QA score"]] : []),
                ].map(([key, label]) => (
                  <label key={key}>
                    <span className="qa-field-label">{label}</span>
                    <input
                      type="number"
                      step="0.1"
                      value={numberInputValue(draft.filters[key as keyof WorkflowDraft["filters"]] as number | null)}
                      onChange={(event) =>
                        updateFilter(
                          key as keyof WorkflowDraft["filters"],
                          parseNullableNumber(event.target.value) as never,
                        )
                      }
                    />
                  </label>
                ))}
                {canUseQa && <label>
                  <span className="qa-field-label">QA applicable</span>
                  <select
                    value={draft.filters.qaApplicable == null ? "any" : draft.filters.qaApplicable ? "yes" : "no"}
                    onChange={(event) =>
                      updateFilter(
                        "qaApplicable",
                        event.target.value === "any" ? null : event.target.value === "yes",
                      )
                    }
                  >
                    <option value="any">Any</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>}
                <label>
                  <span className="qa-field-label">Call direction</span>
                  <select
                    value={draft.filters.isInbound == null ? "any" : draft.filters.isInbound ? "inbound" : "outbound"}
                    onChange={(event) =>
                      updateFilter(
                        "isInbound",
                        event.target.value === "any" ? null : event.target.value === "inbound",
                      )
                    }
                  >
                    <option value="any">Any</option>
                    <option value="inbound">Inbound</option>
                    <option value="outbound">Outbound</option>
                  </select>
                </label>
              </div>
            </div>}

            {!isAlert && isWebhookPlatform(draft.platform) ? <div className="editor-group workflow-form-section">
              <div className="editor-group-head">
                <h3>Payload options</h3>
              </div>
              <div className="workflow-checkbox-grid">
                {[
                  ["includeTranscript", "Include full transcript"],
                  ["includeRedactedTranscript", "Include redacted transcript"],
                  ["includeAnalysisJson", "Include analysis fields"],
                  ["includeDiarization", "Include speaker diarization"],
                  ...(canUseQa ? [["includeQaEvaluationJson", "Include QA evaluation"]] : []),
                ].map(([key, label]) => (
                  <label key={key} className="selection-toggle">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.payloadOptions[key as keyof WorkflowDraft["payloadOptions"]])}
                      onChange={(event) =>
                        updatePayloadOption(
                          key as keyof WorkflowDraft["payloadOptions"],
                          event.target.checked as never,
                        )
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <KeyValueEditor
                rows={customFieldRows}
                onChange={setCustomFieldRows}
                keyPlaceholder="source"
                valuePlaceholder="call-analytics"
              />
            </div> : null}

            {validationError && (!isEmail || !requestBody.name || (emailOptions?.configured && emailOptions.users.length > 0))
              ? <p className="field-error">{validationError}</p> : null}
            {isEmail && errorMessage ? <p className="field-error" role="alert">{errorMessage}</p> : null}

            <div className="modal-actions full-width">
              <button type="button" className="secondary-button" onClick={closeForm}>
                Cancel
              </button>
              <button type="submit" disabled={saving || Boolean(validationError)}>
                {saving ? "Saving..." : editingDestination ? "Save workflow" : "Create workflow"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {canTest && testingDestination && testingDestination.eventType !== alertEvent && testingDestination.platform !== "email" ? (
        <div className="modal-backdrop" onClick={() => setTestingDestination(null)}>
          <section className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>Send test</h2>
              <p>Leave conversation ID empty to use the latest completed call.</p>
              {testingDestination.platform === "amocrm" ? (
                <p>Sending a test can create or update a real amoCRM deal.</p>
              ) : null}
            </div>
            <div className="grid-form">
              <label className="full-width">
                Conversation ID
                <input
                  value={testConversationId}
                  onChange={(event) => setTestConversationId(event.target.value)}
                  placeholder="Optional"
                />
              </label>
            </div>
            {testResult ? (
              <div className="workflow-test-result">
                <span className={`tag ${testResult.ok ? "status-completed" : "tag-warning"}`}>
                  {testResult.ok && (!testResult.deliveryStatus || testResult.deliveryStatus === "delivered") ? "Success" : "Failed"}
                </span>
                <strong>API HTTP {testResult.status || "-"}</strong>
                <strong>Integration HTTP {testResult.responseStatusCode ?? "-"}</strong>
                {testResult.error ? <p className="upload-error">{testResult.error}</p> : null}
                {testResult.responseBody ? <pre>{testResult.responseBody}</pre> : <p>No response body returned.</p>}
              </div>
            ) : null}
            <div className="modal-actions full-width">
              <button type="button" className="secondary-button" onClick={() => setTestingDestination(null)}>
                Close
              </button>
              <button type="button" onClick={() => void handleSendTest()} disabled={testLoading}>
                {testLoading ? "Sending..." : "Send test"}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {canSeeHistory && historyDestination ? (
        <div className="modal-backdrop" onClick={() => setHistoryDestination(null)}>
          <section className="modal-card workflow-history-modal" onClick={(event) => event.stopPropagation()}>
            <div className="section-heading">
              <h2>Delivery history</h2>
              <p>{historyDestination.name}</p>
            </div>
            {deliveriesLoading ? (
              <div className="empty-state compact-empty-state">
                <h3>Loading deliveries</h3>
                <p>Fetching recent delivery attempts.</p>
              </div>
            ) : deliveriesError ? (
              <p className="upload-error">{deliveriesError}</p>
            ) : deliveries.length === 0 ? (
              <div className="empty-state compact-empty-state">
                <h3>No deliveries yet</h3>
                <p>This workflow has not recorded delivery attempts.</p>
              </div>
            ) : (
              <div className="workflow-delivery-list">
                <div className="workflow-delivery-grid workflow-delivery-header">
                  <span>Created</span>
                  <span>Delivered</span>
                  <span>Status</span>
                  <span>Attempts</span>
                  <span>HTTP</span>
                  <span>Error</span>
                  <span>Response</span>
                </div>
                {deliveries.map((delivery, index) => (
                  <article key={delivery.id || index} className="workflow-delivery-grid">
                    <span>{formatDate(delivery.createdAt)}</span>
                    <span>{formatDate(delivery.deliveredAt)}</span>
                    <span>{enumLabel("status", delivery.status)}</span>
                    <span>{delivery.attemptCount ?? "-"}</span>
                    <span>{delivery.responseStatusCode ?? "-"}</span>
                    <span>{delivery.error || "-"}</span>
                    <span title={delivery.responseBody ?? ""}>
                      {delivery.responseBody ? truncateUrl(delivery.responseBody) : "-"}
                    </span>
                  </article>
                ))}
              </div>
            )}
            <div className="modal-actions full-width">
              <button type="button" onClick={() => setHistoryDestination(null)}>
                Close
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}
