export type Payload = Record<string,unknown>;

export async function api<T>(body?:Payload, suffix=""): Promise<T> {
  const response = await fetch("/platform/api"+suffix,{
    method:body ? "POST" : "GET", cache:"no-store",
    headers:{"content-type":"application/json","x-lefori-console":"1"},
    body:body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && !body && !suffix) return null as T;
    if (response.status === 401 && body?.action !== "login") window.location.replace("/platform");
    throw new Error(result.error || "Could not complete this request.");
  }
  return result;
}
