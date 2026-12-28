// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ReactDOM from "react-dom/client";
import PublicSurvey from "./PublicSurvey";
import { publicSurveyApiOrigin, recordSurveyOpen, validSurveyToken } from "./publicSurveyApi";
import type { Question } from "./surveyDesign";

const token = "a".repeat(43);
const question = (id: string, type: Question["type"], extra: Partial<Question> = {}): Question => ({
  id, prompt: id, type, required: true, rules: [], next: "next", options: [], ...extra,
});
const opened = (...questions: Question[]) => Response.json({
  defaultLanguage: "en", versions: { en: { name: "Service survey", questions } },
});
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it("shows no loading card, placeholder brand or language selector until the survey is ready", async () => {
  let release!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => { release = resolve; })));
  const { container } = render(<PublicSurvey token={token} />);
  expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
  expect(container.textContent).toBe("");
  expect(container.querySelector("header, .ps-card, img, select, [role=status]")).toBeNull();
  release(opened(question("How was your visit?", "csat")));
  await screen.findByText("How was your visit?");
  expect(screen.getByRole("main").hasAttribute("aria-busy")).toBe(false);
  expect(screen.getAllByRole("radio")).toHaveLength(5);
});

it("keeps a silent retry while waiting and brings back the error when the link is unavailable", async () => {
  let release!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error("Offline"))
    .mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; })));
  const { container } = render(<PublicSurvey token={token} />);
  fireEvent.click(await screen.findByText("Try again"));
  expect(container.textContent).toBe("");
  release(new Response(null, { status: 410 }));
  await screen.findByText("This link is unavailable.");
});

it("uses anonymous POSTs, submits the reviewed path only, and clears the answers after success", async () => {
  const request = vi.fn().mockResolvedValueOnce(opened(
    question("Recommend?", "nps", { rules: [{ op: "gte", value: "9", target: "Comment" }] }),
    question("Resolved?", "yesNo"), question("Comment", "text"),
  )).mockResolvedValueOnce(new Response(null, { status: 200 }));
  localStorage.setItem("staff", JSON.stringify({ baseUrl: "https://example.invalid", apiToken: "unused" }));
  vi.stubGlobal("fetch", request);
  render(<PublicSurvey token={token} />);
  await screen.findByText("Recommend?");
  const options = { credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    method: "POST", headers: { "Content-Type": "application/json" } };
  expect(request).toHaveBeenCalledWith(publicSurveyApiOrigin + "/api/public/surveys/start",
    expect.objectContaining({ ...options, headers: { "Content-Type": "text/plain" }, body: token }));
  click("Next");
  expect(screen.getByRole("alert")).toBeTruthy();
  choose("0");
  click("Next");
  choose("Yes");
  click("Next");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Old answer" } });
  click("Review answers");
  expect(screen.getByText("Old answer")).toBeTruthy();
  click("Edit 1");
  choose("10");
  click("Next");
  expect(screen.queryByText("Resolved?")).toBeNull();
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  click("Back");
  expect(screen.getByText("Recommend?")).toBeTruthy();
  click("Next");
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).maxLength).toBe(2000);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: " Great " } });
  click("Review answers");
  expect(request).toHaveBeenCalledTimes(1);
  click("Submit answers");
  await screen.findByText("Thank you for your feedback!");
  expect(request).toHaveBeenLastCalledWith(publicSurveyApiOrigin + "/api/public/surveys/submit",
    expect.objectContaining({ ...options, body: JSON.stringify({ token, language: "en",
      answers: [{ questionId: "Recommend?", value: "10" }, { questionId: "Comment", value: "Great" }] }) }));
  expect(screen.queryByText("Great")).toBeNull();
  expect(localStorage.length).toBe(1);
  expect(sessionStorage.length).toBe(0);
});

it("preserves selection IDs when switching languages and omits skipped answers", async () => {
  const form = (label: string) => ({ name: "Service", questions: [
    question("choices", "multiple", { options: [{ id: "a", label }, { id: "b", label: "B" }] }),
    question("comment", "text", { required: false }),
  ] });
  const request = vi.fn().mockResolvedValueOnce(Response.json({ defaultLanguage: "hy",
    versions: { hy: form("Մասնաճյուղ"), ru: form("Отделение") } })).mockResolvedValueOnce(new Response());
  vi.stubGlobal("fetch", request);
  render(<PublicSurvey token={token} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Մասնաճյուղ" }));
  expect(screen.getAllByRole("option")).toHaveLength(2);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "ru" } });
  expect(screen.getByRole("checkbox", { name: "Отделение", checked: true })).toBeTruthy();
  click("Далее");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Discard" } });
  click("Пропустить");
  expect(screen.getByText("Пропущено")).toBeTruthy();
  expect(screen.getByText("Отделение")).toBeTruthy();
  click("Отправить ответы");
  await screen.findByText("Спасибо за ваш отзыв!");
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
    token, language: "ru", answers: [{ questionId: "choices", value: ["a"] }],
  });
});

it("supports retry after temporary failures and discards the form if the link is no longer usable", async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(opened(question("Solved?", "yesNo")))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 410 }));
  vi.stubGlobal("fetch", request);
  render(<PublicSurvey token={token} />);
  fireEvent.click(await screen.findByText("Try again"));
  await screen.findByText("Solved?");
  choose("No");
  click("Review answers");
  click("Submit answers");
  expect((screen.getByRole("button", { name: "Submitting…" }) as HTMLButtonElement).disabled).toBe(true);
  await screen.findByRole("alert");
  expect(screen.getByText("No")).toBeTruthy();
  click("Submit answers");
  await screen.findByText("This link is unavailable.");
  expect(screen.queryByText("No")).toBeNull();
  expect(request).toHaveBeenCalledTimes(4);
});

it("keeps the original public layout for publications with an empty design", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({
    defaultLanguage: "en", versions: { en: { name: "Service", questions: [question("Original", "text")] } },
    appearance: {}, images: {},
  })));
  const { container } = render(<PublicSurvey token={token} />);
  await screen.findByText("Original");
  expect(container.querySelector(".public-survey.sp-themed")).toBeNull();
});

it("rejects a malformed link without sending it or opening a login page", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  render(<PublicSurvey token="broken" />);
  await screen.findByText("This link is unavailable.");
  expect(request).not.toHaveBeenCalled();
  expect(screen.queryByText("Sign in")).toBeNull();
});

it("keeps IDs with frozen image choices and waits for confirmed submission to show completion", async () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const form = (label: string) => ({ name: "Survey", questions: [
    question("channels", "single", { options: [{ id: "office", label }, { id: "phone", label: "Mobile" }] }),
  ] });
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    defaultLanguage: "en", versions: { en: form("Branch"), ru: { ...form("Отделение"),
      blocks: { welcome: "Приветствуем", thanks: "Спасибо за отзыв" } } }, images: { png },
    appearance: {
      logo: { id: "png", alt: "Bank" }, questions: {
        channels: { layout: "cards", choices: { office: { id: "png", alt: "Shopfront", fit: "cover" } } },
      },
      blocks: [
        { id: "welcome", anchor: "welcome", kind: "paragraph", text: "Welcome\n- First\n- Second" },
        { id: "divider", anchor: "channels", kind: "divider" },
        { id: "thanks", anchor: "done", kind: "paragraph", text: "Thank you for the feedback" },
        { id: "receipt", anchor: "done", kind: "image", image: { id: "png", alt: "Receipt" } },
      ],
    },
  })).mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(new Response());
  vi.stubGlobal("fetch", request);
  render(<PublicSurvey token={token} />);
  await screen.findByText("Welcome");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("separator")).toBeTruthy();
  expect(screen.getByAltText("Bank").getAttribute("src")).toBe(png);
  expect(screen.getByAltText("Shopfront").getAttribute("data-fit")).toBe("cover");
  expect(screen.getByAltText("Shopfront").closest('[data-layout="cards"]')).toBeTruthy();
  choose("Branch");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "ru" } });
  expect(screen.getByRole("radio", { name: "Отделение", checked: true })).toBeTruthy();
  expect(screen.getByAltText("Shopfront")).toBeTruthy();
  expect(screen.getByText("Приветствуем")).toBeTruthy();
  expect(screen.queryByText("Welcome")).toBeNull();
  click("Проверить ответы");
  expect(screen.queryByAltText("Receipt")).toBeNull();
  click("Отправить ответы");
  await screen.findByRole("alert");
  expect(screen.queryByAltText("Receipt")).toBeNull();
  click("Отправить ответы");
  await screen.findByAltText("Receipt");
  expect(screen.getByText("Спасибо за отзыв")).toBeTruthy();
  expect(screen.queryByText("Thank you for the feedback")).toBeNull();
  expect(screen.queryByText("Отделение")).toBeNull();
  expect(request).toHaveBeenCalledTimes(3);
  expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({
    token, language: "ru", answers: [{ questionId: "channels", value: "office" }],
  });
});

it("keeps HTML literal and ignores remote, SVG, missing and invalid snapshot artwork", async () => {
  const literal = '<img src=x onerror="alert(1)"><script>bad()</script>';
  const remote = "https://outside.invalid/track";
  const request = vi.fn().mockResolvedValueOnce(Response.json({
    defaultLanguage: "en", versions: { en: { name: "Help", questions: [question("q", "text")] } },
    images: { external: remote, vector: "data:image/svg+xml;base64,PHN2Zz4=", bad: "data:image/png;base64,bad" },
    appearance: {
      accent: "url(" + remote + ")", background: "red", logo: { id: "external", alt: "Bad" },
      questions: { q: { image: { id: "vector", alt: "Unsafe" } } },
      blocks: [
        { id: "literal", anchor: "welcome", kind: "paragraph", text: literal },
        { id: "malformed", anchor: "welcome", kind: "image", image: { id: "bad", alt: "Invalid" } },
        { id: "missing", anchor: "q", kind: "image", image: { id: "absent", alt: "Lost" } },
      ],
    },
  }));
  vi.stubGlobal("fetch", request);
  const { container } = render(<PublicSurvey token={token} />);
  await screen.findByText(literal);
  expect(container.querySelector("img, script, iframe, object, [onerror]")).toBeNull();
  expect(container.innerHTML).not.toContain(remote);
  expect(screen.getByRole("main").style.getPropertyValue("--sp-background")).toBe("");
  expect(screen.getByRole("textbox")).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

it("waits for a visible questionnaire, records once and tolerates a failed receipt", async () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const request = vi.fn().mockResolvedValueOnce(opened(question("Satisfied?", "yesNo")))
    .mockRejectedValueOnce(new Error("Receipt unavailable"));
  vi.stubGlobal("fetch", request);
  try {
    render(<PublicSurvey token={token} onOpened={recordSurveyOpen} />);
    await screen.findByText("Satisfied?");
    expect(request).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(request).toHaveBeenLastCalledWith(publicSurveyApiOrigin + "/api/public/surveys/opened",
      expect.objectContaining({ method: "POST", body: token, credentials: "omit", cache: "no-store",
        headers: { "Content-Type": "text/plain" }, redirect: "error", referrerPolicy: "no-referrer", keepalive: true }));
    fireEvent(document, new Event("visibilitychange"));
    choose("Yes");
    click("Review answers");
    expect(screen.getByText("Submit answers")).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    visibility.mockRestore();
  }
});

it("doesn't count an unavailable survey as opened", async () => {
  const confirm = vi.fn();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { status: 410 })));
  render(<PublicSurvey token={token} onOpened={confirm} />);
  await screen.findByText("This link is unavailable.");
  expect(confirm).not.toHaveBeenCalled();
});

it("handles a legacy API and only accepts WebP images with a matching container header", async () => {
  const webp = "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const request = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({
      defaultLanguage: "en", versions: { en: { name: "Feedback", questions: [question("q", "yesNo")] } },
      images: { art: webp, bad: "data:image/webp;base64," + btoa("RIFF1234WAVEdata") },
      appearance: { logo: { id: "art", alt: "Company" }, blocks: [
        { id: "b", anchor: "welcome", kind: "image", image: { id: "bad", alt: "Bad" } },
      ] },
    }));
  vi.stubGlobal("fetch", request);
  render(<PublicSurvey token={token} />);
  expect((await screen.findByAltText("Company")).getAttribute("src")).toBe(webp);
  expect(screen.queryByAltText("Bad")).toBeNull();
  expect(request).toHaveBeenLastCalledWith(publicSurveyApiOrigin + "/api/public/surveys/open",
    expect.objectContaining({ body: JSON.stringify({ token }) }));
});

it("consumes a fragment without mounting the staff console or leaving the token in the address bar", async () => {
  history.replaceState(null, "", "/#survey=" + token);
  const container = document.createElement("div");
  container.id = "root";
  document.body.appendChild(container);
  const create = vi.spyOn(ReactDOM, "createRoot");
  const loaders: Node[] = [];
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof Element && (node.matches(".satisfai-loader") ||
          node.querySelector(".satisfai-loader"))) loaders.push(node);
    }
  });
  observer.observe(container, { childList: true, subtree: true });
  const request = vi.fn((url: string) => Promise.resolve(url.endsWith("/opened")
    ? new Response(null, { status: 204 }) : opened(question("Resolved?", "yesNo"))));
  vi.stubGlobal("fetch", request);
  try {
    await act(async () => { await import("./main"); });
    await screen.findByText("Resolved?", undefined, { timeout: 5000 });
    expect(location.hash).toBe("");
    expect(loaders).toHaveLength(0);
    expect(request.mock.calls.filter(([url]) => url.endsWith("/start"))).toHaveLength(1);
    expect(localStorage.length).toBe(0);
    expect(screen.queryByText("Sign in")).toBeNull();
  } finally {
    observer.disconnect();
    const root = create.mock.results[0]?.value;
    act(() => root?.unmount());
    create.mockRestore();
    container.remove();
  }
});

it("accepts only the full legacy token or an alphanumeric compact code", () => {
  expect(validSurveyToken("Z8".repeat(6) + "a")).toBe(true);
  expect(validSurveyToken("Z8".repeat(11))).toBe(true);
  expect(validSurveyToken("X".repeat(41) + "-_")).toBe(true);
  for (const bad of ["", "x".repeat(12), "x".repeat(14), "x".repeat(12) + "-", "x".repeat(21), "x".repeat(23), "x".repeat(21) + "_", "x".repeat(42),
      "x".repeat(44), "x".repeat(21) + "/", "x".repeat(21) + "#"])
    expect(validSurveyToken(bad)).toBe(false);
});

it.each(["AaZ9012345678", "AaZ9012345678901234567"])("submits the exact compact invitation code %s", async compact => {
  const request = vi.fn().mockResolvedValueOnce(opened(question("Resolved?", "yesNo")))
    .mockResolvedValueOnce(new Response());
  vi.stubGlobal("fetch", request);
  render(<PublicSurvey token={compact} />);
  await screen.findByText("Resolved?");
  expect(request.mock.calls[0][1].body).toBe(compact);
  expect(request.mock.calls[0][0]).not.toContain(compact);
  choose("Yes");
  click("Review answers");
  click("Submit answers");
  await waitFor(() => expect(request.mock.calls).toHaveLength(2));
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual({
    token: compact, language: "en", answers: [{ questionId: "Resolved?", value: "yes" }],
  });
});
