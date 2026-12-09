create table hr_service_requests(
 id text primary key, requester text not null references hr_users(id), owner text references hr_users(id),
 department text not null, branch text not null references hr_branches(id), team_queue boolean not null,
 title text not null, description text not null, requested_due date not null, agreed_due date,
 status text not null default 'New' check(status in ('New','In progress','Waiting','Resolved','Closed')),
 revision integer not null default 0, created timestamptz not null default now(), updated timestamptz not null default now());

create index hr_service_queue on hr_service_requests(branch,department,status);

create table hr_service_history(
 id bigint generated always as identity primary key, request text not null references hr_service_requests(id),
 actor text not null references hr_users(id), action text not null, note text not null, created timestamptz not null default now());

create index hr_service_history_request on hr_service_history(request,id);

create table hr_service_evidence(
 request text not null references hr_service_requests(id), goal text not null references hr_reviews(id),
 summary text not null, linked_by text not null references hr_users(id), linked timestamptz not null default now(),
 active boolean not null default true,primary key(request,goal));
