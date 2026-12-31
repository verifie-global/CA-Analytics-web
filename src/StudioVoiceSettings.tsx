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
  adaptive: ["Adaptive · 200–700 ms", "Адаптивная · 200–700 мс", "Հարմարվող · 200–700 մվ"],
  viva: ["Adaptive · 100–700 ms", "Адаптивная · 100–700 мс", "Հարմարվող · 100–700 մվ"],
  vivaHint: [
    "Viva 900 waits 100–200 ms for a complete Armenian question recognized early, 280–360 ms for ordinary speech and 500–700 ms for hesitations or unfinished numbers and lists. Actual pauses can vary.",
    "На линии Viva 900 пауза составляет 100–200 мс, если вопрос на армянском распознан полностью и вовремя, 280–360 мс после обычной фразы и 500–700 мс при заминке, незавершённом числе или перечислении. Фактическая пауза может отличаться.",
    "Viva 900 գծում դադարը 100–200 մվ է, երբ հայերեն հարցը ժամանակին ու ամբողջությամբ է ճանաչվում, 280–360 մվ՝ սովորական խոսքից հետո և 500–700 մվ՝ վարանելու կամ անավարտ թվի կամ թվարկման դեպքում։ Փաստացի դադարը կարող է տարբեր լինել։"
  ],
  quickHint: [
    "Viva 900 waits at least 200 ms after a fully recognized Armenian question, 280–360 ms after ordinary speech and 500–700 ms for hesitations or unfinished numbers and lists. Actual pauses can vary.",
    "На линии Viva 900 пауза после полностью распознанного вопроса на армянском составляет не менее 200 мс, после обычной фразы — 280–360 мс, при заминке, незавершённом числе или перечислении — 500–700 мс. Фактическая пауза может отличаться.",
    "Viva 900 գծում ամբողջությամբ ճանաչված հայերեն հարցից հետո դադառն առնվազն 200 մվ է, սովորական խոսքից հետո՝ 280–360 մվ, իսկ վարանելու կամ անավարտ թվի կամ թվարկման դեպքում՝ 500–700 մվ։ Փաստացի դադարը կարող է տարբեր լինել։"
  ],
  standard: ["Fixed · 600 ms", "Фиксированная · 600 мс", "Հաստատուն · 600 մվ"],
  pauseHint: [
    "Wait at least 200 ms after a fully recognized question, 280–360 ms after ordinary speech and 500–700 ms for hesitations or unfinished numbers and lists. Actual pauses can vary.",
    "После полностью распознанного вопроса пауза составляет не менее 200 мс, после обычной фразы — 280–360 мс, при заминке, незавершённом числе или перечислении — 500–700 мс. Фактическая пауза может отличаться.",
    "Ամբողջությամբ ճանաչված հարցից հետո դադառն առնվազն 200 մվ է, սովորական խոսքից հետո՝ 280–360 մվ, իսկ վարանելու կամ անավարտ թվի կամ թվարկման դեպքում՝ 500–700 մվ։ Փաստացի դադարը կարող է տարբեր լինել։"
  ],
  interrupt: ["Let callers interrupt playback", "Разрешить абоненту перебивать", "Թույլատրել զանգահարողին ընդհատել պատասխանը"],
  answer: ["Use short answers from approved knowledge", "Короткие ответы из утверждённой базы знаний", "Կարճ պատասխաններ հաստատված գիտելիքների բազայից"],
  cache: ["Reuse audio for fixed, approved FAQ answers", "Повторно использовать аудио утверждённых ответов FAQ", "Կրկին օգտագործել հաստատված ՀՏՀ պատասխանների ձայնը"],
  match: ["Match paraphrases with the enabled model", "Искать перефразированные вопросы с помощью модели", "Վերաձևակերպված հարցերը համադրել միացված մոդելի միջոցով"],
  matchHint: [
    "On by default for calls with an enabled model. If local search misses, the model receives the caller’s wording and approved questions, including the previous topic when relevant. It selects a question. The answer comes from approved knowledge. This setting does not enable a provider.",
    "По умолчанию включено для звонков с активной моделью. Если локальный поиск не дал ответа, модель получает фразу абонента и утверждённые вопросы, при необходимости и предыдущую тему. Она выбирает вопрос, а ответ берётся из утверждённой базы. Эта настройка не подключает провайдера.",
    "Լռելյայն միացված է այն զանգերի համար, որոնցում մոդելն ակտիվ է։ Եթե տեղային որոնումն արդյունք չի տալիս, մոդելը ստանում է զանգահարողի խոսքը և հաստատված հարցերը, անհրաժեշտության դեպքում նաև նախորդ թեման։ Այն ընտրում է հարցը, իսկ պատասխանը վերցվում է հաստատված բազայից։ Այս կարգավորումը չի միացնում ծառայության մատակարարին։"
  ],
};

export function StudioVoiceSettings({ settings, change, livePauseMs }: {
  settings?: VoiceSettings | null; change: (next: VoiceSettings | null) => void; livePauseMs?: 100 | 200;
}) {
  const column = { en: 0, ru: 1, hy: 2 }[useI18n().locale];
  const t = (key: keyof typeof copy) => copy[key][column];
  const range = t(livePauseMs === 100 ? "viva" : "adaptive");
  const hint = t(livePauseMs === 100 ? "vivaHint" : livePauseMs === 200 ? "quickHint" : "pauseHint");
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
            <option value="adaptive">{range}</option>
            <option value="standard">{t("standard")}</option>
          </select>
        </label>
        <label className="as-check"><input type="checkbox" checked={settings.allowInterruptions}
          onChange={e => update({ allowInterruptions: e.target.checked })} />{t("interrupt")}</label>
      </div>
      {settings.pauseMode === "adaptive" && <p className="as-hint">{hint}</p>}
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
    {livePauseMs && settings?.pauseMode !== "adaptive" && <div className="as-hint">
      <strong>Viva 900 · {range}</strong>
      <p>{hint}</p>
    </div>}
  </section>;
}
