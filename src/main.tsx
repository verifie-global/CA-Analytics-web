import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { InvitationActivation } from "./InvitationActivation";
import "./invitations.css";
const join = window.location.hash.match(/^#join=([A-Za-z0-9_-]{43})$/)?.[1];
if (join) history.replaceState(null,"",location.pathname);
import { I18nProvider } from "./i18n";
import "./styles.css";
import "./administration.css";
import "./console.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <I18nProvider>
      {join ? <InvitationActivation token={join}/> : <App />}
    </I18nProvider>
  </React.StrictMode>,
);
