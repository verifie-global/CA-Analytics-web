import { voiceDefaults, type VoiceSettings } from "./agentStudioApi";
import { useI18n } from "./i18n";

const copy = {
  title: ["Phone conversations", "Телефонные разговоры", "Հեռախոսազրույցներ"],
  enable: ["Use enhanced voice settings", "Расширенные настройки речи", "Օգտագործել խոսքի ընդլայնված կարգավորումները"],
  summary: [
    "Managed SIP calls use streaming recognition and prepare speech while the reply is saved. Publish the draft to change live calls. Consent, providers and routing stay as configured.",
    "Для управляемых SIP-звонков распознавание идёт во время речи, а озвучка готовится при сохранении ответа. Для применения опубликуйте черновик. Согласие, провайдеры и маршруты сохраняются.",
    "Կառավարվող SIP զանգերում խոսքը ճանաչվում է ընթացքում, իսկ ձայնը պատրաստվում է պատասխանը պահպանելիս։ Փոփոխությունները կգործեն հրապարակելուց հետո։ Համաձայնությունը, մատակարարները և երթուղիները չեն փոխվում։"
  ],
  legacy: ["Keep this agent’s existing phone behavior.", "Сохраняется прежний режим звонков.", "Պահպանվում է գործակալի զանգերի ընթացիկ ռեժիմը։"],
  pause: ["End-of-speech pause", "Пауза после речи", "Դադար խոսքի ավարտից հետո"],
  adaptive: ["Adaptive · 400–900 ms", "Адаптивная · 400–900 мс", "Հարմարվող · 400–900 մվ"],
  standard: ["Fixed · 600 ms", "Фиксированная · 600 мс", "Հաստատուն · 600 մվ"],
  pauseHint: [
    "Allow 400 ms after clear speech, 600 ms after a hesitation and 900 ms after an unfinished list or number.",
    "400 мс после законченной фразы, 600 мс при заминке и 900 мс после незавершённого перечисления или числа.",
    "400 մվ ավարտված խոսքից հետո, 600 մվ տատանման, իսկ 900 մվ անավարտ թվարկման կամ թվի դեպքում։"
  ],
  interrupt: ["Let callers interrupt playback", "Разрешить абоненту перебивать", "Թույլատրել զանգահարողին ընդհատել պատասխանը"],
  answer: ["Use short answers from approved knowledge", "Короткие ответы из утверждённой базы знаний", "Կարճ պատասխաններ հաստատված գիտելիքների բազայից"],
  cache: ["Reuse audio for fixed, approved FAQ answers", "Повторно использовать аудио утверждённых ответов FAQ", "Կրկին օգտագործել հաստատված ՀՏՀ պատասխանների ձայնը"],
  match: ["Match paraphrases with the enabled model", "Искать перефразированные вопросы с помощью модели", "Վերաձևակերպված հարցերը համադրել միացված մոդելի միջոցով"],
  matchHint: [
    "If local search misses, the configured model can select an approved question. It receives caller wording and relevant approved questions, including the previous topic when needed. It cannot write a new answer.",
    "Если локальный поиск не дал ответа, настроенная модель может выбрать утверждённый вопрос. Она получит фразу абонента и подходящие вопросы, при необходимости и предыдущую тему. Ответ берётся только из базы.",
    "Եթե տեղային որոնումը արդյունք չտա, կարգավորված մոդելը կարող է ընտրել հաստատված հարց։ Այն ստանում է զանգահարողի խոսքը և համապատասխան հարցերը, անհրաժեշտության դեպքում նաև նախորդ թեման։ Պատասխանը վերցվում է միայն բազայից։"
  ],
};

export function StudioVoiceSettings({ settings, change }: {
  settings?: VoiceSettings | null; change: (next: VoiceSettings | null) => void;
}) {
  const column = { en: 0, ru: 1, hy: 2 }[useI18n().locale];
  const t = (key: keyof typeof copy) => copy[key][column];
  const update = (patch: Partial<VoiceSettings>) => settings && change({ ...settings, ...patch });
  return <section className="as-voice-settings" aria-label={t("title")}>
    <div className="as-row">
      <h3>{t("title")}</h3>
      <label className="as-check">
        <input type="checkbox" checked={!!settings} onChange={e => change(e.target.checked ? voiceDefaults() : null)} />
        {t("enable")}
      </label>
    </div>
    <p className="as-hint">{settings ? t("summary") : t("legacy")}</p>
    {settings && <>
      <div className="as-pair">
        <label>{t("pause")}
          <select value={settings.pauseMode} onChange={e => update({ pauseMode: e.target.value as VoiceSettings["pauseMode"] })}>
            <option value="adaptive">{t("adaptive")}</option>
            <option value="standard">{t("standard")}</option>
          </select>
        </label>
        <label className="as-check"><input type="checkbox" checked={settings.allowInterruptions}
          onChange={e => update({ allowInterruptions: e.target.checked })} />{t("interrupt")}</label>
      </div>
      {settings.pauseMode === "adaptive" && <p className="as-hint">{t("pauseHint")}</p>}
      <label className="as-check">
        <input type="checkbox" checked={settings.knowledgeAnswers} onChange={e => update({ knowledgeAnswers: e.target.checked })} />
        {t("answer")}
      </label>
      {settings.knowledgeAnswers && <div className="as-voice-sub">
        <label className="as-check">
          <input type="checkbox" checked={settings.cacheAnswers} onChange={e => update({ cacheAnswers: e.target.checked })} />
          {t("cache")}
        </label>
        <label className="as-check"><input type="checkbox" checked={settings.matchWithModel}
          onChange={e => update({ matchWithModel: e.target.checked })} />{t("match")}</label>
        <p className="as-hint">{t("matchHint")}</p>
      </div>}
    </>}
  </section>;
}
