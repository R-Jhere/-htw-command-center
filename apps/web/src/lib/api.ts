import { QueryClient } from "@tanstack/react-query";
export const qc = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
let csrf = "";
export async function api(url: string, method = "GET", data?: unknown) {
  const isFile = data instanceof FormData;
  const response = await fetch("/api/v1" + url, {
    method,
    credentials: "same-origin",
    headers: {
      ...(!isFile && data ? { "Content-Type": "application/json" } : {}),
      "X-CSRF-Token": csrf,
    },
    body: data ? (isFile ? data : JSON.stringify(data)) : undefined,
  });
  const text = await response.text();
  let body: any = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { error: response.statusText || "Unexpected server response" };
    }
  }
  if (!response.ok) {
    throw Object.assign(new Error(body.error || "Request failed"), {
      status: response.status,
    });
  }
  if (body.csrfToken) csrf = body.csrfToken;
  return body;
}
export const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(paise / 100);
export const shortDate = (v: string) =>
  v
    ? new Date(v + "T00:00:00").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
      })
    : "Not set";
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );

export async function apiAll(url: string) {
  let page = 1;
  const items: any[] = [];
  for (;;) {
    const response = await api(
      `${url}${url.includes("?") ? "&" : "?"}limit=100&page=${page}`,
    );
    items.push(...response.items);
    if (
      response.total == null ||
      items.length >= response.total ||
      !response.items.length
    )
      return { ...response, items, total: items.length };
    page++;
  }
}
