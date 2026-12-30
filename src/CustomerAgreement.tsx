import type { AgreementRecord } from "./CompanyActivation";
import type { LocaleCode } from "./types";
import "./customerAgreement.css";

export type CustomerReceipt = AgreementRecord & {
  id: number;
  invitation?: string | null;
  agreementAcceptedBy?: number | null;
};

type Props = { company: CustomerReceipt; locale: LocaleCode; compact?: boolean };
const languages = { en: "English", hy: "Հայերեն", ru: "Русский" };

export function CustomerAgreement({ company, locale, compact }: Props) {
  if (company.id <= 1) return null;
  const t = (en: string, hy: string, ru: string) => locale === "hy" ? hy : locale === "ru" ? ru : en;
  const { agreementVersion: version, agreementAcceptedAt: at, agreementAcceptedBy: by, agreementLanguage: language, invitation } = company;
  // Neither enabled access nor a paid subscription is evidence of acceptance.
  const state = version?.trim() && at && Number.isFinite(Date.parse(at)) ? "accepted"
    : version || at || by || language ? "incomplete"
    : invitation && Date.parse(invitation) <= Date.now() ? "expired"
    : invitation && Date.parse(invitation) > Date.now() ? "pending" : "missing";
  const title = t("SaaS agreement", "SaaS պայմանագիր", "Договор SaaS");
  const status = {
    accepted: t("Accepted", "Ընդունված է", "Принят"),
    incomplete: t("Incomplete record", "Թերի գրառում", "Неполная запись"),
    pending: t("Awaiting acceptance", "Սպասում է ընդունման", "Ожидает принятия"),
    expired: t("Invitation expired", "Հրավերի ժամկետը լրացել է", "Срок приглашения истёк"),
    missing: t("No acceptance on file", "Ընդունումը գրանցված չէ", "Нет записи о принятии")
  }[state];
  const timestamp = state === "accepted" && at && <time dateTime={at}>
    {new Date(at).toLocaleString(locale, compact ? {dateStyle:"medium"} : {dateStyle:"medium", timeStyle:"long"})}
  </time>;
  if (compact) return <span className="aw-agreement-line" data-state={state} data-i18n-skip>
    {t("Agreement", "Պայմանագիր", "Договор")} · {status}{timestamp && <> · v{version} · {timestamp}</>}
  </span>;

  const guidance = {
    pending: t("The company administrator must accept the agreement during activation.",
      "Ակտիվացման ընթացքում ընկերության ադմինիստրատորը պետք է ընդունի պայմանագիրը։",
      "Администратор компании должен принять договор при активации."),
    expired: t("The administrator needs a new activation invitation to accept the agreement.",
      "Պայմանագիրն ընդունելու համար ադմինիստրատորին անհրաժեշտ է ակտիվացման նոր հրավեր։",
      "Чтобы принять договор, администратору нужно новое приглашение для активации."),
    missing: t("Companies activated before online acceptance was introduced may have no record here.",
      "Մինչև առցանց ընդունման հնարավորության ներդրումն ակտիվացված ընկերությունների համար գրառումը կարող է բացակայել։",
      "У компаний, активированных до введения онлайн-принятия договора, запись может отсутствовать."),
    incomplete: t("The agreement version or acceptance date is missing or invalid.",
      "Պայմանագրի տարբերակը կամ ընդունման ամսաթիվը բացակայում է կամ սխալ է։",
      "Версия договора или дата принятия отсутствует или указана неверно."),
    accepted: null
  }[state];

  return <section className="aw-agreement" aria-label={title} data-state={state} data-i18n-skip>
    <div className="aw-agreement-title">
      <strong>{title}</strong>
      <span>{status}</span>
    </div>
    {timestamp ? <dl>
      <div><dt>{t("Version", "Տարբերակ", "Версия")}</dt><dd>v{version}</dd></div>
      <div><dt>{t("Accepted on", "Ընդունման ամսաթիվ", "Дата принятия")}</dt><dd>{timestamp}</dd></div>
      <div><dt>{t("Language", "Լեզու", "Язык")}</dt><dd>{language && languages[language] || "—"}</dd></div>
      <div><dt>{t("Administrator ID", "Ադմինիստրատորի ID", "ID администратора")}</dt><dd>{by ? "#" + by : "—"}</dd></div>
    </dl> : <div className="aw-agreement-info">{guidance}</div>}
  </section>;
}
