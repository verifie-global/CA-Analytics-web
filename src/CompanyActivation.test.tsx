// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InvitationPage } from "./CompanyActivation";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(locale: string, count = 16) {
  const submissions: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.endsWith("/invitations/preview")) return Response.json({
      companyName:"Demo", locale, agreementRequired:true, agreementVersion:"2.0", contractVersion:1,
      partner:"ucom", plan:"Ucom Call Analytics Trial", services:["analytics"], timeZone:"Asia/Yerevan",
      trialDays:14, audioMinutes:100, expiresAt:"2035-01-01T00:00:00Z"
    });
    if (url.includes("/agreement/2.0/")) {
      const language = url.split("/").at(-1);
      return Response.json({
        version:"2.0", language, effectiveDate:"2027-01-01", title:"Public Offer " + language, acceptance:"Accept for Demo",
        sections:Array.from({length:count}, (_,i) => ({heading:"Section " + i, paragraphs:["Terms " + i]}))
      });
    }
    if (!url.endsWith("/accept-invitation")) throw Error("Unexpected endpoint");
    const body = JSON.parse(String(init.body));
    submissions.push(body);
    return Response.json({companyId:10, email:"admin@example.test", agreementVersion:"2.0",
      agreementAcceptedAt:"2027-01-01T09:00:00Z", agreementLanguage:body.agreementLanguage,
      receiptId:"activation-10-12", agreementDigest:"test-digest"});
  });
  const app = render(<InvitationPage token="fake-token" baseUrl="https://example.test"/>);
  const field = (name:string) => app.container.querySelector<HTMLInputElement>('input[name="' + name + '"]')!;
  const enter = (name:string, value:string) => fireEvent.change(field(name), {target:{value}});
  return { submissions, enter, field, app };
}

it.each(["en","hy","ru"])("submits only an explicit v2 acceptance with representative details (%s)", async locale => {
  const {submissions,enter,field,app} = setup(locale);
  await screen.findByText("Terms 15");
  expect(app.container.querySelectorAll("h3")).toHaveLength(16);
  const consent = field("agreementAccepted");
  const submit = app.container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  fireEvent.click(consent);
  fireEvent.submit(submit.form!);
  expect(submissions).toHaveLength(0);
  enter("fullName","Test Administrator");
  enter("position","Director");
  enter("taxId","00123456");
  enter("authority","Board resolution");
  enter("password","a-test-password-123");
  enter("confirm","a-test-password-123");
  expect(consent.checked).toBe(false);
  fireEvent.click(consent);
  enter("authority","Charter");
  expect(submit.disabled).toBe(true);
  fireEvent.click(consent);
  fireEvent.click(submit);
  await screen.findByText(/activation-10-12/);
  expect(submissions).toEqual([expect.objectContaining({agreementVersion:"2.0",agreementLanguage:locale,
    agreementAccepted:true,companyName:"Demo",contractVersion:1,taxId:"00123456",position:"Director",authority:"Charter"})]);
  expect(app.container.textContent).toContain("SHA-256 test-digest");
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("rejects a v2 document with a missing annex", async () => {
  const {submissions} = setup("en",15);
  await screen.findByRole("alert");
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", {name:"Start free trial"}).disabled).toBe(true);
  expect(submissions).toHaveLength(0);
});
