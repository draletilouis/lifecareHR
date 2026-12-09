alter table hr_pay add column items jsonb not null default '[]';

alter table hr_pay_terms add column items jsonb not null default '[]';

update hr_pay set items=jsonb_build_array(jsonb_build_object('label','Prior deduction (type unavailable)','amount',deduction)) where deduction>0;

update hr_pay_terms set items=jsonb_build_array(jsonb_build_object('label','Prior deduction (type unavailable)','amount',deduction)) where deduction>0;

create function hr_deduction_sum(items jsonb) returns numeric immutable language sql as $$
 select coalesce(sum((line->>'amount')::numeric),0) from jsonb_array_elements(items) line
$$;

alter table hr_pay add check(deduction=hr_deduction_sum(items));

alter table hr_pay_terms add check(deduction=hr_deduction_sum(items));
