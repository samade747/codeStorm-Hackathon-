export const SCHEMA = `
create table if not exists users (
  id serial primary key,
  role text not null check (role in ('donor','requester','hospital','admin')),
  name text not null,
  email text not null unique,
  phone text not null,
  country text not null, -- ISO 3166 code
  city text not null,
  password_hash text not null,
  email_confirmed_at timestamptz,
  email_alerts boolean not null default true,
  consented_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists donors (
  user_id int primary key references users(id) on delete cascade,
  gives text[] not null,
  -- Health details are only held for people who offer blood, platelets or plasma.
  blood_group text,
  gender text check (gender in ('male','female')),
  dob date,
  weight_kg int,
  last_donation date,
  last_apheresis date,
  available boolean not null default true
);

create table if not exists hospitals (
  user_id int primary key references users(id) on delete cascade,
  address text not null,
  license_no text not null,
  currency text not null, -- ISO 4217 code
  status text not null default 'pending' check (status in ('pending','verified','rejected'))
);

create table if not exists requests (
  id serial primary key,
  requester_id int not null references users(id) on delete cascade,
  hospital_id int not null references hospitals(user_id) on delete cascade,
  patient_name text not null,
  kind text not null check (kind in ('blood','platelets','plasma','funds','medicine','equipment','milk','volunteer','organ')),
  item text not null default '',
  currency text not null,
  blood_group text,
  units int not null check (units > 0),
  units_filled int not null default 0 check (units_filled between 0 and units),
  urgency text not null check (urgency in ('critical','urgent','planned')),
  needed_by date, -- empty for organs, which have a waiting list instead of a date
  note text not null default '',
  status text not null default 'pending'
    check (status in ('pending','open','fulfilled','rejected','cancelled')),
  reject_reason text,
  created_at timestamptz not null default now()
);
create index if not exists requests_open on requests (status, needed_by);
create index if not exists requests_hospital on requests (hospital_id);

create table if not exists pledges (
  id serial primary key,
  request_id int not null references requests(id) on delete cascade,
  donor_id int not null references donors(user_id) on delete cascade,
  kind text not null,
  quantity int not null default 1 check (quantity > 0),
  code text not null unique,
  status text not null default 'pledged'
    check (status in ('pledged','donated','deferred','withdrawn','released')),
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
-- A person can only be on the way to give blood once at a time.
create unique index if not exists one_active_blood_pledge on pledges (donor_id)
  where status = 'pledged' and kind in ('blood','platelets','plasma');
create unique index if not exists one_active_pledge_per_request on pledges (request_id, donor_id)
  where status = 'pledged';
create index if not exists pledges_request on pledges (request_id);

-- A wish to donate organs after death. It is not legal consent.
create table if not exists organ_cards (
  user_id int primary key references users(id) on delete cascade,
  organs text[] not null,
  kin_name text not null,
  kin_phone text not null,
  code text not null unique,
  created_at timestamptz not null default now()
);

-- Red cell units held by each hospital.
create table if not exists stock (
  hospital_id int not null references hospitals(user_id) on delete cascade,
  blood_group text not null,
  units int not null default 0 check (units >= 0),
  primary key (hospital_id, blood_group)
);

create table if not exists notifications (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  request_id int references requests(id) on delete cascade,
  kind text not null,
  body text not null,
  read boolean not null default false,
  mailed_at timestamptz,
  mail_tries int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on notifications (user_id, read);

create table if not exists sessions (
  token_hash text primary key,
  user_id int not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

-- People who work at a hospital. They act for it, with their own login.
create table if not exists staff (
  id serial primary key,
  hospital_id int not null references hospitals(user_id) on delete cascade,
  name text not null,
  email text not null unique,
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table sessions add column if not exists staff_id int references staff(id) on delete cascade;

create index if not exists requests_requester on requests (requester_id);
create index if not exists pledges_donor on pledges (donor_id);
create index if not exists notifications_request on notifications (request_id);
create index if not exists notifications_unsent on notifications (id) where mailed_at is null;
create index if not exists users_place on users (country, lower(city));

-- When the donor plans to come, in the hospital's own calendar, and whether they were reminded.
alter table pledges add column if not exists visit_on date;
alter table pledges add column if not exists visit_part text check (visit_part in ('morning','afternoon','evening'));
alter table pledges add column if not exists reminded boolean not null default false;
-- The donation after which this donor was last told that they can give again.
alter table donors add column if not exists rest_told date;

alter table hospitals add column if not exists type text not null default 'hospital' check (type in ('hospital','clinic','blood_bank'));
alter table hospitals add column if not exists time_zone text not null default 'UTC'; -- IANA name

-- Outpatient departments. Days run from 0 for Sunday to 6 for Saturday, in the hospital's own time zone.
create table if not exists opds (
  id serial primary key,
  hospital_id int not null references hospitals(user_id) on delete cascade,
  name text not null,
  doctor text not null default '',
  days int[] not null,
  starts text not null, -- HH:MM
  ends text not null,
  capacity int not null check (capacity > 0),
  fee int not null default 0 check (fee >= 0),
  active boolean not null default true
);
create index if not exists opds_hospital on opds (hospital_id);

-- Days on which an outpatient department does not open after all.
create table if not exists opd_closures (
  opd_id int not null references opds(id) on delete cascade,
  day date not null,
  primary key (opd_id, day)
);

-- A place in the queue. It never holds the reason for the visit. A walk-in has no account.
create table if not exists appointments (
  id serial primary key,
  opd_id int not null references opds(id) on delete cascade,
  user_id int references users(id) on delete set null,
  patient_name text not null,
  phone text not null default '',
  day date not null,
  token int not null,
  status text not null default 'booked' check (status in ('booked','called','seen','missed','cancelled')),
  reminded boolean not null default false,
  created_at timestamptz not null default now(),
  unique (opd_id, day, token)
);
create index if not exists appointments_user on appointments (user_id, day);
-- With a slot length, patients choose a time with one doctor. With 0, they take the next token of the day.
alter table opds add column if not exists slot_minutes int not null default 0 check (slot_minutes >= 0);
alter table opds add column if not exists about text not null default ''; -- qualifications and languages
alter table opds add column if not exists bring text not null default ''; -- told to everyone who books
-- When the patient is expected (HH:MM at the hospital), and for how long if the time was chosen. The queue is called in this order.
alter table appointments add column if not exists due text not null default '';
alter table appointments add column if not exists minutes int not null default 0;
create unique index if not exists appointments_time on appointments (opd_id, day, due) where minutes > 0 and status <> 'cancelled';

-- Kinds added later. The check is replaced as a whole.
alter table requests drop constraint if exists requests_kind_check;
alter table requests add constraint requests_kind_check
  check (kind in ('blood','platelets','plasma','funds','medicine','equipment','tests','beds','milk','volunteer','organ'));

-- What a donor has available. The quantity goes down as hospitals receive it.
create table if not exists offers (
  id serial primary key,
  donor_id int not null references donors(user_id) on delete cascade,
  kind text not null,
  item text not null default '',
  quantity int not null check (quantity >= 0),
  currency text not null default '', -- for money only
  created_at timestamptz not null default now()
);
create index if not exists offers_donor on offers (donor_id);
alter table pledges add column if not exists offer_id int references offers(id) on delete set null;

-- The second login step: a secret shared with the person's authenticator app. Staff have their own.
create table if not exists second_steps (
  user_id int not null references users(id) on delete cascade,
  staff_id int references staff(id) on delete cascade,
  secret text not null,
  active boolean not null default false, -- true once the first code was right
  last_step int not null default 0, -- so that a code works only once
  backup text[] not null default '{}' -- hashes
);
create unique index if not exists second_steps_one on second_steps (user_id, coalesce(staff_id, 0));
-- A login that has given the password but not yet the code.
alter table sessions add column if not exists waiting boolean not null default false;

-- The language of the emails we send them.
alter table users add column if not exists lang text not null default 'en' check (lang in ('en','ur'));

-- One row for each day on which the daily jobs ran.
create table if not exists daily_runs (
  day date primary key
);

-- Links sent by email. Only a hash is stored, so a database leak cannot be used to log in.
create table if not exists email_tokens (
  token_hash text primary key,
  user_id int not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('confirm','reset')),
  email text not null,
  expires_at timestamptz not null
);

-- Recent attempts at anything that is rate limited.
create table if not exists attempts (
  key text not null,
  at timestamptz not null default now()
);
create index if not exists attempts_key on attempts (key, at);

-- Who did what. It holds request numbers, never patient names.
create table if not exists activity (
  id serial primary key,
  at timestamptz not null default now(),
  actor_id int not null references users(id),
  action text not null
);
alter table activity add column if not exists staff_id int references staff(id) on delete set null;
create index if not exists activity_actor on activity (actor_id, id);
`;
