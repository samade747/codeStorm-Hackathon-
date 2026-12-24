# Qatra

Qatra connects donors with hospital patients. Families ask for help, the hospital confirms the case, and suitable donors nearby are alerted. It covers blood, platelets, plasma, money, medicine, equipment, breast milk and volunteer time, in any country. Organ cases are kept private between the family and the hospital.

## Run it

You need Node.js 20.9 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no settings, the app uses a Postgres database that runs inside it, stored in `.data/`, and fills it with invented demo people. Delete `.data/` to start again.

The login page has one-click demo accounts. To log in by hand, use the password `demo1234`.

| Account | Role |
| --- | --- |
| `donor@qatra.example` | Donor, O+ |
| `giver@qatra.example` | Gives money, medicine, equipment and time |
| `patient@qatra.example` | Patient's family |
| `hospital@qatra.example` | Hospital desk |
| `admin@qatra.example` | Approves hospitals |

## Three-minute demo

Use two browser profiles, so that you can stay logged in as two people.

1. On the home page, pick a blood group. The list changes to the patients that donor can help.
2. As the **patient's family**, ask for one unit of O+ blood at Seaview Teaching Hospital.
3. As the **hospital**, open the request and confirm it. Donors are alerted.
4. As the **donor**, open the alert, accept it and show the code.
5. As the **hospital**, enter the code and record the donation. The family sees it, and the donor's rest period starts.

## How it is built

One Next.js app with a Postgres database.

| Path | What it holds |
| --- | --- |
| `lib/blood.ts` | Every medical rule: compatibility, age, weight, rest periods, ranking |
| `lib/kinds.ts` | The things people can give |
| `lib/service.ts` | Every action that changes data, with its permission checks |
| `lib/queries.ts` | What each page reads, including which fields are public |
| `lib/schema.ts` | Database tables, created on first start |
| `app/` | Pages, and `actions.ts`, which connects forms to the service |

```bash
npm test            # rules and workflows, against a real in-memory Postgres
npm run typecheck
npm run build
```

## Put it online

1. Create a Postgres database, for example on Neon, and copy its connection string.
2. Import the repository into Vercel and set `DATABASE_URL`. Tables are created on the first visit.
3. For a demo site, also set `DEMO_MODE=1`. An empty database fills itself with invented people, demo requests never go out of date, and the shared demo accounts cannot have their login changed.
4. For a real site, leave `DEMO_MODE` unset and create an admin:
   `DATABASE_URL=... ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin`

On a host other than Vercel, set `APP_URL` to the public address, so that shared links work.

## Rules it follows

- Donor age, weight and rest periods: WHO, [who can give blood](https://www.who.int/campaigns/world-blood-donor-day/who-can-give-blood) and [donor selection guidelines](https://stacks.cdc.gov/view/cdc/13727/cdc_13727_DS1.pdf). Plasma waits 4 weeks here; WHO allows 2.
- Platelet and plasma matching: adapted from the [Lifeblood compatibility chart](https://lifeblood.com.au/health-professionals/products/component-compatibility).
- Organs: [WHO guiding principles](https://tts.org/108-tts/about/tts-and-the-who/604-who-guiding-principles-on-human-cell-tissue-and-organ-transplantation).

National rules differ. The hospital always makes the final medical decision.

## Before real patients use it

- Alerts only appear inside the app. Text message or email alerts need a sending service.
- There is no email verification, password reset or audit log yet.
- Each hospital has one shared account.
- Health data needs a legal and security review in each country.
