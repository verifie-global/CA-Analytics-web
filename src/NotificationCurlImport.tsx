import { useRef, useState } from "react";
import { useI18n } from "./i18n";
import type { NotificationDraft } from "./customNotificationApi";
import { applyNotificationCurl, parseNotificationCurl, type CurlResult } from "./notificationCurl";
import "./notificationCurl.css";

const copy = {
  toggle: ["Import cURL", "Ներմուծել cURL", "Импорт cURL"],
  command: ["cURL command", "cURL հրաման", "Команда cURL"],
  warning: [
    "Remove credentials and personal data before pasting. The command is parsed locally and never run. Use one HTTPS POST or PUT request with a JSON body.",
    "Նախքան տեղադրելը հեռացրեք մուտքի և անձնական տվյալները։ Հրամանը մշակվում է տեղային և չի կատարվում։ Օգտագործեք մեկ HTTPS POST կամ PUT հարցում JSON մարմնով։",
    "Перед вставкой удалите секреты и персональные данные. Команда разбирается локально и не выполняется. Вставьте один HTTPS-запрос POST или PUT с телом JSON.",
  ],
  preview: ["Preview import", "Նախադիտել", "Предпросмотр"],
  mapping: ["Import preview", "Ներմուծման նախադիտում", "Предпросмотр импорта"],
  apply: ["Apply to draft", "Կիրառել սևագրում", "Применить к черновику"],
  cancel: ["Cancel", "Չեղարկել", "Отмена"],
  credentials: [
    "Remove authentication fields from the JSON. Use the authentication and headers section for credentials.",
    "Հեռացրեք նույնականացման դաշտերը JSON-ից։ Օգտագործեք նույնականացման և վերնագրերի բաժինը։",
    "Удалите секретные поля из JSON. Используйте раздел авторизации и заголовков.",
  ],
  headers: [
    "Check for repeated, reserved or unsupported headers. Only JSON content is supported.",
    "Ստուգեք կրկնվող, արգելված կամ չաջակցվող վերնագրերը։ Աջակցվում է միայն JSON։",
    "Проверьте повторяющиеся, зарезервированные и неподдерживаемые заголовки. Поддерживается только JSON.",
  ],
  endpoint: [
    "Use a public HTTPS URL without credentials, query parameters or fragments.",
    "Օգտագործեք հանրային HTTPS հասցե առանց գաղտնի տվյալների, հարցման պարամետրերի կամ հատվածի։",
    "Используйте публичный HTTPS-адрес без секретов, параметров запроса и фрагмента.",
  ],
  unsupported: [
    "Use a single POST or PUT command with quoted arguments. Files, redirects, shell expressions and unsupported options cannot be imported.",
    "Օգտագործեք մեկ POST կամ PUT հրաման՝ չակերտված պարամետրերով։ Ֆայլերը, վերահղումները, հրամանային արտահայտությունները և չաջակցվող պարամետրերը չեն ներմուծվում։",
    "Используйте одну команду POST или PUT с аргументами в кавычках. Файлы, перенаправления, выражения оболочки и неизвестные параметры не поддерживаются.",
  ],
  body: [
    "Use an inline JSON object with simple field names and a maximum of 16,384 characters.",
    "Օգտագործեք պարզ դաշտերով JSON օբյեկտ մինչև 16 384 նիշ՝ անմիջապես հրամանում։",
    "Укажите в команде объект JSON с простыми именами полей до 16 384 символов.",
  ],
  check: [
    "Check the suggested variables. Applying replaces the request, resets authentication and retries, and turns off delivery in sandbox. Re-enter credentials and header values in the editor.",
    "Ստուգեք առաջարկված փոփոխականները։ Կիրառումը փոխարինում է հարցումը, վերակայում նույնականացումն ու կրկնափորձերը և անջատում առաքումը փորձնական միջավայրում։ Կրկին մուտքագրեք գաղտնի տվյալներն ու վերնագրերի արժեքները։",
    "Проверьте предложенные переменные. При применении заменится запрос, сбросятся авторизация и повторы, включится песочница без отправки. Заново введите секреты и значения заголовков.",
  ],
  replace: [
    "Set a value for each {{replace}} marker before validation.",
    "Մինչև ստուգումը նշեք արժեք յուրաքանչյուր {{replace}} նշիչի համար։",
    "Перед проверкой задайте значения вместо всех меток {{replace}}.",
  ],
  none: ["No authentication", "Առանց նույնականացման", "Без авторизации"],
  apiKey: ["API key", "API բանալի", "Ключ API"],
  push: ["Push notification", "Push ծանուցում", "Push-уведомление"],
} as const;

type Props = { draft: NotificationDraft; onApply: (next: NotificationDraft) => void; busy: boolean };

export function NotificationCurlImport(props: Props) {
  return <Importer key={props.draft.spec.channel} {...props}/>;
}

function Importer({ draft, onApply, busy }: Props) {
  const locale = useI18n().locale;
  const t = (key: keyof typeof copy) => copy[key][locale === "hy" ? 1 : locale === "ru" ? 2 : 0];
  const [result, setResult] = useState<CurlResult>();
  const details = useRef<HTMLDetailsElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const plan = result && "plan" in result ? result.plan : undefined;

  function clear() {
    if (input.current) input.current.value = "";
    setResult(undefined);
  }
  function close() {
    clear();
    if (details.current) details.current.open = false;
  }
  function analyze(command: string) {
    clear();
    setResult(parseNotificationCurl(command, draft.spec.channel));
  }

  return <details ref={details} className="processing-stage cn-curl" data-i18n-skip
    onToggle={e => { if (!e.currentTarget.open) clear(); }}>
    <summary>{t("toggle")}</summary>
    <fieldset disabled={busy}>
      <p className="processing-stage-help">{t("warning")}</p>
      {!plan && <label className="stt-settings-field">{t("command")}
        <textarea ref={input} rows={4} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          placeholder={'curl https://api.example.com/send --json \'{"to":"{{' +
            (draft.spec.channel === "sms" ? "phone" : "customerId") + '}}","text":"{{message}}"}\''}
          onPaste={e => { e.preventDefault(); analyze(e.clipboardData.getData("text/plain")); }}
          onChange={() => setResult(undefined)}/>
      </label>}
      {result && "error" in result && <p role="alert">{t(result.error)}</p>}
      {plan && <section className="cn-curl-review" aria-label={t("mapping")}>
        <strong>{plan.method} {plan.url}</strong>
        <span>{[plan.channel === "sms" ? "SMS" : t("push"), plan.auth === "apiKey" ? t("apiKey")
          : plan.auth === "none" ? t("none") : plan.auth === "basic" ? "Basic" : "Bearer",
          plan.headerName, ...plan.headerNames].filter(Boolean).join(" · ")}</span>
        <pre tabIndex={0}>{plan.body}</pre>
        <p className="processing-stage-help">{t("check")}</p>
        {plan.review && <strong role="status">{t("replace")}</strong>}
      </section>}
      <div className="cn-actions">
        <button type="button" className="secondary-button small-button" onClick={close}>{t("cancel")}</button>
        {plan ? <button type="button" className="small-button"
          onClick={() => { close(); onApply(applyNotificationCurl(plan, draft)); }}>{t("apply")}</button>
          : <button type="button" className="small-button" onClick={() => analyze(input.current?.value ?? "")}>
            {t("preview")}</button>}
      </div>
    </fieldset>
  </details>;
}
