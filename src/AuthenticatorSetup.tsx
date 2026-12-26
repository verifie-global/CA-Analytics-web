import { useMemo, useState } from "react";
import QRCode from "qrcode-terminal/vendor/QRCode/index.js";

type Translate = (en: string, hy: string, ru: string) => string;
export function enrollmentUri(key: string, userId: string, signin = false) {
  return "otpauth://totp/SatisfAI:" + (signin ? "Sign-in%20" : "Platform%20") + encodeURIComponent(userId) +
    "?secret=" + encodeURIComponent(key) + "&issuer=SatisfAI&algorithm=SHA1&digits=6&period=30";
}

// Render locally. Never send the shared key to a QR service or put the URI in a link or image URL.
export function AuthenticatorSetup({ secret, userId, t, signin = false }: {signin?: boolean; secret: string; userId: string; t: Translate}) {
  const [manual, setManual] = useState(false);
  const { size, path } = useMemo(() => {
    const qr = new QRCode(0, 0); // Automatic version, medium error correction
    qr.addData(enrollmentUri(secret, userId, signin));
    qr.make();
    const n = qr.getModuleCount();
    const cells: string[] = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
      if (qr.isDark(y,x)) cells.push("M" + (x+4) + " " + (y+4) + "h1v1h-1z");
    return { size:n+8, path:cells.join("") };
  }, [secret, userId, signin]);

  return <div className="pa-qr">
    <strong>Google Authenticator</strong>
    <p>{t("On your phone, tap +, then Scan a QR code. Scan below and enter the 6-digit code within 5 minutes.",
      "Հեռախոսում սեղմեք +, ապա ընտրեք QR կոդի սկանավորումը։ Սկանավորեք և մուտքագրեք 6-նիշ կոդը 5 րոպեի ընթացքում։",
      "Нажмите + на телефоне и выберите «Сканировать QR-код». Отсканируйте код и введите 6 цифр в течение 5 минут.")}</p>
    <svg role="img" aria-label="Google Authenticator QR" width={size*4} height={size*4}
      viewBox={"0 0 " + size + " " + size} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff"/><path fill="#000" d={path}/>
    </svg>
    <button type="button" aria-expanded={manual} onClick={() => setManual(v => !v)}>
      {manual ? t("Hide setup key","Թաքցնել բանալին","Скрыть ключ") : t("Can’t scan? Enter a setup key","Մուտքագրել բանալին ձեռքով","Ввести ключ вручную")}
    </button>
    {manual && <div>{t("Choose time-based and name the account SatisfAI.","Ընտրեք ժամանակի վրա հիմնված ռեժիմը և նշեք SatisfAI։","Выберите тип «По времени» и имя SatisfAI.")}<code>{secret}</code></div>}
    <small>{t("Keep this QR code and key private.","Մի փոխանցեք այս QR կոդը և բանալին։","Никому не передавайте QR-код и ключ.")}</small>
  </div>;
}
