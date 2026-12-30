import { handleStaffLoadError } from "./chunkRecovery";
import { openSurvey, validSurveyToken } from "./publicSurveyApi";

const join = location.hash.match(/^#join=([A-Za-z0-9_-]{43})$/)?.[1];
// /s is the landing page for short SMS links. Even an incomplete link
// should show the survey's unavailable state instead of the staff login.
const shortRoute = /^\/s\/?$/.test(location.pathname);
const survey = location.hash.startsWith("#survey=") ? location.hash.slice(8)
  : shortRoute ? location.hash.slice(1) : null;
if (join || survey !== null) history.replaceState(null, "", location.pathname);

// Opening a second link on the same page can otherwise leave the old form mounted.
window.addEventListener("hashchange", () => {
  if ((shortRoute && location.hash) || location.hash.startsWith("#survey=") || /^#(join|accept-company)=[A-Za-z0-9_-]{43}$/.test(location.hash)) {
    location.reload();
  }
});

if (survey !== null) {
  // Fetch the publication alongside React and the form, before any components mount.
  const initial = validSurveyToken(survey) ? openSurvey(survey) : undefined;
  // A network error can arrive before the UI chunk. It handles the original rejection.
  void initial?.catch(() => {});
  void import("./surveyEntry").then(({ mountSurvey }) => mountSurvey(survey, initial));
} else {
  void Promise.all([import("./staffEntry"), import("./i18n"),
    join ? import("./InvitationActivation") : import("./App")])
    .then(([{ mountStaff }, { I18nProvider }, page]) => mountStaff(I18nProvider, page, join), join ? undefined : handleStaffLoadError);
}
