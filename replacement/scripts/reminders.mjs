import { Pool } from 'pg';
import { createHash } from 'node:crypto';

for (const key of ['DATABASE_URL','RESEND_API_KEY','EMAIL_FROM']) {
  if (!process.env[key]) throw new Error('Missing environment variable ' + key);
}
const pool = new Pool({connectionString: process.env.DATABASE_URL});
try {
  await pool.query(`create table if not exists hr_reminder_deliveries (
    delivery_key text primary key, sent_at timestamptz not null default now()
  )`);
  const {rows} = await pool.query(`
    select d.id, d.title, d.expiry_date::text expiry, u.email,
      d.expiry_date - (now() at time zone 'Africa/Kampala')::date days
    from hr_documents d cross join hr_users u
    where u.active and u.role in ('HR','SUPER_ADMIN') and d.type='CONTRACT'
      and d.expiry_date - (now() at time zone 'Africa/Kampala')::date in (30,14,7)
    order by d.id,u.email`);
  for (const reminder of rows) {
    const key = createHash('sha256').update(JSON.stringify([reminder.id,reminder.expiry,reminder.days,reminder.email])).digest('hex');
    const sent = await pool.query('select 1 from hr_reminder_deliveries where delivery_key=$1',[key]);
    if (sent.rowCount) continue;
    const result = await fetch('https://api.resend.com/emails', {
      method:'POST', headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,
        'Content-Type':'application/json','Idempotency-Key':key},
      body: JSON.stringify({from:process.env.EMAIL_FROM,to:[reminder.email],
        subject:'Contract expires in '+reminder.days+' days',
        text:reminder.title+' expires on '+reminder.expiry+'. Open the Lifecare HR documents page to review it.'})
    });
    if (!result.ok) throw new Error('Email provider returned HTTP '+result.status);
    await pool.query('insert into hr_reminder_deliveries(delivery_key) values($1) on conflict do nothing',[key]);
  }
} finally { await pool.end(); }