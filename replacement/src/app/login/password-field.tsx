"use client";
import {useState} from "react";
import {Eye, EyeOff} from "lucide-react";

export function PasswordField({defaultValue}: {defaultValue?: string}) {
  const [shown, setShown] = useState(false);
  return <div className="login-input">
    <input id="password" name="password" type={shown ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" defaultValue={defaultValue} required/>
    <button type="button" className="login-toggle" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"}>{shown ? <EyeOff/> : <Eye/>}</button>
  </div>;
}
