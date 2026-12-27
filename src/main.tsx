import React from "react";
import ReactDOM from "react-dom/client";
import { PageLoader } from "./PageLoader";
import "./styles.css";
import "./invitations.css";
import "./administration.css";
import "./console.css";

const join = location.hash.match(/^#join=([A-Za-z0-9_-]{43})$/)?.[1];
const survey = location.hash.startsWith("#survey=") ? location.hash.slice(8) : null;
if (join || survey !== null) history.replaceState(null, "", location.pathname);

// Load staff localization and the selected staff screen together, only on staff links.
const Staff = React.lazy(async () => {
  const [{ I18nProvider }, screen] = await Promise.all([
    import("./i18n"),
    join ? import("./InvitationActivation").then(({ InvitationActivation }) => <InvitationActivation token={join} />)
      : import("./App").then(({ default: App }) => <App />),
  ]);
  return { default: () => <I18nProvider>{screen}</I18nProvider> };
});
const PublicSurvey = React.lazy(() => import("./PublicSurvey"));

// Opening a second link on the same page can otherwise leave the old form mounted.
window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#survey=")) location.reload();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <React.Suspense fallback={survey === null ? <PageLoader fullScreen /> : null}>
      {survey !== null ? <PublicSurvey token={survey} /> : <Staff />}
    </React.Suspense>
  </React.StrictMode>,
);
