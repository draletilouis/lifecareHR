create function hr_record_change() returns trigger language plpgsql as $$
declare
  item jsonb;
  responsible text;
begin
  if TG_OP='DELETE' then item=to_jsonb(old); else item=to_jsonb(new); end if;
  responsible=coalesce(nullif(current_setting('lifecare.actor',true),''),item->>'reviewed_by',item->>'uploaded_by');
  insert into hr_events(actor,action,record) values(responsible,TG_TABLE_NAME||' '||TG_OP,coalesce(item->>'id',item->>'user_id',item->>'staff_id'));
  return null;
end $$;

do $$ declare tab text; begin
  foreach tab in array array['hr_users','hr_documents','hr_leave','hr_allowance','hr_sessions','hr_reset'] loop
    execute format('create trigger history after insert or update or delete on %I for each row execute function hr_record_change()',tab);
  end loop;
end $$;

create function hr_leave_notice() returns trigger language plpgsql as $$
begin
  if TG_OP='INSERT' or new.status<>old.status then
    insert into hr_notices(employee,message) values(new.staff_id,'Leave request: '||replace(lower(new.status),'_',' '));
    if new.status in ('PENDING','MANAGER_APPROVED') then
      insert into hr_notices(employee,message) select u.id,'A leave request is waiting for review.'
      from hr_users u join hr_users owner on owner.id=new.staff_id
      where u.active and u.id<>owner.id and ((new.status='PENDING' and new.manager_first and u.role='MANAGER' and u.department=owner.department and u.branch_id=owner.branch_id)
      or ((new.status='MANAGER_APPROVED' or not new.manager_first) and u.role in ('HR','SUPER_ADMIN')));
    end if;
  end if;
  return null;
end $$;

create trigger leave_messages after insert or update of status on hr_leave for each row execute function hr_leave_notice();

create table hr_device_events(device text not null,event text not null,primary key(device,event));
