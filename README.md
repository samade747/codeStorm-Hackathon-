# Qatra

Qatra connects hospitals, clinics, donors and patients in one web app, in any country.

- **Donations:** a family asks for help, the hospital confirms the case, and suitable donors nearby are alerted. It covers blood, platelets, plasma, money, medicine, equipment, breast milk and volunteer time.
- **Visits:** patients book a time with a doctor, or get a token for a hospital's outpatient department (OPD).

Organ cases stay private between the family and the hospital.

| | |
| --- | --- |
| ![Home page with what patients need now](docs/screens/home.png) | ![A donor's dashboard](docs/screens/donor.png) |
| ![Choosing a day and time with a doctor](docs/screens/book-a-doctor.png) | ![The hospital desk](docs/screens/hospital-desk.png) |
| ![The queue that staff run](docs/screens/queue.png) | ![The waiting-room screen, with token numbers only](docs/screens/waiting-room.png) |

The people and hospitals in these pictures are invented.

## What each person can do

| Who | What they can do |
| --- | --- |
| **Donor** | See only the patients they can safely help, say when they will come, show a code at the desk, get a certificate, see when they can give again, and carry an organ donor card |
| **Patient or family** | Ask for help and follow it to the last donation. Find a doctor, book a time, move or cancel it, and add it to a calendar. Get an OPD token and watch the queue |
| **Hospital, clinic or blood bank** | Confirm requests, receive donors by code, track blood stock and see stock at other hospitals. Add doctors and OPDs, run the queue, add walk-ins, book for callers, book follow-ups, and cancel a day. Give staff their own logins and download records |
| **Admin** | Check each hospital's licence before it can act, suspend one, and see accounts and activity |

Everyone has a login, a profile and a dashboard. Alerts appear on screen, and by email once mail is set up.

### Two ways to book a visit

| | Doctor | OPD |
| --- | --- | --- |
| The patient chooses | A day and a time | A day |
| They get | That time, which nobody else can take | The next token |
| The queue goes | In order of time | In order of token |
| Best for | Specialists and private clinics | Busy departments |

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
4. As the hospital, open Doctors and OPD and add a doctor. As the family, open Find a doctor and book a time.
5. As the hospital, add an OPD. As the family, find the hospital and get a token. Then call it from the queue.

To see the site full of invented people instead, run `npm run demo`. The login page then has a button for each type of user. The demo uses its own database and never touches real data.

## How it is built

One Next.js app with a Postgres database.

| Path | What it holds |
| --- | --- |
| `lib/blood.ts` | Every medical rule: compatibility, age, weight, rest periods, ranking |
| `lib/kinds.ts` | The things people can give |
| `lib/service.ts` | Every action that changes data, with its permission checks |
| `lib/opd.ts` | Doctors, OPD departments, booking and the queue |
| `lib/account.ts` | Email links, password reset, the first admin, account deletion |
| `lib/mail.ts` | Sending email, including alerts |
| `lib/daily.ts` | Reminders, and closing old requests |
| `components/panels`, `lib/panel.ts` | The dashboard of each role, and its side menu |
| `lib/queries.ts` | What each page reads, including which fields are public |
| `lib/schema.ts` | Database tables, created on first start |
| `app/` | Pages, and `actions.ts`, which connects forms to the service |

```bash
npm test            # rules and workflows, against a real in-memory Postgres
npm run typecheck
npm run build
```

GitHub runs the same checks on every push (`.github/workflows/check.yml`).

## Put it online

Import the repository into Vercel, or run `npm run build` and `npm start` on any Node.js server, with these settings:

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | Postgres connection string, for example from Neon. Required on Vercel. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The first admin, 12 characters or more. Ignored once an admin exists. |
| `SMTP_URL`, `MAIL_FROM` | Your mail provider. Turns on email confirmation, password reset and email alerts. |
| `APP_URL` | The public address. Not needed on Vercel. |

Reminders and closing of old requests run once a day. Vercel calls `/api/daily` by itself (see `vercel.json`); on another server, call it from a daily timer. Without a timer they run the next time anyone uses the site.

Point an uptime monitor at `/api/health`. It answers 503 when the database cannot be reached.

Tables are created on the first visit, and a new version updates them by itself. Never set `DEMO_MODE` on a site for real people.

## Rules it follows

- Donor age, weight and rest periods: WHO, [who can give blood](https://www.who.int/campaigns/world-blood-donor-day/who-can-give-blood) and [donor selection guidelines](https://stacks.cdc.gov/view/cdc/13727/cdc_13727_DS1.pdf). Plasma waits 4 weeks here; WHO allows 2.
- Platelet and plasma matching: adapted from the [Lifeblood compatibility chart](https://lifeblood.com.au/health-professionals/products/component-compatibility).
- Organs: [WHO guiding principles](https://tts.org/108-tts/about/tts-and-the-who/604-who-guiding-principles-on-human-cell-tissue-and-organ-transplantation).

National rules differ. The hospital always makes the final medical decision.

## Before real patients use it

- Have a lawyer check the privacy notice and how health data is stored in each country you open in.
- Agree the matching rules in `lib/blood.ts` with the first hospital's blood bank.
- Turn on database backups with your provider, and test restoring one. Free plans often keep only a few hours of history.
- Turn on email. Without it nobody has to prove their address, so one person could book many places under false names.
- Decide how long to keep old requests and appointments. Alerts are deleted after one year; the rest is kept.
- Qatra does not take payments. A doctor's fee is shown, and the patient pays at the hospital.
- Alerts go by email and on screen. Text messages need a paid sending service.
