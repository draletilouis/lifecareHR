alter table hr_duty add column published boolean not null default true;

alter table hr_duty alter column published set default false;

alter table hr_duty drop constraint hr_duty_employee_start_at_key, add constraint hr_unique_shift unique(employee,start_at) deferrable initially immediate;

create table hr_swaps(
 id text primary key, requester text not null references hr_users(id), colleague text not null references hr_users(id),
 offered text not null references hr_duty(id), wanted text not null references hr_duty(id),
 offered_revision integer not null, wanted_revision integer not null, offered_label text not null, wanted_label text not null,
 reason text not null, submitted timestamptz not null default now(), status text not null default 'Pending' check(status in ('Pending','Approved','Rejected')),
 reviewer text references hr_users(id), reviewed timestamptz, note text, check(requester<>colleague),check(offered<>wanted));

create unique index hr_swap_pending_pair on hr_swaps(least(offered,wanted),greatest(offered,wanted)) where status='Pending';
