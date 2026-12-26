"use client";
import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method, headers: { "x-slotwise": "1", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* a proxy error page */ }
  if (!response.ok) throw new ApiError(response.status, response.status === 429 ? "Too many requests. Wait a minute and try again." : (data?.message ?? "The server could not be reached. Try again."));
  return data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong.");

/** Loads a GET resource; `reload` refreshes it without clearing what is on screen. */
export function useApi<T = any>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: ApiError }>({ path: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let current = true;
    api<T>(path).then(
      (data) => current && setState({ path, data }),
      (error) => current && setState({ path, error }),
    );
    return () => { current = false; };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: state.path === path ? state.data : undefined, error: state.path === path ? state.error : undefined, reload };
}
