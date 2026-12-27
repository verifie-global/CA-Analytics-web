import React from "react";
import ReactDOM from "react-dom/client";
import "./surveyBase.css";
import PublicSurvey from "./PublicSurvey";
import { recordSurveyOpen, type SurveySnapshot } from "./publicSurveyApi";

export function mountSurvey(token: string, initial?: Promise<SurveySnapshot>) {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <PublicSurvey token={token} initial={initial} onOpened={recordSurveyOpen} />
    </React.StrictMode>,
  );
}
