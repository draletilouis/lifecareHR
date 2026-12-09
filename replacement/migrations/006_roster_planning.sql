alter table hr_duty add column series text, add column revision integer not null default 0;

create index hr_duty_series on hr_duty(series,start_at) where series is not null;
