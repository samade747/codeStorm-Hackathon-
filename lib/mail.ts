import nodemailer, { type Transporter } from "nodemailer";
import type { DB } from "./db";
import { alertLink } from "./format";
import { translatorFor } from "./i18n";
import type { Lang } from "./i18n/translate";
import { siteUrl } from "./site";

/** Email is on when SMTP_URL is set. Without it the app still works, but only shows alerts on screen. */
export const mailOn = () => !!process.env.SMTP_URL;

let transport: Transporter | undefined;

export async function sendMail(to: string, lang: Lang, subject: string, text: string) {
  const t = translatorFor(lang);
  // A few shared connections, because mail providers refuse one for every message.
  transport ??= nodemailer.createTransport({ url: process.env.SMTP_URL, pool: true, maxConnections: 5 });
  await transport.sendMail({ from: process.env.MAIL_FROM || "Qatra <no-reply@localhost>", to, subject: t(subject), text: text.split("\n").map(t).join("\n") });
}

type Pending = { id: number; request_id: number | null; kind: string; body: string; email: string; lang: Lang };

/**
 * Emails alerts that have not been sent yet. Rows are claimed first, so two servers never
 * send the same one, and a failed send is released for up to three tries within a day.
 */
export async function deliverAlerts(db: DB) {
  if (!mailOn()) return;
  for (let batch = 0; batch < 10; batch++) {
    const rows = await db.query<Pending>(
      `update notifications n set mailed_at = now(), mail_tries = mail_tries + 1 from users u
       where u.id = n.user_id and n.id in (
         select n2.id from notifications n2 join users u2 on u2.id = n2.user_id
         where n2.mailed_at is null and n2.mail_tries < 3 and n2.created_at > now() - interval '1 day'
           and u2.email_confirmed_at is not null and u2.email_alerts
         order by n2.id limit 50 for update of n2 skip locked)
       returning n.id, n.request_id, n.kind, n.body, u.email, u.lang`,
    );
    if (!rows.length) return;
    await Promise.all(rows.map(async (n) => {
      // Only calls and reminders for donors are quoted. Other news can name a patient, so it stays behind the login.
      const call = n.kind === "call" || n.kind === "ask" || n.kind === "remind";
      const link = `${siteUrl()}${alertLink(n)}`;
      try {
        await sendMail(n.email, n.lang, call ? n.body : "You have news on Qatra",
          `${call ? n.body : "There is news about your account or one of your requests."}\n\nOpen it: ${link}\n\nTo stop these emails, turn them off on your profile: ${siteUrl()}/profile\n`);
      } catch (e) {
        console.error("Alert email failed:", (e as Error).message);
        await db.query(`update notifications set mailed_at = null where id = $1`, [n.id]);
      }
    }));
  }
}
