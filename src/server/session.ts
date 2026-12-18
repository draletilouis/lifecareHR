import "server-only";
import { cookies } from "next/headers";
import { roles, type RoleDef, type RoleId } from "@/shared/meta";

export const ROLE_COOKIE = "lc_role";

/**
 * Temporary: the signed-in user is chosen with the role switcher.
 * Real sign-in arrives with the Staff records module, which creates the user accounts.
 */
export async function currentUser(): Promise<RoleDef> {
  const v = (await cookies()).get(ROLE_COOKIE)?.value as RoleId | undefined;
  return roles[v && v in roles ? v : "admin"];
}
