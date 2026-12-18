import "server-only";
import { NextResponse } from "next/server";
import { UserError } from "./records";

export async function handle<T>(fn: () => Promise<T>) {
  try {
    return NextResponse.json(await fn());
  } catch (e) {
    if (e instanceof UserError) {
      return NextResponse.json({ error: e.message, field: e.field }, { status: e.status });
    }
    console.error(e);
    return NextResponse.json({ error: "Something went wrong. Try again, and contact support if it keeps happening." }, { status: 500 });
  }
}
