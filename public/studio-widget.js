// Embed once as a classic script. data-agent is a public release identifier.
// The short-lived session credential is kept in this closure only.
(() => {
  "use strict";
  const script = document.currentScript;
  if (!script || !script.dataset.api || !script.dataset.agent || !window.crypto?.randomUUID) return;
  const { api, agent, lang } = script.dataset;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(agent)) return;
  let url;
  try { url = new URL(api); } catch { return; }
  const local = (host) => ["localhost", "127.0.0.1", "[::1]"].includes(host);
  const secure = (location) => location.protocol === "https:" ||
    (location.protocol === "http:" && local(location.hostname));
  if (!secure(url) || !secure(window.location) || url.username || url.password ||
      url.search || url.hash || url.pathname !== "/") return;
  const base = url.origin + "/api/studio-live/" + agent;

  const languages = ["en", "ru", "hy"];
  const labels = {
    open: ["Chat with us", "Написать нам", "Գրել մեզ"],
    minimize: ["Minimize chat", "Свернуть чат", "Նվազեցնել զրույցը"],
    assistant: ["AI assistant", "ИИ-помощник", "ԱԲ օգնական"],
    language: ["Chat language", "Язык чата", "Զրույցի լեզու"],
    notice: ["This conversation is saved. Never share passwords, card numbers or security codes.",
      "Диалог сохраняется. Не отправляйте пароли, номера карт и коды подтверждения.",
      "Զրույցը պահպանվում է։ Մի ուղարկեք գաղտնաբառեր, քարտերի համարներ կամ հաստատման կոդեր։"],
    provider: ["Messages may be sent for processing to", "Сообщения могут передаваться для обработки в",
      "Հաղորդագրությունները կարող են մշակվել հետևյալ ծառայության միջոցով՝"],
    tools: ["The assistant will ask for confirmation before performing an action.",
      "Перед выполнением операции помощник попросит подтверждение.",
      "Գործողությունը կատարելուց առաջ օգնականը կխնդրի ձեր հաստատումը։"],
    consent: ["I agree to the processing and storage of my messages.",
      "Я согласен на обработку и хранение моих сообщений.", "Համաձայն եմ իմ հաղորդագրությունների մշակմանը և պահպանմանը։"],
    start: ["Start chat", "Начать чат", "Սկսել զրույցը"],
    close: ["End chat", "Завершить чат", "Ավարտել զրույցը"],
    ended: ["Chat ended", "Чат завершён", "Զրույցն ավարտված է"],
    reset: ["New chat", "Новый чат", "Նոր զրույց"],
    log: ["Messages", "Сообщения", "Հաղորդագրություններ"],
    visitor: ["You", "Вы", "Դուք"],
    message: ["Write a message", "Введите сообщение", "Գրեք հաղորդագրություն"],
    send: ["Send message", "Отправить сообщение", "Ուղարկել հաղորդագրությունը"],
    accepted: ["Confirm", "Подтвердить", "Հաստատել"],
    declined: ["Decline", "Отклонить", "Մերժել"],
    execute: ["Send request", "Отправить запрос", "Ուղարկել հարցումը"],
    cancel: ["Cancel", "Отмена", "Չեղարկել"],
    end: ["Finish", "Завершить", "Ավարտել"],
    warning: ["Check the details before confirming. Outside a simulation, the request sends data to another service and can make a real change.",
      "Проверьте данные перед подтверждением. Вне симуляции запрос передаёт их другому сервису и может привести к реальным изменениям.",
      "Հաստատելուց առաջ ստուգեք տվյալները։ Իրական գործողության դեպքում դրանք կուղարկվեն այլ ծառայության և կարող են փոփոխությունների հանգեցնել։"],
    loading: ["Connecting…", "Подключение…", "Միացում…"],
    waiting: ["Waiting for a reply…", "Ожидание ответа…", "Սպասում ենք պատասխանի…"],
    closing: ["Ending chat…", "Завершение чата…", "Զրույցն ավարտվում է…"],
    retry: ["Try again", "Повторить", "Փորձել կրկին"],
    unavailable: ["Chat is unavailable on this site.", "На этом сайте чат недоступен.", "Այս կայքում զրույցը հասանելի չէ։"],
    expired: ["Session expired. Please start a new chat.", "Сеанс истёк. Начните новый чат.", "Սեանսն ավարտվել է։ Սկսեք նոր զրույց։"],
    limit: ["Chat limit reached. Please try later.", "Достигнут лимит чата. Повторите позже.", "Հասել եք զրույցի սահմանաչափին։ Փորձեք ավելի ուշ։"],
    invalid: ["Please check your message.", "Проверьте сообщение.", "Ստուգեք հաղորդագրությունը։"],
    failed: ["No response. You can retry the same request.", "Нет ответа. Можно повторить тот же запрос.",
      "Պատասխան չկա։ Կարող եք կրկնել նույն հարցումը։"],
    uncertain: ["We cannot confirm the result. Check with the organization before sending another request.",
      "Результат неизвестен. Уточните его у организации перед повторным запросом.",
      "Արդյունքը պարզ չէ։ Նախքան նոր հարցում ուղարկելը ճշտեք այն կազմակերպությունից։"],
  };

  const css = `
    :host { all: initial; color-scheme:light; direction:ltr; }
    * { box-sizing:border-box; margin:0; }
    [hidden] { display:none !important; }
    .dock {
      --blue:#1f5fd0; --ink:#10141d; --soft:#495568; --line:#dfe2ea; --gap:clamp(8px,3vw,22px);
      font:15px/1.5 "Segoe UI",system-ui,sans-serif; color:var(--ink); text-align:left; letter-spacing:normal;
      position:fixed; right:max(var(--gap),env(safe-area-inset-right)); bottom:max(var(--gap),env(safe-area-inset-bottom));
      z-index:2147483000; overflow-wrap:anywhere;
    }
    button,select,textarea,input { font:inherit; color:inherit; }
    button { border:1px solid var(--line); cursor:pointer; background:white; padding:9px 14px;
      min-height:42px; border-radius:12px; font-weight:600; color:var(--blue); }
    button:hover:enabled { background:#eef4fe; }
    button:disabled { opacity:.58; cursor:default; }
    :focus-visible { outline:3px solid #1767f2; outline-offset:2px; }
    button.primary { color:white; border-color:transparent; background:var(--blue); }
    button.primary:hover:enabled { background:#134cae; }
    .launch { border-radius:30px; display:flex; align-items:center; justify-content:center; gap:10px;
      box-shadow:0 6px 20px #0c357835; padding:14px 20px; max-width:calc(100vw - 48px); }
    svg { display:block; flex:none; width:22px; height:22px; }
    section {
      width:min(390px,calc(100vw - 2 * var(--gap) - env(safe-area-inset-left) - env(safe-area-inset-right)));
      max-height:calc(100vh - 2 * var(--gap));
      max-height:calc(100dvh - 2 * var(--gap) - env(safe-area-inset-bottom) - env(safe-area-inset-top));
      background:white; border:1px solid var(--line); border-radius:20px; box-shadow:0 14px 52px #14284a2b;
      display:flex; flex-direction:column; overflow:auto; overscroll-behavior:contain;
    }
    header, .line { display:flex; align-items:center; gap:10px; }
    header { padding:14px 12px 14px 18px; border-bottom:1px solid var(--line); }
    h2 { flex:1; font-size:16px; line-height:1.35; }
    small { display:block; font-size:13px; font-weight:400; color:var(--soft); }
    header button { font-size:13px; padding:7px; border-color:transparent; }
    button.icon { display:grid; place-items:center; padding:0; width:44px; min-height:44px; flex:none; }
    .setup { display:grid; padding:20px; gap:16px; color:#2a3140; }
    .setup p { font-size:14px; }
    select,textarea { background:white; border:1px solid #a4aec0; border-radius:10px; width:100%; padding:10px; font-size:16px; }
    select { margin-top:6px; }
    label.line { align-items:flex-start; cursor:pointer; font-size:14px; }
    input { width:19px; height:19px; flex:none; accent-color:var(--blue); cursor:pointer; }
    .log { background:#f7f8fb; padding:18px; height:350px; min-height:94px; overflow:auto; overscroll-behavior:contain; }
    .log:focus-visible { outline-offset:-4px; }
    .bubble { white-space:pre-wrap; background:white; padding:10px 14px; border-radius:4px 15px 15px;
      width:fit-content; max-width:88%; border:1px solid #e9ebf1; }
    .bubble + .bubble { margin-top:12px; }
    .bubble.mine { margin-left:auto; color:white; background:var(--blue); border:0; border-radius:15px 4px 15px 15px; }
    .hidden { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
    .reply { padding:14px; display:grid; gap:12px; border-top:1px solid var(--line); }
    .choices { display:flex; flex-wrap:wrap; gap:8px; }
    .warning { font-size:14px; padding:10px; background:#fff7e6; color:#6c4413; border-radius:10px; }
    textarea { min-width:0; resize:vertical; min-height:46px; max-height:110px; }
    .status { padding:12px 18px; color:var(--soft); font-size:14px; }
    .status:empty { display:none }
    .status.error { color:#92261c; }
    @media(max-width:480px){ .dock { font-size:14px; } .log { height:55dvh; } }
  `;

  function node(tag, text = "", style = "") {
    const el = document.createElement(tag);
    el.className = style;
    el.textContent = text;
    return el;
  }
  function button(text, click, style) {
    const el = node("button", text, style);
    el.type = "button";
    el.addEventListener("click", click);
    return el;
  }
  function icon(path) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const line = document.createElementNS(ns, "path");
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "currentColor");
    line.setAttribute("stroke-width", "2");
    line.setAttribute("stroke-linecap", "round");
    line.setAttribute("stroke-linejoin", "round");
    line.setAttribute("d", path);
    svg.append(line);
    return svg;
  }

  function mount() {
    if (document.querySelector("[data-satisfai-chat]")) return;
    const host = node("div");
    host.setAttribute("data-satisfai-chat", "");
    const root = host.attachShadow({ mode: "open" });
    const style = node("style", css);
    if (script.nonce) style.nonce = script.nonce;
    const dock = node("div", "", "dock");
    const launch = button("", openChat, "launch primary");
    const launchText = node("span");
    launch.append(icon("M6 3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-6 4v-4a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3ZM8 9h8M8 13h5"), launchText);
    launch.setAttribute("aria-haspopup", "dialog");
    launch.setAttribute("aria-controls", "chat");
    const panel = node("section");
    panel.hidden = true;
    panel.id = "chat";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "title");
    panel.addEventListener("keydown", e => {
      if (e.key === "Escape" && !e.isComposing) {
        e.stopPropagation();
        minimize();
      }
    });
    const header = node("header");
    const heading = node("h2");
    heading.id = "title";
    const end = button("", () => submit("close"));
    const hide = button("", minimize, "icon");
    hide.append(icon("M5 12h14"));
    header.append(heading, end, hide);
    const log = node("div", "", "log");
    log.setAttribute("role", "log");
    log.setAttribute("aria-live", "polite");
    log.tabIndex = 0;
    const status = node("p", "", "status");
    status.setAttribute("role", "status");
    const controls = node("div");
    panel.append(header, log, status, controls);
    dock.append(launch, panel);
    root.append(style, dock);
    document.body.append(host);

    const preferred = (lang || document.documentElement.lang || navigator.language).toLowerCase().split("-")[0];
    let locale = languages.includes(preferred) ? preferred : "en";
    const t = key => labels[key][languages.indexOf(locale)];
    let info, session, pending, retry, error;
    let draft = "", finished = false, consent = false;
    const choices = ["accepted", "declined", "execute", "cancel", "end"];
    const focus = el => el?.focus({ preventScroll: true });

    function focusContent() {
      if (pending || panel.hidden) return;
      // Reopening a panel must never put Enter directly on a confirmation button.
      if (session && !retry) focus(controls.querySelector("textarea") || log);
      else focus(controls.querySelector("select,button:enabled"));
    }

    function openChat() {
      panel.hidden = false;
      launch.hidden = true;
      focus(hide);
      if (!info && !pending && !error) submit("info");
      else focusContent();
    }
    function minimize() {
      panel.hidden = true;
      launch.hidden = false;
      focus(launch);
    }
    function reset() {
      if (pending) return;
      info = session = retry = error = undefined;
      finished = consent = false;
      draft = "";
      log.replaceChildren();
      submit("info");
    }
    function setup() {
      const langLabel = node("label", t("language"));
      const select = node("select");
      for (const value of info.languages) {
        const option = node("option", { en: "English", ru: "Русский", hy: "Հայերեն" }[value]);
        option.lang = option.value = value;
        option.selected = value === locale;
        select.append(option);
      }
      select.addEventListener("change", () => {
        locale = select.value;
        consent = false;
        render();
        focus(controls.querySelector("select"));
      });
      langLabel.append(select);
      controls.append(langLabel, node("p", t("notice")));
      if (info.externalProvider) controls.append(node("p", t("provider") + " " + info.externalProvider));
      if (info.usesTools) controls.append(node("p", t("tools")));
      const agree = node("label", "", "line");
      const box = node("input");
      box.type = "checkbox";
      box.checked = consent;
      const begin = button(t("start"), () => {
        if (consent) submit("start", { language: locale, version: info.version, consent: true });
      }, "primary");
      begin.disabled = !consent;
      box.addEventListener("change", () => { consent = box.checked; begin.disabled = !consent; });
      agree.append(box, node("span", t("consent")));
      controls.append(agree, begin);
    }
    function composer() {
      if (session.actions.length) {
        const external = session.actions.includes("execute");
        if (external) controls.append(node("p", t("warning"), "warning"));
        const buttons = node("div", "", "choices");
        for (const action of session.actions) {
          buttons.append(button(t(action), () => submit("turn", { action }),
            ["accepted", "execute"].includes(action) ? "primary" : ""));
        }
        controls.append(buttons);
        if (external) return; // Enter in a text field must never confirm an external action.
      }
      const row = node("div", "", "line");
      const input = node("textarea");
      input.rows = 1;
      input.maxLength = 1000;
      input.placeholder = t("message");
      input.setAttribute("aria-label", t("message"));
      input.autocomplete = "off";
      input.spellcheck = false;
      input.dir = "auto";
      input.value = draft;
      const sendText = () => {
        const text = input.value.trim();
        if (text && text.length <= 1000) submit("turn", { text });
      };
      const send = button("", sendText, "primary icon");
      send.append(icon("M12 19V5M5 12l7-7 7 7"));
      send.setAttribute("aria-label", t("send"));
      send.disabled = !draft.trim();
      input.addEventListener("input", () => {
        draft = input.value;
        send.disabled = !draft.trim() || draft.trim().length > 1000;
      });
      input.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !e.repeat) {
          e.preventDefault();
          sendText();
        }
      });
      row.append(input, send);
      controls.append(row);
    }
    function render() {
      dock.lang = locale;
      launchText.textContent = t("open");
      heading.textContent = info?.name || t("assistant");
      if (info) heading.append(node("small", t("assistant")));
      hide.setAttribute("aria-label", t("minimize"));
      end.textContent = t("close");
      end.hidden = !session;
      end.disabled = !!pending || !!retry;
      log.hidden = !session && !log.childElementCount;
      log.setAttribute("aria-label", t("log"));
      status.className = error ? "status error" : "status";
      status.textContent = error ? t(error) : pending ?
        t(pending.op === "turn" ? "waiting" : pending.op === "close" ? "closing" : "loading") :
        finished ? t("ended") : "";
      controls.replaceChildren();
      controls.className = !session && !finished ? "setup" : "reply";
      controls.hidden = !!pending || (!info && !error);
      if (controls.hidden) return;
      if (retry) {
        controls.append(button(t("retry"), () => run(retry), "primary"));
        if (retry.op !== "info") controls.append(button(t("reset"), reset));
      } else if (finished || !info) controls.append(button(t("reset"), reset, "primary"));
      else if (session) composer();
      else setup();
    }
    function add(text, own, language = locale) {
      const line = node("p", "", own ? "bubble mine" : "bubble");
      line.dir = "auto";
      if (languages.includes(language)) line.lang = language;
      line.append(node("span", (own ? t("visitor") : info.name) + ". ", "hidden"), document.createTextNode(text));
      log.append(line);
    }
    function finish() {
      session = undefined;
      draft = "";
      finished = true;
    }
    function receive({ op, input }, data) {
      if (op === "info") {
        if (!data || typeof data.name !== "string" || !data.name.trim() ||
            !Array.isArray(data.languages) || !Number.isSafeInteger(data.version) ||
            (data.externalProvider != null && typeof data.externalProvider !== "string") ||
            typeof data.usesTools !== "boolean") throw new Error();
        const supported = languages.filter(l => data.languages.includes(l));
        if (!supported.length) throw new Error();
        info = { ...data, languages: supported };
        if (!supported.includes(locale)) locale = supported.includes(data.defaultLanguage) ? data.defaultLanguage : supported[0];
        return;
      }
      if (op === "close") return finish();
      const token = op === "start" ? data?.sessionToken : session.token;
      if (typeof token !== "string" || !/^[A-Za-z0-9._~+/-]{1,1024}=*$/.test(token) ||
          typeof data?.sessionId !== "string" || !data.sessionId ||
          !Number.isSafeInteger(data.turn) || data.turn < 0 || typeof data.status !== "string" ||
          (op === "turn" && (data.sessionId !== session.id || data.turn <= session.turn)) ||
          !Array.isArray(data.messages) || data.messages.some(m => typeof m !== "string") ||
          !Array.isArray(data.actions)) throw new Error();
      // A typed or spoken turn may have changed the customer's language.
      // Keep button history in the language seen when it was clicked.
      if (op === "turn") add(input.text ?? t(input.action), true, input.text ? data.language : locale);
      if (info.languages.includes(data.language)) locale = data.language;
      data.messages.forEach(message => add(message, false, data.language));
      draft = "";
      if (data.status !== "waiting") return finish();
      session = { id: data.sessionId, turn: data.turn, token, actions: choices.filter(a => data.actions.includes(a)) };
    }
    function fail(job, code) {
      if (code === "invalid_input" && job.input.text) {
        error = "invalid";
        return;
      }
      if (code === "action_uncertain") error = "uncertain";
      else if (["expired", "conflict", "consent_required"].includes(code)) error = "expired";
      else if (code === "inactive") error = "unavailable";
      else if (code === "limit") error = "limit";
      else {
        // Never resubmit automatically. An explicit retry uses the same body and request ID.
        retry = job;
        error = job.input.action === "execute" ? "uncertain" : "failed";
        return;
      }
      finish();
    }
    function submit(op, values = {}) {
      if (pending || retry || (op === "turn" && !session) || (op === "close" && !session)) return;
      const input = op === "info" ? {} : {
        requestId: crypto.randomUUID(),
        ...(session && { sessionId: session.id, turn: session.turn }), ...values
      };
      void run({ op, input });
    }
    async function run(job) {
      if (pending || !job) return;
      const { op, input } = job;
      const controller = new AbortController();
      pending = { op, controller };
      retry = error = undefined;
      render();
      focus(hide);
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        const response = await fetch(base + "/" + op, {
          method: op === "info" ? "GET" : "POST",
          credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store",
          signal: controller.signal,
          headers: {
            ...(op !== "info" && { "Content-Type": "application/json" }),
            ...(session && { "X-Studio-Session": session.token })
          },
          body: op === "info" ? undefined : JSON.stringify(input)
        });
        const data = response.status === 204 ? null : await response.json().catch(() => null);
        if (pending?.controller !== controller) return;
        if (!response.ok) {
          const code = response.status === 429 ? "limit" : data?.code ||
            ([401, 403, 404].includes(response.status) ? "inactive" : "failed");
          fail(job, code);
        } else receive(job, data);
      } catch {
        if (pending?.controller === controller) fail(job, "failed");
      } finally {
        clearTimeout(timer);
        if (pending?.controller === controller) {
          pending = undefined;
          render();
          log.scrollTop = log.scrollHeight;
          if (root.activeElement === hide) focusContent();
        }
      }
    }
    // A page restored from the back/forward cache must not expose a prior visitor's chat.
    window.addEventListener("pagehide", () => {
      pending?.controller.abort();
      info = session = pending = retry = error = undefined;
      finished = consent = false;
      draft = "";
      panel.hidden = true;
      launch.hidden = false;
      log.replaceChildren();
      render();
    });
    render();
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();
