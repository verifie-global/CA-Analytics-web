import React from "react";
import ReactDOM from "react-dom/client";
import { InvitationActivation } from "./InvitationActivation";
import "./invitations.css";
import { I18nProvider } from "./i18n";
import { PageLoader } from "./PageLoader";
import "./styles.css";
import "./administration.css";
import "./console.css";

const App = React.lazy(() => import("./App"));
const PublicSurvey = React.lazy(() => import("./PublicSurvey"));
const join = location.hash.match(/^#join=([A-Za-z0-9_-]{43})$/)?.[1];
const survey = location.hash.startsWith("#survey=") ? location.hash.slice(8) : null;
if (join || survey !== null) history.replaceState(null, "", location.pathname);

// Opening a second link on the same page can otherwise leave the old form mounted.
window.addEventListener("hashchange", () => {
  if (location.hash.startsWith("#survey=")) location.reload();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <React.Suspense fallback={<PageLoader fullScreen />}>
      {survey !== null ? <PublicSurvey token={survey} /> :
        <I18nProvider>{join ? <InvitationActivation token={join}/> : <App />}</I18nProvider>}
    </React.Suspense>
  </React.StrictMode>,
);
