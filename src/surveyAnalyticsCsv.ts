import type { AnalyticsMetrics, SurveyAnalytics } from "./surveyAnalyticsApi";

// Stable column names and ISO dates let analysts combine files from different interface languages.
// Protect user-authored names when the file is opened in a spreadsheet. Numeric negatives stay numeric.
function cell(value: string | number | null) {
  if (value == null) return "";
  if (typeof value === "number") return String(value);
  const clean = value.replace(/[\r\n\t]/g, " ");
  const safe = /^[\s\u200B-\u200F]*[=+@\-＝＋＠－]/u.test(clean) ? "'" + clean : clean;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function surveyAnalyticsCsv(data: SurveyAnalytics) {
  const options = new Map(data.options.map(o => [o.id, o.name]));
  const rows: (string | number | null)[][] = [
    ["group", "from_utc", "to_utc", "survey", "version", "channel", "links_issued", "responses",
      "response_rate_pct", "nps", "csat_pct", "ces_of_7", "friendliness_of_5"],
  ];
  const row = (group: string, from: string, to: string, metrics: AnalyticsMetrics,
    id = data.surveyId, channel = data.channel) => {
    rows.push([group, from, to, id ? options.get(id) ?? id : "", data.version, channel, metrics.issued,
      metrics.submitted, metrics.responseRate, metrics.nps, metrics.csat, metrics.ces, metrics.friendliness]);
  };
  row("current", data.from, data.to, data.current);
  row("previous", data.previousFrom, data.previousTo, data.previous);
  data.trend.forEach(p => row("trend", p.from, p.to, p.metrics));
  data.surveys.forEach(s => row("survey", data.from, data.to, s.metrics, s.key));
  data.channels?.forEach(c => row("channel", data.from, data.to, c.metrics, data.surveyId, c.key));
  return "\uFEFF" + rows.map(values => values.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function downloadSurveyAnalytics(data: SurveyAnalytics) {
  const blob = new Blob([surveyAnalyticsCsv(data)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "surveys-" + data.from + "-" + data.to + ".csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
