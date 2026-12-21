import {
  DEFAULT_QA_SCORE_MAXIMUM,
  formatQaNotApplicableReason,
  formatQaScore,
  isQaNotApplicable,
} from "./qaDisplay";
import { useI18n } from "./i18n";

type QaScoreBadgeProps = {
  score?: number | null;
  earnedPoints?: number | null;
  possiblePoints?: number | null;
  isApplicable?: boolean | null;
  status?: string | null;
  notApplicableReason?: string | null;
  maximumScore?: number;
  compact?: boolean;
};

const getQaScoreTone = (
  score?: number | null,
  maximumScore = DEFAULT_QA_SCORE_MAXIMUM,
) => {
  if (score == null) return "muted";
  const ratio = maximumScore > 0 ? score / maximumScore : 0;
  if (ratio >= 0.85) return "good";
  if (ratio >= 0.65) return "medium";
  return "low";
};

export function QaScoreBadge({
  score,
  earnedPoints,
  possiblePoints,
  isApplicable,
  status,
  notApplicableReason,
  maximumScore = DEFAULT_QA_SCORE_MAXIMUM,
  compact = false,
}: QaScoreBadgeProps) {
  const { t } = useI18n();
  if (isQaNotApplicable({ isApplicable, status })) {
    const reason = formatQaNotApplicableReason(notApplicableReason);

    return (
      <span
        className={`qa-badge qa-badge-muted qa-badge-not-applicable ${compact ? "qa-badge-compact" : ""}`}
        title={reason ? t("Reason: {{reason}}", { reason }) : t("QA not applicable")}
      >
        <strong>{compact ? "Not applicable" : "QA not applicable"}</strong>
        {reason && !compact ? <small data-i18n-skip>{reason}</small> : null}
      </span>
    );
  }

  const normalizedStatus = status?.trim().toLowerCase();
  if (normalizedStatus === "all_not_applicable") {
    return (
      <span
        className={`qa-badge qa-badge-muted qa-badge-not-applicable ${compact ? "qa-badge-compact" : ""}`}
        title={t("No QA questions applied to this call.")}
      >
        <strong>N/A</strong>
      </span>
    );
  }

  if (normalizedStatus === "pending") {
    return (
      <span className={`qa-badge qa-badge-muted ${compact ? "qa-badge-compact" : ""}`}>
        <strong>Pending QA recalculation</strong>
      </span>
    );
  }

  if (score == null) {
    const incomplete = normalizedStatus === "incomplete";
    // Keep the saved denominator, including the weights of wholly N/A sections.
    if (incomplete && earnedPoints != null && Number.isFinite(earnedPoints) &&
        possiblePoints != null && Number.isFinite(possiblePoints) && possiblePoints > 0) {
      return (
        <span
          className={`qa-badge qa-badge-muted ${compact ? "qa-badge-compact" : ""}`}
          title={t("Partial QA points. Some sections have no applicable questions.")}
        >
          <strong>{formatQaScore(earnedPoints, possiblePoints)}</strong>
        </span>
      );
    }
    return (
      <span className="qa-badge qa-badge-muted">
        {incomplete ? t("Incomplete") : t("Not scored")}
      </span>
    );
  }

  const tone = getQaScoreTone(score, maximumScore);

  return (
    <span className={`qa-badge qa-badge-${tone} ${compact ? "qa-badge-compact" : ""}`}>
      <strong>{formatQaScore(score, maximumScore)}</strong>
    </span>
  );
}
