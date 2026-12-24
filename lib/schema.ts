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

-- When the donor plans to come, in the hospital's own calendar, and whether they were reminded.
alter table pledges add column if not exists visit_on date;
alter table pledges add column if not exists visit_part text check (visit_part in ('morning','afternoon','evening'));
alter table pledges add column if not exists reminded boolean not null default false;
-- The donation after which this donor was last told that they can give again.
alter table donors add column if not exists rest_told date;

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
`;
