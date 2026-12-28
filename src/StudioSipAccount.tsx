import { useEffect, useEffectEvent, useState } from "react";
import type { StudioAgent } from "./agentStudioApi";
import type { Panel } from "./StudioDeployment";
import type { CallSource, SipLine, SourceAction } from "./studioDeploymentApi";
import { deploymentText } from "./studioDeploymentMessages";
import { useI18n } from "./i18n";

const defaults: SipLine = { preset: "viva", server: "", username: "", extension: "",
  operator: null, port: 5060, transport: "udp", maxCalls: 1 };

const copy = {
  preset: ["Provider", "Провайдер", "Մատակարար"],
  generic: ["Other SIP provider", "Другой SIP-провайдер", "Այլ SIP մատակարար"],
  login: ["SIP login", "Логин SIP", "SIP մուտքանուն"],
  password: ["SIP password", "Пароль SIP", "SIP գաղտնաբառ"],
  server: ["SIP server", "Сервер SIP", "SIP սերվեր"],
  number: ["Agent extension", "Внутренний номер агента", "Գործակալի ներքին համար"],
  operator: ["Operator extension (optional)", "Номер оператора (необязательно)", "Օպերատորի ներքին համար (ըստ ցանկության)"],
  transport: ["Transport", "Транспорт", "Փոխանցման արձանագրություն"],
  port: ["Port", "Порт", "Պորտ"],
  calls: ["Simultaneous calls", "Одновременные звонки", "Միաժամանակյա զանգեր"],
  advanced: ["Connection settings", "Настройки соединения", "Կապի կարգավորումներ"],
  off: ["Disconnected", "Отключено", "Անջատված է"],
  offline: ["Gateway offline", "Шлюз недоступен", "Կապը հասանելի չէ"],
  registered: ["Registered", "Зарегистрировано", "Գրանցված է"],
  pending: ["Registering…", "Регистрация…", "Գրանցվում է…"],
  failed: ["Registration failed", "Ошибка регистрации", "Գրանցումը ձախողվեց"],
  expired: ["Registration test expired", "Срок проверки истёк", "Ստուգման ժամկետը լրացել է"],
  register: ["Test registration", "Проверить регистрацию", "Ստուգել գրանցումը"],
  disconnect: ["Disconnect", "Отключить", "Անջատել"],
  taken: ["This account belongs to another agent. Unassign it there first.", "Сначала отвяжите учётную запись от другого агента.", "Նախ անջատեք հաշիվը մյուս գործակալից։"],
  test: ["Register the dedicated PBX employee for up to 15 minutes? Calls will stay off. Use a test extension with no customer traffic.", "Зарегистрировать выделенного сотрудника АТС на 15 минут? Звонки останутся выключены. Используйте тестовый номер без клиентов.", "Գրանցե՞լ հեռախոսակայանի առանձին աշխատակցին մինչև 15 րոպե։ Զանգերը կմնան անջատված։ Օգտագործեք փորձնական ներքին համար։"],
  setup: ["Use a dedicated employee account. Route the test number in the PBX after registration.", "Используйте отдельного сотрудника. После регистрации направьте на него тестовый номер в АТС.", "Օգտագործեք առանձին աշխատակցի հաշիվ։ Գրանցումից հետո փորձնական համարը կապեք նրա հետ հեռախոսակայանում։"],
  approved: ["The gateway administrator must approve this server and any operator extension.", "Администратор шлюза должен разрешить сервер и номер оператора.", "Կապի ադմինիստրատորը պետք է թույլատրի սերվերն ու օպերատորի համարը։"],
  testOnly: ["Test only · Incoming calls are off", "Проверка · Приём звонков выключен", "Փորձարկում · Մուտքային զանգերն անջատված են"],
  consent: ["Callers press 1 unless consent is collected separately for this line.", "Если согласие не получено заранее, звонящий нажимает 1.", "Եթե համաձայնությունը նախապես չի ստացվել, զանգահարողը սեղմում է 1։"],
  handoff: ["Press 0 for staff.", "Для связи с сотрудником нажмите 0.", "Աշխատակցին միանալու համար սեղմեք 0։"],
  remove: ["Unassign this SIP account and delete its saved credentials?", "Отвязать SIP-аккаунт и удалить сохранённые данные входа?", "Անջատե՞լ SIP հաշիվն ու ջնջել մուտքի պահված տվյալները։"],
  abandon: ["Disconnect this SIP account and stop forwarding?", "Отключить SIP-аккаунт и остановить переадресацию?", "Անջատե՞լ SIP հաշիվը և դադարեցնել վերահասցեավորումը։"],
  start: ["Allow this agent to answer calls on extension", "Разрешить агенту принимать звонки на номер", "Թույլատրե՞լ գործակալին պատասխանել այս ներքին համարի զանգերին՝"],
  retry: ["Could not refresh registration. Reload to verify.", "Не удалось обновить статус. Перезагрузите страницу.", "Չհաջողվեց թարմացնել կարգավիճակը։ Վերաբեռնեք էջը։"],
} as const;

type Props = Panel & { agent: StudioAgent; source: CallSource; refresh: (next: CallSource) => void;
  setDirty: (dirty: boolean) => void };

export function StudioSipAccount({ source, agent, api, run, data, busy, ask, refresh, setDirty }: Props) {
  const { locale } = useI18n();
  const t = deploymentText(locale);
  const label = (key: keyof typeof copy) => copy[key][{en:0, ru:1, hy:2}[locale]];
  const initial = source.sip ?? defaults;
  const [sip, setSip] = useState(initial);
  const [password, setPassword] = useState("");
  const [studioKey, setKey] = useState("");
  const [lost, setLost] = useState(false);
  const opening = source.language || agent.draft.defaultLanguage || "hy";
  const [language, setLanguage] = useState(opening);
  const owned = source.state === "assigned";
  const state = source.registration ?? "off";
  const testing = owned && state !== "off" && state !== "expired";
  const locked = busy || source.enabled || testing;
  const dirty = JSON.stringify(sip) !== JSON.stringify(initial) || language !== opening || !!studioKey || !!password;
  const apiReady = data.active && data.apiEnabled && data.hasKey;
  const tools = data.versions.find(v => v.version === data.version)?.usesTools;
  const canTest = !busy && !dirty && owned && apiReady && !tools && source.hasKey && source.gatewayConfigured;
  const valid = sip.server && sip.username && /^\d{2,8}$/.test(sip.extension) &&
    (!sip.operator || /^\d{2,8}$/.test(sip.operator) && sip.operator !== sip.extension) &&
    (password || source.hasPassword) && Number.isInteger(sip.port) && sip.port >= 1024 && sip.port <= 65535 &&
    Number.isInteger(sip.maxCalls) && sip.maxCalls >= 1 && sip.maxCalls <= 32;
  useEffect(() => { setDirty(dirty); }, [dirty, setDirty]);
  const poll = useEffectEvent(async (signal: AbortSignal) => {
    try {
      const rows = await api.sources(signal);
      const row = rows.find(x => x.provider === "sip-account");
      if (!signal.aborted && !busy && row && row.version >= source.version) { setLost(false); refresh(row); }
    } catch { if (!signal.aborted) setLost(true); }
  });
  useEffect(() => {
    if (!testing || busy) return;
    const abort = new AbortController();
    let timer: number;
    const tick = async () => {
      await poll(abort.signal);
      if (!abort.signal.aborted) timer = window.setTimeout(tick, 5000);
    };
    timer = window.setTimeout(tick, 5000);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [testing, busy]);
  function change(action: SourceAction) {
    run(signal => api.source(signal, "sip-account", {
      action, revision: data.revision, version: source.version,
      ...(action === "save" ? { sip, language, password: password || undefined, studioKey: studioKey || undefined } : {})
    }), next => { setPassword(""); setKey(""); setDirty(false); refresh(next); });
  }
  if (source.state === "occupied") return <p className="as-notice">{label("taken")}</p>;
  return <>
    <div className="scs-sip-status" role="status">
      <strong data-state={lost ? "offline" : state}>{lost ? label("retry") : label(state)}</strong>
      {testing && !source.enabled && <small>{label("testOnly")}</small>}
      {source.enabled && state === "registered" && !lost && <small>{t("forwardHint")}</small>}
    </div>
    <p className="as-hint">{label("setup")} {label("approved")}</p>
    <fieldset className="as-fields scs-fields" disabled={locked}>
      <label>{label("preset")}<select value={sip.preset} onChange={e => {
        setPassword(""); setSip({...defaults, preset:e.target.value === "viva" ? "viva" : "generic"});
      }}><option value="viva">Viva Virtual PBX</option><option value="generic">{label("generic")}</option></select></label>
      <label>{t("callLanguage")}<select value={language} onChange={e=>setLanguage(e.target.value)}>
        <option value="hy">Հայերեն</option><option value="en">English</option><option value="ru">Русский</option>
      </select></label>
      <label>{label("login")}<input autoComplete="off" maxLength={318} value={sip.username}
        placeholder={sip.preset === "viva" ? "ani@company.pbx.viva.am" : "user@pbx.example.org"}
        onChange={e=>{const username=e.target.value; const host=username.split("@")[1];
          setSip({...sip,username,server:host || sip.server});}} /></label>
      <label>{label("server")}<input maxLength={253} autoComplete="off" value={sip.server}
        placeholder={sip.preset === "viva" ? "company.pbx.viva.am" : "pbx.example.org"}
        onChange={e=>setSip({...sip,server:e.target.value})} /></label>
      <label>{label("password")}<input type="password" autoComplete="new-password" maxLength={128}
        placeholder={source.hasPassword ? t("storedSecret") : ""} value={password} onChange={e=>setPassword(e.target.value)} /></label>
      {data.hasKey && <label>{t("agentKey")}<input type="password" autoComplete="new-password" maxLength={96}
        placeholder={source.hasKey ? t("storedSecret") : ""} value={studioKey} onChange={e=>setKey(e.target.value)} /></label>}
      <label>{label("number")}<input inputMode="numeric" maxLength={8} value={sip.extension} placeholder="900"
        onChange={e=>setSip({...sip,extension:e.target.value})} /></label>
      <label>{label("operator")}<input inputMode="numeric" maxLength={8} value={sip.operator ?? ""} placeholder="101"
        onChange={e=>setSip({...sip,operator:e.target.value || null})} /></label>
    </fieldset>
    <details><summary>{label("advanced")}</summary>
      <fieldset className="as-fields scs-fields" disabled={locked}>
        <label>{label("transport")}<select value={sip.transport} onChange={e=>setSip({...sip,transport:e.target.value==="tcp"?"tcp":"udp"})}>
          <option value="udp">UDP</option><option value="tcp">TCP</option></select></label>
        <label>{label("port")}<input type="number" min={1024} max={65535} value={sip.port || ""}
          onChange={e=>setSip({...sip,port:Number(e.target.value)})}/></label>
        <label>{label("calls")}<input type="number" min={1} max={32} value={sip.maxCalls || ""}
          onChange={e=>setSip({...sip,maxCalls:Number(e.target.value)})}/></label>
      </fieldset>
    </details>
    {(!apiReady || tools) && <p className="as-notice">{t(!data.version ? "draftRoute" : tools ? "sourceTools" :
      !data.apiEnabled || !data.hasKey ? "sourceApi" : "sourcePaused")}</p>}
    {!source.gatewayConfigured && <p className="as-notice">{t("sip_gateway_missing")}</p>}
    <p className="as-hint">{label("consent")} {sip.operator && label("handoff")}</p>
    <div className="as-actions scs-actions">
      {!testing && !source.enabled && <>
        <button type="button" className={dirty ? "as-primary" : "secondary-button"} disabled={busy || !valid || !dirty}
          onClick={()=>change("save")}>{t(owned ? "saveSource" : "assignSource")}</button>
        {owned && <button type="button" className="as-primary" disabled={!canTest}
          onClick={()=>ask(label("test"),label("register"),()=>change("test"))}>{label("register")}</button>}
        {owned && <button type="button" className="secondary-button" disabled={busy || dirty}
          onClick={()=>ask(label("remove"),t("removeSource"),()=>change("remove"))}>{t("removeSource")}</button>}
      </>}
      {testing && !source.enabled && <button type="button" className="as-primary"
        disabled={!canTest || lost || state !== "registered" || source.status !== "ready"}
        onClick={()=>ask(label("start")+" "+sip.extension+" → "+agent.draft.name+"?",t("enableSource"),()=>change("enable"))}>
        {t("enableSource")}</button>}
      {(testing || source.enabled) && <button type="button" className="secondary-button" disabled={busy}
        onClick={()=>ask(label("abandon"),label("disconnect"),()=>change("disable"))}>{label("disconnect")}</button>}
    </div>
  </>;
}
