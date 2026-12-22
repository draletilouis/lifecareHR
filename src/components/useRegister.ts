"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "@/lib/api";

/** Reads and changes one module's register. `related` names other registers its actions also change. */
export function useRegister<T, R = { id: string }>(module: string, related: string[] = [], every = 30000) {
  const qc = useQueryClient(), path = "/api/" + module;
  const query = useQuery({ queryKey: [module], queryFn: () => request<T>(path), refetchInterval: every });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => request<R>(path, { method: "POST", body: JSON.stringify(body) }),
    onSettled: () => { for (const key of [module, ...related]) void qc.invalidateQueries({ queryKey: [key] }); },
  });
  return { query, mutation };
}
export const ugx = (thousandths: number) => (thousandths / 1000).toLocaleString("en-GB", { maximumFractionDigits: 3 });
export const whole = (n: number) => n.toLocaleString("en-GB");
export const plural = (n: number, noun: string) => whole(n) + " " + noun + (n === 1 ? "" : "s");
export const values = (form: HTMLFormElement) => Object.fromEntries(new FormData(form)) as Record<string, string>;
export const moment = (at: string | Date) => new Date(at).toLocaleString("en-GB", { timeZone: "Africa/Kampala", dateStyle: "medium", timeStyle: "short" });
export const moneyPattern = "\\d{1,11}(\\.\\d{1,3})?";
