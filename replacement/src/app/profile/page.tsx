import { redirect } from "next/navigation";
import { ready, session } from "../../server/hr";
import { saveContact, changePassword } from "./actions";

export default async function Profile({ searchParams }: {searchParams: Promise<{saved?: string; password?: string}>}) {
  const user = await session();
  if (!user) redirect("/login");
  const db = await ready();
  const {rows: [contact]} = await db.query<{phone:string;address:string;emergency:string}>(
    "select phone,address,emergency from hr_users where id=$1", [user.id]);
  const feedback = await searchParams;
  return <main className="wrap">
    <h1>My profile</h1><p>{user.first_name} {user.last_name} · {user.job_title}, {user.department}</p><p>{user.email}</p>
    <form className="card" action={saveContact}><h2>Contact details</h2>
      <label className="field">Phone<input name="phone" type="tel" maxLength={40} defaultValue={contact.phone}/></label>
      <label className="field">Address<input name="address" maxLength={300} defaultValue={contact.address}/></label>
      <label className="field">Emergency contact name and number<input name="emergency" maxLength={200} defaultValue={contact.emergency}/></label>
      <button className="btn">Save contact details</button>{feedback.saved && <p role="status">Contact details saved.</p>}
    </form>
    <form className="card" action={changePassword}><h2>Change password</h2>
      <label className="field">Current password<input type="password" name="current" autoComplete="current-password" required/></label>
      <label className="field">New password (12 or more characters)<input type="password" name="newPassword" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
      <label className="field">Confirm new password<input type="password" name="confirm" autoComplete="new-password" required/></label>
      {feedback.password && <p role="alert">Check the current password and make sure both new passwords match.</p>}
      <button className="btn">Change password and sign out</button>
    </form>
  </main>;
}