create table if not exists hr_users(id text primary key,email text unique not null,password_hash text not null,role text not null,active boolean not null default true,first_name text not null,last_name text not null,department text not null,job_title text not null,created_at timestamptz not null default now());

alter table hr_users add column if not exists phone text not null default '', add column if not exists address text not null default '', add column if not exists emergency text not null default '';

create table if not exists hr_sessions(token_hash text primary key,user_id text not null references hr_users(id) on delete cascade,expires_at timestamptz not null);

create table if not exists hr_leave(id text primary key,staff_id text not null references hr_users(id),type text not null,start_date date not null,end_date date not null,days integer not null,reason text,status text not null default 'PENDING',reviewed_by text,created_at timestamptz not null default now());

create table if not exists hr_documents(id text primary key,title text not null,type text not null,staff_id text references hr_users(id),file_name text not null,storage_key text not null,expiry_date date,created_at timestamptz not null default now());

alter table hr_users add column if not exists details jsonb not null default '{}';

create unique index if not exists hr_employee_number on hr_users ((details->>'employeeId')) where details->>'employeeId' <> '';

create table if not exists hr_reset (user_id text primary key references hr_users(id), digest text not null unique, expires timestamptz not null);

create table if not exists hr_allowance (staff_id text references hr_users(id), year int, type text, days int not null check(days>=0), primary key(staff_id,year,type));

alter table hr_documents add column if not exists notes text, add column if not exists issue_date date;
