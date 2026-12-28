import type { Answer, Question } from "./surveyDesign";
import type { SurveyAppearance, SurveyImages } from "./surveyAppearance";
import type { LocaleCode } from "./types";

type Form = { name: string; questions: Question[]; blocks?: Record<string, string> };
export type SurveySnapshot = {
  defaultLanguage: LocaleCode;
  versions: Partial<Record<LocaleCode, Form>>;
  appearance?: SurveyAppearance;
  images?: SurveyImages;
};
export type SurveyAnswer = { questionId: string; value: Answer };

// Respondents have no signed-in session. A link can only target the API selected at build time.
function apiOrigin() {
  const value = import.meta.env.VITE_PUBLIC_SURVEY_API_ORIGIN?.trim().replace(/\/+$/, "") || "https://ca.satisfai.cx";
  try {
    const url = new URL(value);
    if (url.origin === value && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) return value;
  } catch { /* Invalid configuration must never send a token to another host. */ }
  return "";
}

export const publicSurveyApiOrigin = apiOrigin();

// Keep the previous compact format for links that were already distributed.
export const compactSurveyToken = (token: string) =>
  (token.length === 13 || token.length === 22) && /^[A-Za-z0-9]+$/.test(token);
export const validSurveyToken = (token: string) =>
  compactSurveyToken(token) || /^[A-Za-z0-9_-]{43}$/.test(token);

async function request(action: "open" | "start" | "opened" | "submit", body: object | string, signal?: AbortSignal) {
  if (!publicSurveyApiOrigin) throw new Error("Invalid survey API origin");
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 30000);
  try {
    const response = await fetch(publicSurveyApiOrigin + "/api/public/surveys/" + action, {
      method: "POST",
      headers: { "Content-Type": typeof body === "string" ? "text/plain" : "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
      keepalive: action === "opened",
      credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) throw response.status;
    if (action === "start" || action === "open") return await response.json() as SurveySnapshot;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export async function recordSurveyOpen(token: string) {
  // Reporting must never delay or interrupt a response.
  try { await request("opened", token); } catch { /* Best effort on unreliable connections. */ }
}

export async function openSurvey(token: string, signal?: AbortSignal) {
  // The simple text request needs no cross-origin preflight. Older installations
  // may still only support the original JSON endpoint.
  const snapshot = await request("start", token, signal).catch(error => {
    if (!signal?.aborted && [404, 405, 415].includes(error)) return request("open", { token }, signal);
    throw error;
  });
  if (!snapshot?.versions?.[snapshot.defaultLanguage]?.questions?.length) throw new Error("Unavailable form");
  // Older publications return an empty design. Preserve their original layout.
  if (snapshot.appearance && !Object.keys(snapshot.appearance).length) delete snapshot.appearance;
  return snapshot;
}

export async function submitSurvey(token: string, language: LocaleCode, answers: SurveyAnswer[]) {
  await request("submit", { token, language, answers });
}
