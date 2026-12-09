create function hr_leave_overlaps(from_day date, through_day date, shift_start timestamptz, shift_end timestamptz)
returns boolean language sql immutable as $$
  select shift_start < ((through_day+1)::timestamp at time zone 'Africa/Kampala')
     and shift_end > (from_day::timestamp at time zone 'Africa/Kampala')
$$;

create function hr_on_leave(person text, shift_start timestamptz, shift_end timestamptz)
returns boolean language sql stable as $$
  select exists(select 1 from hr_leave where staff_id=person and status='APPROVED'
    and hr_leave_overlaps(start_date,end_date,shift_start,shift_end))
$$;

alter table hr_duty rename to hr_duty_records;

alter table hr_duty_records add column released_for text references hr_leave(id),
  add column assigned_employee text generated always as (case when released_for is null then employee end) stored;

alter table hr_duty_records drop constraint hr_unique_shift,
  add constraint hr_unique_shift unique(assigned_employee,start_at) deferrable initially immediate;

create view hr_duty as select id,employee,start_at,end_at,grace,created_by,series,revision,published
from hr_duty_records where released_for is null;

create function hr_check_leave_assignment() returns trigger language plpgsql as $$
begin
  perform id from hr_users where id=new.employee for update;
  if new.released_for is null and hr_on_leave(new.employee,new.start_at,new.end_at) then
    raise exception using errcode='LC001',message='Shift overlaps approved leave.';
  end if;
  return new;
end $$;

create trigger duty_leave_guard before insert or update of employee,start_at,end_at on hr_duty_records
for each row execute function hr_check_leave_assignment();

create function hr_release_leave_shifts(approved hr_leave) returns void language plpgsql as $$
declare duty record; description text;
begin
  perform id from hr_users where id=approved.staff_id for update;
  for duty in update hr_duty_records set released_for=approved.id,revision=revision+1
    where employee=approved.staff_id and released_for is null and end_at>now()
    and hr_leave_overlaps(approved.start_date,approved.end_date,start_at,end_at)
    returning id,start_at,end_at,published loop
    description=to_char(duty.start_at at time zone 'Africa/Kampala','DD Mon YYYY HH24:MI')||' – '||
      to_char(duty.end_at at time zone 'Africa/Kampala','DD Mon YYYY HH24:MI');
    insert into hr_events(actor,action,record) values(approved.reviewed_by,'Duty released for approved leave',duty.id);
    if duty.published then
      insert into hr_notices(employee,message) values(approved.staff_id,'Your shift was released for approved leave: '||description);
    end if;
    insert into hr_notices(employee,message)
      select id,'Cover needed for '||(select concat_ws(' ',first_name,last_name) from hr_users where id=approved.staff_id)||' · '||description
      from hr_users where active and role in ('HR','SUPER_ADMIN');
  end loop;
end $$;

create function hr_apply_leave_to_roster() returns trigger language plpgsql as $$
begin
  perform hr_release_leave_shifts(new);
  return null;
end $$;

create trigger apply_leave_to_roster after insert or update of status,start_date,end_date on hr_leave
for each row when(new.status='APPROVED') execute function hr_apply_leave_to_roster();

select hr_release_leave_shifts(l) from hr_leave l where status='APPROVED'
and end_date >= (now() at time zone 'Africa/Kampala')::date-1;
