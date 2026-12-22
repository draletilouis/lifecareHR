"use client";
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export type Row = Record<string, unknown> & { id: string };

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public field?: string,
  ) {
    super(message);
  }
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith("/api/auth/")) {
    // The session ended (idle timeout, signed out elsewhere, role changed): go back to sign-in.
    window.location.href = "/signin";
  }
  if (!res.ok) throw new ApiError(body.error ?? res.statusText, res.status, body.field);
  return body as T;
}

export interface ListQuery {
  q?: string;
  sort?: string;
  dir?: "asc" | "desc";
  filters?: Record<string, string>;
  limit?: number;
  offset?: number;
}

export function listUrl(table: string, p: ListQuery) {
  const sp = new URLSearchParams();
  if (p.q) sp.set("q", p.q);
  if (p.sort) sp.set("sort", p.sort);
  if (p.dir) sp.set("dir", p.dir);
  for (const [k, v] of Object.entries(p.filters ?? {})) if (v !== "") sp.set(`f.${k}`, v);
  if (p.limit !== undefined) sp.set("limit", String(p.limit));
  if (p.offset) sp.set("offset", String(p.offset));
  return `/api/t/${table}?${sp}`;
}

export function fetchList(table: string, p: ListQuery) {
  return request<{ rows: Row[]; total: number }>(listUrl(table, p));
}

export function useList(table: string, p: ListQuery, enabled = true) {
  return useQuery({
    queryKey: ["list", table, p],
    queryFn: () => fetchList(table, p),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function usePagedList(table: string, query: ListQuery) {
  return useInfiniteQuery({
    queryKey: ["list", table, "pages", query],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchList(table, { ...query, offset: pageParam }),
    getNextPageParam: (last, _pages, offset) =>
      last.rows.length && offset + last.rows.length < last.total ? offset + last.rows.length : undefined,
  });
}

export function useRecord(table: string, id: string | undefined) {
  return useQuery({
    queryKey: ["record", table, id],
    queryFn: () => request<Row>(`/api/t/${table}/${id}`),
    enabled: !!id,
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
  });
}

// A save can add rows elsewhere (change log, employment history), so every open list refreshes.
function invalidateTable(qc: ReturnType<typeof useQueryClient>, _table: string) {
  qc.invalidateQueries({ queryKey: ["list"] });
}

/** Saves one field. The card shows the new value at once and rolls back if the server refuses it. */
export function useModify(table: string, id: string) {
  const qc = useQueryClient();
  return useMutation({
    scope: { id: `${table}/${id}` },
    mutationFn: (v: { field: string; value: unknown }) =>
      request<Row>(`/api/t/${table}/${id}`, { method: "PATCH", body: JSON.stringify(v) }),
    onMutate: async (v) => {
      const key = ["record", table, id];
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Row>(key);
      if (prev) qc.setQueryData(key, { ...prev, [v.field]: v.value });
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(["record", table, id], ctx.prev);
    },
    onSuccess: (row) => {
      qc.setQueryData(["record", table, id], row);
      invalidateTable(qc, table);
    },
  });
}

export function useInsert(table: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      request<Row>(`/api/t/${table}`, { method: "POST", body: JSON.stringify({ values }) }),
    onSuccess: (row) => {
      qc.setQueryData(["record", table, row.id], row);
      invalidateTable(qc, table);
    },
  });
}

export function useDelete(table: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => request<{ ok: true }>(`/api/t/${table}/${id}`, { method: "DELETE" }),
    onSuccess: (_r, id) => {
      // The card is still mounted until navigation completes. Removing an active query refetches the deleted row.
      qc.invalidateQueries({ queryKey: ["record", table, id], refetchType: "none" });
      invalidateTable(qc, table);
    },
  });
}

/** Runs a process action such as Activate or Renew. */
export function useAction(table: string, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { action: string; params?: Record<string, unknown> }) =>
      request<{ record: Row; openId?: string; message?: string }>(`/api/t/${table}/${id}/actions/${v.action}`, {
        method: "POST",
        body: JSON.stringify({ params: v.params ?? {} }),
      }),
    onSuccess: (r) => {
      qc.setQueryData(["record", table, id], r.record);
      qc.invalidateQueries({ queryKey: ["record"] });
      invalidateTable(qc, table);
    },
  });
}

export interface AttachmentRow {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  uploadedBy: string;
  createdAt: string;
}

export function useAttachments(table: string, recordId: string, enabled = true) {
  return useQuery({
    queryKey: ["attachments", table, recordId],
    queryFn: () => request<AttachmentRow[]>(`/api/attachments?${new URLSearchParams({ table, record: recordId })}`),
    enabled,
    retry: false,
  });
}

export function useAttachmentChanges(table: string, recordId: string) {
  const qc = useQueryClient();
  const done = () => {
    qc.invalidateQueries({ queryKey: ["attachments", table, recordId] });
    invalidateTable(qc, table);
  };
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.set("table", table);
      form.set("record", recordId);
      form.set("file", file);
      const res = await fetch("/api/attachments", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) window.location.href = "/signin";
      if (!res.ok) throw new ApiError(body.error ?? res.statusText, res.status);
      return body as { id: string; fileName: string };
    },
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: (id: string) => request<{ ok: true }>(`/api/attachments/${id}`, { method: "DELETE" }),
    onSuccess: done,
  });
  return { upload, remove };
}

export const auth = {
  signIn: (email: string, password: string, organisation?: string) =>
    request<{ ok: true }>("/api/auth/signin", { method: "POST", body: JSON.stringify({ email, password, organisation }) }),
  signOut: () => request<{ ok: true }>("/api/auth/signout", { method: "POST" }),
  changePassword: (current: string, password: string) =>
    request<{ ok: true }>("/api/auth/password", { method: "POST", body: JSON.stringify({ current, password }) }),
  setUserPassword: (userId: string, password: string) =>
    request<{ ok: true }>(`/api/users/${userId}/password`, { method: "POST", body: JSON.stringify({ password }) }),
};
