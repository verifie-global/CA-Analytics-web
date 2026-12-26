import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "./i18n";
import { TextConnectorPocPage } from "./TextConnectorPocPage";
import type { AppSettings } from "./types";
import { VoiceConnectorsPage } from "./VoiceConnectorsPage";

const channels = [
  { route: "voice-connectors", label: "Voice", icon: "M4 9v6M8 6v12M12 3v18M16 7v10M20 10v4", Page: VoiceConnectorsPage },
  { route: "text-connector-poc", label: "Text", icon: "M4 5h16v10H9l-5 4V5Zm4 4h8M8 12h5", Page: TextConnectorPocPage },
] as const;

type Channel = typeof channels[number]["route"];

type Props = {
  active: Channel;
  voice: boolean;
  text: boolean;
  settings: AppSettings;
  onSelect: (route: Channel) => void;
  onUnauthorized: () => void;
};

// Load a channel on first use, then keep its drafts and pending operations across tab changes.
function ChannelPanel({ route, active, children }: { route: Channel; active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active);
  useEffect(() => {
    if (active) setVisited(true);
  }, [active]);

  return (
    <div role="tabpanel" id={`panel-${route}`} aria-labelledby={`tab-${route}`} hidden={!active} tabIndex={0}>
      {active || visited ? children : null}
    </div>
  );
}

export function ConnectorsPage({ active, voice, text, settings, onSelect, onUnauthorized }: Props) {
  const { t } = useI18n();
  const tabs = channels.filter(({ route }) => route === "voice-connectors" ? voice : text);

  return (
    <section className="management-workspace">
      <header className="section-heading"><h1 id="connectors-title">{t("Connectors")}</h1></header>
      <div className="management-tabs" role="tablist" aria-labelledby="connectors-title" data-i18n-skip>
        {tabs.map(({ route, label, icon }, index) => (
          <button
            key={route}
            type="button"
            id={`tab-${route}`}
            role="tab"
            aria-controls={`panel-${route}`}
            aria-selected={active === route}
            tabIndex={active === route ? 0 : -1}
            onClick={() => { if (active !== route) onSelect(route); }}
            onKeyDown={event => {
              let next: number;
              switch (event.key) {
                case "Home": next = 0; break;
                case "End": next = tabs.length - 1; break;
                case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break;
                case "ArrowRight": next = (index + 1) % tabs.length; break;
                default: return;
              }
              event.preventDefault();
              const target = tabs[next].route;
              if (target !== active) onSelect(target);
              document.getElementById(`tab-${target}`)?.focus();
            }}
          >
            <svg viewBox="0 0 24 24" className="nav-icon" aria-hidden="true" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={icon} />
            </svg>
            {t(label)}
          </button>
        ))}
      </div>
      {tabs.map(({ route, Page }) => (
        <ChannelPanel key={route} route={route} active={active === route}>
          <Page settings={settings} onUnauthorized={onUnauthorized} />
        </ChannelPanel>
      ))}
    </section>
  );
}
