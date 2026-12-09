create table hr_branches(id text primary key,company text not null,branch text not null,unique(company,branch));

insert into hr_branches values('arua','Lifecare Hospital','Arua');

alter table hr_users add column branch_id text not null default 'arua' references hr_branches(id);

create table hr_pay(id text primary key,employee text not null references hr_users(id),period date not null, base bigint not null check(base>=0), allowance bigint not null check(allowance>=0), deduction bigint not null check(deduction between 0 and base+allowance),prepared_by text not null references hr_users(id),approved_by text references hr_users(id),unique(employee,period));

create table hr_time(id text primary key,employee text not null references hr_users(id),started timestamptz not null default now(),ended timestamptz check(ended>=started));

create unique index hr_open_shift on hr_time(employee) where ended is null;

create table hr_reviews(id text primary key, employee text not null references hr_users(id), goal text not null, framework text not null, target numeric not null check(target>0),actual numeric, feedback text, due date not null, reviewer text references hr_users(id));

create table hr_jobs(id text primary key,title text not null,branch_id text not null references hr_branches(id),created_at timestamptz default now());

create table hr_candidates(id text primary key,job_id text not null references hr_jobs(id),name text not null,email text not null,stage text not null default 'Applied',interview date,unique(job_id,email));

create table hr_tasks(id text primary key,employee text not null references hr_users(id),kind text not null,title text not null,due date not null,done timestamptz);

create table hr_notices(id bigint generated always as identity primary key,employee text not null references hr_users(id),message text not null,created_at timestamptz default now(),seen boolean default false);

create table hr_events(id bigint generated always as identity primary key,actor text,action text not null,record text,created_at timestamptz default now());

create table hr_leave_policy(type text primary key,manager_first boolean not null default true);

insert into hr_leave_policy(type) values ('ANNUAL'),('SICK'),('MATERNITY'),('PATERNITY'),('UNPAID'),('COMPASSIONATE');

alter table hr_leave add column manager_first boolean not null default true;
