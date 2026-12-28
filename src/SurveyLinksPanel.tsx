import { useState } from "react";
import { useI18n } from "./i18n";
import { designerMessages } from "./designerMessages";
import { collectionMessages } from "./surveyCollectionMessages";
import { surveyMessages } from "./surveyMessages";
import { compactSurveyToken, publicSurveyApiOrigin } from "./publicSurveyApi";
import { CollectionData, SurveyTime } from "./SurveyCollectionData";
import { canRevokeLink, type CollectionApi, type IssuedLink } from "./surveyCollectionApi";

type Props = {
  api: CollectionApi; baseUrl: string; editable: boolean; review: boolean; empty: boolean;
  issued?: IssuedLink; revision: number;
  onDenied: (status: number) => void; issue: (days: number) => void; hide: () => void;
  revoke: (id: string) => void; languages: () => void; viewAll: () => void;
};

// A custom installation must never give a private invitation to a different host.
export function privateSurveyUrl(token: string, site = window.location.origin, api = publicSurveyApiOrigin) {
  if (!compactSurveyToken(token)) return site + "/#survey=" + token;
  const hosted = site === "https://ca-analytics.satisfai.cx" && api === "https://ca.satisfai.cx";
  // Only the hosted API strips the invitation path before request logging.
  return hosted ? api + "/s/" + token : site + "/s#" + token;
}

export function PrivateLink({ issued, hide }: { issued: IssuedLink; hide: () => void }) {
  const t = collectionMessages(useI18n().locale);
  const [state, setState] = useState<"copied" | "manual">();
  const url = privateSurveyUrl(issued.token);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("manual");
    }
  }
  return <div className="sc-stack sc-private">
    <label>{issued.link.id.slice(0, 8)} · {t("oneTime")}
      <input type="text" readOnly autoComplete="off" spellCheck={false} value={url} onFocus={e => e.target.select()} />
    </label>
    <div className="sv-actions">
      <button className="small-button" onClick={copy}>{t("copy")}</button>
      <button className="small-button secondary-button" onClick={hide}>{t("hide")}</button>
      <span role="status">{state && t(state)}</span>
    </div>
  </div>;
}

export function SurveyLinksPanel(props: Props) {
  const { locale } = useI18n();
  const t = collectionMessages(locale);
  const common = surveyMessages(locale);
  const designer = designerMessages(locale);
  const [refresh, reload] = useState(0);
  const [days, setDays] = useState("7");
  const valid = Number.isInteger(+days) && +days >= 1 && +days <= 90;
  const matching = publicSurveyApiOrigin && props.baseUrl.trim().replace(/\/+$/, "") === publicSurveyApiOrigin;
  return <>
    {props.issued && <PrivateLink key={props.issued.link.id} issued={props.issued} hide={props.hide} />}
    {props.editable && (props.empty ? <p>{designer("empty")}</p> : props.review ?
      <div className="sv-actions">
        <button className="secondary-button small-button" onClick={props.languages}>{t("review")}</button>
      </div> : !matching ? <div role="alert">{t("mismatch")}</div> : <>
        <p>{t("linkHelp")}</p>
        {!props.issued && <form className="sv-actions sc-create" onSubmit={event => {
          event.preventDefault();
          if (valid) props.issue(+days);
        }}>
          <label>{t("lifetime")}
            <input type="number" min="1" max="90" required value={days} onChange={event => setDays(event.target.value)} />
          </label>
          <button type="submit" className="small-button" disabled={!valid}>{t("create")}</button>
        </form>}
      </>)}
    <div className="sc-row">
      <h3>{t("history")}</h3>
      <div className="sv-actions">
        <button className="secondary-button small-button" onClick={() => reload(refresh + 1)}>{common("refresh")}</button>
        <button className="small-button" onClick={props.viewAll}>{t("viewAllLinks")}</button>
      </div>
    </div>
    <CollectionData key={`${props.revision}-${refresh}`}
      load={signal => props.api.links(signal)} onDenied={props.onDenied}>
      {data => <>
        {!data.total && <p className="sv-empty">{t("none")}</p>}
        {!!data.total && <ul className="sc-links">
          {data.items.slice(0, 10).map(link => <li key={link.id}>
            <div>
              <strong>{link.id.slice(0, 8)} · v{link.version}</strong>
              <span className="sc-badge" data-status={link.status}>{t(link.status)}</span>
            </div>
            <div><small>{common("created")}</small><SurveyTime value={link.createdAt} /></div>
            <div>
              <small>{t(link.submittedAt ? "submitted" : "expires")}</small>
              <SurveyTime value={link.submittedAt ?? link.expiresAt} />
            </div>
            {props.editable && canRevokeLink(link) && <button className="secondary-button small-button"
              aria-label={t("revoke") + " " + link.id.slice(0, 8)}
              onClick={() => props.revoke(link.id)}>{t("revoke")}</button>}
          </li>)}
        </ul>}
      </>}
    </CollectionData>
  </>;
}
