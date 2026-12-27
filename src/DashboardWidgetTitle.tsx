const icons = {
  surveys: "M9 5H5v16h14V5h-4M9 3h6v4H9zM8 13l3 3 5-5",
  emerging: "M3 18l7-7 4 4 7-9m-7 0h7v7",
  anomalies: "M2 12h5l3-9 4 18 3-9h5",
  topics: "M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-6 4V5a2 2 0 0 1 2-2ZM7 8h10M7 13h6",
  coaching: "M2 9l10-5 10 5-10 5ZM6 11v6q6 5 12 0v-6M22 9v7"
};

type Props = { kind: keyof typeof icons; label: string };

export function DashboardWidgetTitle({ kind, label }: Props) {
  return (
    <h3 className="db-widget-title" data-widget={kind}>
      <span className="db-icon" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d={icons[kind]} />
        </svg>
      </span>
      {label}
    </h3>
  );
}
