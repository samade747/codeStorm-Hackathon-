import { getSay } from "@/lib/i18n/server";
import { secondStepAction } from "@/app/actions";
import { ActionForm } from "./ActionForm";
import { Field } from "./fields";

/** One form for every stage, so that the backup codes stay on the screen after the last one. */
export async function SecondStep({ on, qr, secret, codesLeft }: { on: boolean; qr?: string; secret?: string; codesLeft?: number }) {
  const tr = await getSay();
  return tr(
    <section className="panel" id="second-step">
      <h2>Second login step</h2>
      <ActionForm action={secondStepAction} className="stack">
        {on ? (
          <>
            <p><strong>On.</strong> After your password, we ask for a code from your phone. You have {codesLeft} backup codes left.</p>
            <Field key="password" label="Current password" name="current_password" type="password" autoComplete="current-password" hint="Needed to turn it off" />
            <button className="btn btn-ghost" name="do" value="stop">Turn off</button>
          </>
        ) : secret ? (
          <>
            <p>Scan this with an authenticator app, such as Google Authenticator or Microsoft Authenticator. Then type the code it shows.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR code for your authenticator app" width={200} height={200} className="qr" />
            <p className="muted">Cannot scan it? Type this key into the app: <strong className="secret">{secret.match(/.{4}/g)!.join(" ")}</strong></p>
            <Field key="code" label="Code from the app" name="code" className="code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={8} />
            <button className="btn" name="do" value="confirm">Turn on</button>
          </>
        ) : (
          <>
            <p>Protects patients&apos; details even if someone learns your password. You need a phone with an authenticator app.</p>
            <button className="btn" name="do" value="start">Set it up</button>
          </>
        )}
      </ActionForm>
    </section>
  );
}
