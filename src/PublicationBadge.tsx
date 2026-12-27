import { useI18n } from "./i18n";
import { surveyMessages } from "./surveyMessages";
import type { Survey } from "./surveysApi";
import "./surveyPublication.css";

export function PublicationBadge({ survey }: { survey: Survey }) {
  const { locale } = useI18n();
  const t = surveyMessages(locale);
  // During a rolling upgrade the old "draft" lifecycle alone cannot tell us
  // whether the survey has already been published.
  const status = survey.status === "archived" ? "archived" : survey.publicationStatus;
  if (!status) return <span>—</span>;
  const versions = [t("savedVersion") + " v" + survey.version];
  if (survey.publishedVersion != null) versions.push(t("publishedVersion") + " v" + survey.publishedVersion);
  return <span className="sv-publication" data-publication={status} title={versions.join(" · ")}>
    {t(status)}
  </span>;
}
