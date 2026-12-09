create table hr_duty(id text primary key,employee text not null references hr_users(id),start_at timestamptz not null,end_at timestamptz not null,grace integer not null check(grace between 0 and 120),created_by text not null references hr_users(id),check(end_at>start_at),unique(employee,start_at));

create index hr_duty_employee_time on hr_duty(employee,end_at);

create table hr_punch_requests(id text primary key,employee text not null references hr_users(id),punch text references hr_time(id),original_start timestamptz,original_end timestamptz,requested_start timestamptz not null,requested_end timestamptz not null,reason text not null,status text not null default 'Pending' check(status in ('Pending','Approved','Rejected')),submitted timestamptz not null default now(),reviewer text references hr_users(id),reviewed timestamptz,note text,applied_punch text references hr_time(id),check(requested_end>requested_start));

create unique index hr_one_pending_correction on hr_punch_requests(employee,requested_start,requested_end) where status='Pending';
