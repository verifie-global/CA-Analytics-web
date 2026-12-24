import { useEffect, useState, type KeyboardEvent } from "react";
import { useI18n } from "./i18n";
import { chatText } from "./studioChatMessages";
import { mockActions, type PhoneCall, type PhoneEvent } from "./studioPhoneApi";
import { phoneText } from "./studioPhoneMessages";

const paths = {
  phone: "M6 3H4a2 2 0 0 0-2 2c1 9 8 16 17 17a2 2 0 0 0 2-2v-3l-5-2-2 2a18 18 0 0 1-7-7l2-2-2-5Z",
  back: "M20 12H4m7-7-7 7 7 7",
  inbound: "M20 4 5 19M5 6v13h13",
  outbound: "M5 19 20 4M7 4h13v13",
  transfer: "M2 6h15l-3-3m3 3-3 3M22 18H7l3 3m-3-3 3-3",
  hangup: "M2 14v-2c3-6 17-6 20 0v2q0 2-2 2l-4-1v-3q-4-1-8 0v3l-4 1q-2 0-2-2Z",
};

export function PhoneIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

export function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

function Clock({ call, received }: { call: PhoneCall; received: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(timer);
  }, []);
  // Timer ticks are visual only. Keep the server durations for the final report.
  const ticks = Math.min(call.remainingMs, Math.max(0, now - received));
  return <span className="sp-clock" role="timer">{duration((call.state === "ringing" ? call.ringMs : call.talkMs) + ticks)}</span>;
}

type Controls = { busy: boolean; send: (event: PhoneEvent) => void };

function Keypad({ busy, send, confirm, stopVoice }: Controls & { confirm: boolean; stopVoice: () => void }) {
  const { locale } = useI18n();
  const t = phoneText(locale);
  const c = chatText(locale);
  const [digits, setDigits] = useState("");
  function press(key: string) {
    if (busy) return;
    if (confirm) {
      if (key === "1" || key === "2") send({ kind: "dtmf", value: key });
      return;
    }
    stopVoice();
    if (key === "*" || key === "#") {
      if (key === "#" && digits) send({ kind: "dtmf", value: digits });
      setDigits("");
    } else if (/^\d$/.test(key) && digits.length < 24) {
      setDigits(prev => (prev + key).slice(0, 24));
    }
  }
  function onKey(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey || !/^[*#0-9]$/.test(event.key)) return;
    event.preventDefault();
    if (!event.repeat) press(event.key);
  }
  return <div className="sp-pad" role="group" aria-label={t("keypad")} onKeyDown={onKey}>
    <small>{t(confirm ? "confirm" : "digits")}</small>
    {confirm ? <div className="sp-confirm">
      <button className="as-primary" disabled={busy} onClick={() => press("1")}>1 · {c("accepted")}</button>
      <button disabled={busy} onClick={() => press("2")}>2 · {c("declined")}</button>
    </div> : <>
      <div className="sp-buffer" aria-live="polite">
        <span aria-hidden="true">{"•".repeat(digits.length)}</span><small>{digits.length} / 24</small>
      </div>
      <div className="sp-keys">
        {Array.from("123456789*0#", key => {
          const action = key === "*" ? t("clear") : key === "#" ? t("sendKeys") : undefined;
          return <button type="button" key={key} aria-label={action ? key + " · " + action : key}
            title={action} disabled={busy || (action ? !digits : digits.length >= 24)}
            onClick={() => press(key)}>{key}</button>;
        })}
      </div>
    </>}
  </div>;
}

type Props = Controls & {
  call: PhoneCall; received: number; stopVoice: () => void; hangup: () => void; ending: boolean;
  conversation: boolean;
};

export function PhonePanel({ call, received, busy, send, stopVoice, hangup, ending, conversation }: Props) {
  const { locale } = useI18n();
  const t = phoneText(locale);
  const c = chatText(locale);
  const actions = call.reply?.actions ?? [];
  const mocks = mockActions.filter(key => actions.includes(key));
  return <aside className="sc-card sp-panel" aria-label={t("mode")}>
    <div className="sp-display" data-state={call.state}>
      <span className="sp-direction"><PhoneIcon name={call.direction} />{t(call.direction)}</span>
      <strong role="status">{t(call.state)}</strong>
      <Clock received={received} call={call} />
    </div>
    <div className="sp-buttons">
      {call.state === "ringing" && <>
        <button className="sp-answer" disabled={busy} onClick={() => send({ kind: "answer" })}>
          <PhoneIcon name="phone" />{t("answer")}
        </button>
        <div className="sp-confirm">
          <button disabled={busy} onClick={() => send({ kind: "busy" })}>{t("busy")}</button>
          <button disabled={busy} onClick={() => send({ kind: "noAnswer" })}>{t("noAnswer")}</button>
        </div>
      </>}
      {call.state === "transferring" && <>
        <small>{t("transferHint")}</small>
        <button className="as-primary" disabled={busy} onClick={() => send({ kind: "transferred" })}>{c("transferred")}</button>
        <button disabled={busy} onClick={() => send({ kind: "unavailable" })}>{c("unavailable")}</button>
      </>}
      {call.state === "connected" && <>
        {!conversation && (mocks.length > 0 ? mocks.map(value => <button key={value} type="button" disabled={busy}
          onClick={() => send({ kind: "action", value })}>{c(value)}</button>) :
          <Keypad key={call.sequence} confirm={actions.includes("accepted") && actions.includes("declined")}
            send={send} busy={busy} stopVoice={stopVoice} />)}
        <button disabled={busy} onClick={() => send({ kind: "transfer" })}>
          <PhoneIcon name="transfer" />{t("transfer")}
        </button>
      </>}
      <button className="sp-end" disabled={ending} onClick={hangup}><PhoneIcon name="hangup" />{t("hangup")}</button>
    </div>
  </aside>;
}
