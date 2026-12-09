create table hr_roster_office(singleton boolean primary key default true check(singleton),approver text references hr_users(id));

insert into hr_roster_office(singleton) values(true);

create table hr_roster_submissions(id text primary key,department text not null,branch text not null references hr_branches(id),period text not null check(period in ('day','week','month')),first_day date not null,last_day date not null,submitted_by text not null references hr_users(id),submitted_at timestamptz not null default now(),status text not null default 'Submitted' check(status in ('Submitted','Returned','Approved')),reviewed_by text references hr_users(id),reviewed_at timestamptz,comments text);

create table hr_roster_items(submission text not null references hr_roster_submissions(id),duty text not null references hr_duty_records(id),employee text not null references hr_users(id),start_at timestamptz not null,end_at timestamptz not null,grace integer not null,revision integer not null,primary key(submission,duty));

create index hr_roster_items_duty on hr_roster_items(duty);

alter table hr_duty_records add column proposed_start timestamptz,add column proposed_end timestamptz,add column proposed_grace integer,add column detach_series boolean not null default false;

create or replace view hr_duty as select id,employee,start_at,end_at,grace,created_by,series,revision,published,proposed_start,proposed_end,proposed_grace,detach_series from hr_duty_records where released_for is null;
