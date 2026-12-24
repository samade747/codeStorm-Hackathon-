# Qatra

Qatra connects hospitals, clinics, donors and patients in one web app, in any country. Families find donors through a hospital that vouches for the case, and patients book doctors and get queue tokens.

**Try the demo:** https://qatra-demo.vercel.app/demo follows one patient in five steps, then opens every feature. All of its people are invented.

**Live site:** https://qatra-orcin.vercel.app

**Contents:** [The problem](#the-problem) · [Pictures](#pictures) · [Features](#features) · [How it works](#how-it-works) · [Run it](#run-it-on-your-computer) · [Built with](#built-with) · [Put it online](#put-it-online) · [Security and privacy](#security-and-privacy) · [Status and limits](#status-and-limits)

## The problem

Urgent appeals for blood, medicine or money spread through chat groups. Nobody can tell which are real, already met or safe to answer, so donors travel for nothing and patients wait. Meanwhile, outpatients queue for hours without knowing when they will be seen.

Qatra answers this with three ideas:

- **The hospital is the referee.** No request is public until hospital staff confirm it, and only they can record a donation.
- **Matching follows medical rules.** Qatra checks blood group, component, city, age, weight and rest period before it alerts anyone.
- **One code closes the loop.** The donor shows a six-character code at the desk, and the family sees the result at once.

## Pictures

| | |
| --- | --- |
| ![Home page with what patients need now](docs/screens/home.png) | ![A donor's dashboard](docs/screens/donor.png) |
| ![Choosing a day and time with a doctor](docs/screens/book-a-doctor.png) | ![The hospital desk](docs/screens/hospital-desk.png) |
| ![Where a hospital sets up its doctors and OPD](docs/screens/doctors-and-opd.png) | ![The queue that staff run](docs/screens/queue.png) |

The people and hospitals in these pictures are invented.

## Features

Everyone has a login, a profile and a dashboard. Alerts appear on screen, and by email once mail is set up.

**Donors**
- Choose what to give: blood, platelets, plasma, money, medicine, equipment, tests and scans, bed rent, breast milk or time
- List what they have available on their profile, such as money, X-rays, an MRI scan for 2 people or the rent for 50 beds. The amount goes down as hospitals receive it
- See everything they gave, with certificates
- See only the patients they can safely help, and get an alert when one needs them
- Say when they will come, change it or withdraw, and get a reminder
- Show a code at the desk and get a certificate afterwards
- See when they can give blood again, and pause alerts
- Carry an organ donor card that records their wish to give after death

**Patients and families**
- Ask for help through the patient's hospital and follow it to the last donation
- See on their profile what each patient received
- Look through what donors have available, and ask for it through the hospital
- Share an open request on WhatsApp
- Find a doctor by name, speciality or city, and book a free time
- Move or cancel an appointment, and add it to a calendar
- Get an OPD token for a day and watch the queue from a phone

**Hospitals, clinics and blood banks**
- Confirm or reject requests, and alert more donors when needed
- Find donors who listed what a request needs, open their profile, and ask one with a press
- Receive donors by code and record what was given
- Track blood stock, use it for a request, and see stock at other hospitals in the country
- Add doctors with their hours, visit length, fee and what to bring
- Run each queue: call the next patient, add walk-ins, book for callers, book follow-ups, cancel a booking or a day
- Show token numbers, never names, on a waiting-room screen
- Ask donors for a patient straight from the queue
- Protect a login with a second step: a code from an authenticator app
- Give each worker their own login, see who did what, and download records

**Admins**
- Check each hospital's licence before it can act, and suspend one
- See accounts, activity and what is needed, and download reports

## How it works

### A donation

1. The family asks for what the patient needs and names the hospital.
2. The hospital confirms the case, or rejects it with a reason.
3. Suitable donors in the same city are alerted, best matches first and at most 200 at a time.
4. A donor accepts and gets a code. Their place is held, so that too many people do not travel.
5. Staff enter the code and record what was received.
6. The family is told. When the need is met, the remaining donors are told not to come.

Organs are different on purpose. A request for an organ stays private between the family and the hospital, and Qatra never looks for a living donor.

### A visit

| | Doctor | OPD |
| --- | --- | --- |
| The patient chooses | A day and a time | A day |
| They get | That time, which nobody else can take | The next token |
| The queue goes | In order of time | In order of token |
| Best for | Specialists and private clinics | Busy departments |

OPD means outpatient department. If a hospital cancels a day or changes a doctor's hours, the affected patients who have an account are told.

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

To see the site full of invented people instead, run `npm run demo`. The page `/demo` then lists every feature with a button that opens it as the right user. The demo uses its own database and never touches real data.

## Built with

| Part | Choice |
| --- | --- |
| Web app | Next.js 16, React 19 and TypeScript, with plain CSS |
| Database | Postgres. On your own computer, PGlite runs one inside the app |
| Email | Any SMTP provider, through Nodemailer |
| Login | Built in: scrypt password hashes and sessions kept on the server |
| Tests | The Node.js test runner, against a real in-memory Postgres |

Where things are:

| Path | What it holds |
| --- | --- |
| `lib/blood.ts` | Every medical rule: compatibility, age, weight, rest periods, ranking |
| `lib/kinds.ts` | The things people can give |
| `lib/service.ts` | Every action that changes data, with its permission checks |
| `lib/i18n/` | The Urdu text and how pages are translated |
| `lib/opd.ts` | Doctors, OPD departments, booking and the queue |
| `lib/offers.ts` | What donors have available, and the history on each profile |
| `lib/account.ts` | Email links, password reset, the first admin, account deletion |
| `lib/second-step.ts`, `lib/totp.ts` | The second login step |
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

Tables are created on the first visit, and a new version updates them by itself. Never set `DEMO_MODE` on a site for real people. To show the project online, deploy it a second time with its own empty database and `DEMO_MODE=1`.

## Rules it follows

- Donor age, weight and rest periods: WHO, [who can give blood](https://www.who.int/campaigns/world-blood-donor-day/who-can-give-blood) and [donor selection guidelines](https://stacks.cdc.gov/view/cdc/13727/cdc_13727_DS1.pdf). Plasma waits 4 weeks here; WHO allows 2.
- Platelet and plasma matching: adapted from the [Lifeblood compatibility chart](https://lifeblood.com.au/health-professionals/products/component-compatibility).
- Organs: [WHO guiding principles](https://tts.org/108-tts/about/tts-and-the-who/604-who-guiding-principles-on-human-cell-tissue-and-organ-transplantation).

National rules differ. The hospital always makes the final medical decision.

## Security and privacy

- The public never sees a patient's name, a note or a private phone number. A family sees a donor's first name only.
- What a patient received is seen only by the family and by the hospital that treated them.
- Emails never name a patient, a doctor or a department.
- Each hospital sees only its own patients and donors, and loses sight of them at once if it is suspended.
- Guesses at passwords and organ card codes are limited. Sessions, email links and backup codes are stored only as hashes.
- Two people can never take the same appointment or the last donor place.
- Donors and families can delete their account, which removes their personal details.

## Status and limits

The app is built and tested. It is ready for a pilot with one hospital once the list below is done.

- Matching is by city, not by distance.
- The interface, alerts and emails are in English and Urdu. What people type, such as a name or a note, stays as they typed it.
- The Urdu has not been checked by a professional translator. Have a native speaker who knows hospitals read it before patients rely on it.
- An admin checks licences by hand, and there is one admin account.
- The second login step for hospitals, staff and admins is optional, but the dashboard asks for it until it is on.
- Qatra keeps no medical records, prescriptions or bills.

## Before real patients use it

- Have a lawyer check the privacy notice and how health data is stored in each country you open in.
- Agree the matching rules in `lib/blood.ts` with the first hospital's blood bank.
- Turn on database backups with your provider, and test restoring one. Free plans often keep only a few hours of history.
- Turn on email. Without it nobody has to prove their address, so one person could book many places under false names.
- Decide how long to keep old requests and appointments. Alerts are deleted after one year; the rest is kept.
- Qatra does not take payments. A doctor's fee is shown, and the patient pays at the hospital.
- Alerts go by email and on screen. Text messages need a paid sending service.
