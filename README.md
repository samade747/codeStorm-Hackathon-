# Qatra

Qatra connects donors with hospital patients. Families ask for help, the hospital confirms the case, and suitable donors nearby are alerted. It covers blood, platelets, plasma, money, medicine, equipment, breast milk and volunteer time, in any country. Organ cases are kept private between the family and the hospital.

## Run it on your computer

You need Node.js 20.9 or newer. Copy `.env.example` to `.env.local` and set `ADMIN_EMAIL` and `ADMIN_PASSWORD`, then:

```bash
npm install
npm run dev
```

Open http://localhost:3000. The site starts empty and keeps its data in `.data/local`.

1. Sign up as a hospital, then log in as the admin and approve it.
2. Sign up as a donor and as a patient's family, in the same city.
3. As the family, ask for help. As the hospital, confirm it. As the donor, accept it.
4. As the hospital, add an OPD. As the family, find the hospital, book a day and get a token. Then call it from the OPD queue.

To see the site full of invented people instead, run `npm run demo`. It uses its own database and never touches real data.

## How it is built

One Next.js app with a Postgres database.

| Path | What it holds |
| --- | --- |
| `lib/blood.ts` | Every medical rule: compatibility, age, weight, rest periods, ranking |
| `lib/kinds.ts` | The things people can give |
| `lib/service.ts` | Every action that changes data, with its permission checks |
| `lib/opd.ts` | OPD departments, booking and the token queue |
| `lib/account.ts` | Email links, password reset, the first admin, account deletion |
| `lib/mail.ts` | Sending email, including alerts |
| `components/panels`, `lib/panel.ts` | The dashboard of each role, and its side menu |
| `lib/queries.ts` | What each page reads, including which fields are public |
| `lib/schema.ts` | Database tables, created on first start |
| `app/` | Pages, and `actions.ts`, which connects forms to the service |

```bash
npm test            # rules and workflows, against a real in-memory Postgres
npm run typecheck
npm run build
```

## Put it online

Import the repository into Vercel, or run `npm run build` and `npm start` on any Node.js server, with these settings:

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | Postgres connection string, for example from Neon. Required on Vercel. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The first admin, 12 characters or more. Ignored once an admin exists. |
| `SMTP_URL`, `MAIL_FROM` | Your mail provider. Turns on email confirmation, password reset and email alerts. |
| `APP_URL` | The public address. Not needed on Vercel. |

Reminders and closing of old requests run once a day. Vercel calls `/api/daily` by itself (see `vercel.json`); on another server, call it from a daily timer. Without a timer they run the next time anyone uses the site.

Tables are created on the first visit. Never set `DEMO_MODE` on a site for real people.

## Rules it follows

- Donor age, weight and rest periods: WHO, [who can give blood](https://www.who.int/campaigns/world-blood-donor-day/who-can-give-blood) and [donor selection guidelines](https://stacks.cdc.gov/view/cdc/13727/cdc_13727_DS1.pdf). Plasma waits 4 weeks here; WHO allows 2.
- Platelet and plasma matching: adapted from the [Lifeblood compatibility chart](https://lifeblood.com.au/health-professionals/products/component-compatibility).
- Organs: [WHO guiding principles](https://tts.org/108-tts/about/tts-and-the-who/604-who-guiding-principles-on-human-cell-tissue-and-organ-transplantation).

National rules differ. The hospital always makes the final medical decision.

## Before real patients use it

- Have a lawyer check the privacy notice and how health data is stored in each country you open in.
- Agree the matching rules in `lib/blood.ts` with the first hospital's blood bank.
- Turn on database backups with your provider, and test restoring one.
- Alerts go by email and on screen. Text messages need a paid sending service.
