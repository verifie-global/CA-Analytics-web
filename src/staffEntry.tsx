import { ChunkBoundary } from "./ChunkBoundary";
import React from "react";
import ReactDOM from "react-dom/client";
import { PageLoader } from "./PageLoader";
import "./styles.css";
import "./invitations.css";
import "./administration.css";
import "./console.css";

export function mountStaff(
  I18nProvider: typeof import("./i18n").I18nProvider,
  page: typeof import("./App") | typeof import("./InvitationActivation"),
  join?: string,
) {
  const screen = "InvitationActivation" in page
    ? <page.InvitationActivation token={join!} /> : <page.default />;
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <React.Suspense fallback={<PageLoader fullScreen />}>
        <I18nProvider>{join ? screen : <ChunkBoundary>{screen}</ChunkBoundary>}</I18nProvider>
      </React.Suspense>
    </React.StrictMode>,
  );
}
