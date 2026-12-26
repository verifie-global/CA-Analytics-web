import { request } from "./api";
import type { AppSettings, LocaleCode } from "./types";

export const statuses = ["new", "inProgress", "resolved"] as const;
export const causes = ["service", "process", "product", "technical", "communication", "pricing", "other"] as const;
export type FeedbackStatus = typeof statuses[number];
export type RootCause = typeof causes[number];
export type FeedbackFilter = {
  status?: FeedbackStatus; rootCause?: RootCause; mine?: boolean; overdue?: boolean;
};
export type FeedbackRow = {
  id: string; surveyVersion: number; language: LocaleCode; submittedAt: string; version: number;
  status: FeedbackStatus; rootCause: RootCause | null; openTasks: number; completedTasks: number;
  overdue: boolean; preview: string;
};
export type FeedbackPage = {
  items: FeedbackRow[]; total: number; counts: Record<FeedbackStatus | "overdue", number>;
};
export type FeedbackTask = {
  id: string | null; title: string; ownerId: number; dueDate: string; completed: boolean;
};
export type FeedbackInput = {
  version: number; status: Exclude<FeedbackStatus, "new">; rootCause: RootCause | null;
  notes: string; resolution: string; tasks: FeedbackTask[];
};
export type FeedbackOwner = { id: number; name: string };
export type FeedbackDetail = FeedbackRow & {
  notes: string; resolution: string; answers: { prompt: string; value: string }[];
  tasks: (FeedbackTask & { ownerName: string })[];
  history: {
    version: number; actorName: string; createdAt: string; status: FeedbackStatus;
    rootCause: RootCause | null; resolution: string; openTasks: number; completedTasks: number;
  }[];
};

export function feedbackApi(settings: AppSettings, id: string) {
  const root = "/api/companies/" + encodeURIComponent(settings.companyId) + "/surveys/" +
    encodeURIComponent(id) + "/feedback";
  const detailPath = (responseId: string) => root + "/" + encodeURIComponent(responseId);
  const get = <T>(path: string, signal: AbortSignal, query?: URLSearchParams) =>
    request<T>(settings, path, { cache: "no-store", signal }, query);
  return {
    list(page: number, filter: FeedbackFilter, signal: AbortSignal) {
      const query = new URLSearchParams({ page: String(page) });
      if (filter.status) query.set("status", filter.status);
      if (filter.rootCause) query.set("rootCause", filter.rootCause);
      if (filter.mine) query.set("mine", "true");
      if (filter.overdue) query.set("overdue", "true");
      return get<FeedbackPage>(root, signal, query);
    },
    detail: (responseId: string, signal: AbortSignal) => get<FeedbackDetail>(detailPath(responseId), signal),
    owners: (signal: AbortSignal) => get<FeedbackOwner[]>(root + "/owners", signal),
    save(responseId: string, input: FeedbackInput) {
      const { version, status, rootCause, notes, resolution } = input;
      const tasks = input.tasks.map(({ id, title, ownerId, dueDate, completed }) =>
        ({ id, title, ownerId, dueDate, completed }));
      return request<FeedbackDetail>(settings, detailPath(responseId), {
        method: "PUT", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, status, rootCause, notes, resolution, tasks }),
      });
    },
  };
}
