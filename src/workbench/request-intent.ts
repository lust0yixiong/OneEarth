import { useLayoutEffect, useMemo, useRef } from "react";
import { CurrentPaperError } from "../domain/current-paper-client";

export type RequestTicket = Readonly<{ key: string }>;
export class ReadingRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export type ReadingFailure = { error: string; status?: number; code?: string };

export function readingFailure(error: unknown): ReadingFailure | { aborted: true; reason: Error } {
  if (error instanceof Error && error.name === "AbortError") return { aborted: true, reason: error };
  const known = error instanceof ReadingRequestError || error instanceof CurrentPaperError;
  return {
    error: error instanceof Error ? error.message : "当前无法读取。",
    ...(known ? { status: error.status, ...("code" in error && typeof error.code === "string" ? { code: error.code } : {}) } : {}),
  };
}

export function withdrawRead(status: number | undefined) {
  return status === 401 || status === 403 || status === 404 || status === 409 || status === 410;
}

export type RequestResult<T> =
  | { ticket: RequestTicket; state: "ready"; data: T }
  | { ticket: RequestTicket; state: "error" } & ReadingFailure;

export function requestTicket(key: string) {
  return key ? { key } : undefined;
}

export function resultForTicket<T>(ticket: RequestTicket | undefined, result: RequestResult<T> | undefined) {
  return ticket && result?.ticket === ticket ? result : undefined;
}

/** Returning to the same string after a changed or disabled intent starts new work. */
export function useRequestIntent(key: string, refresh = 0, parent?: object) {
  const ticket = useMemo(() => requestTicket(key), [key, refresh, parent]);
  const live = useRef(ticket);
  useLayoutEffect(() => {
    live.current = ticket;
    return () => { live.current = undefined; };
  }, [ticket]);
  return { ticket, live };
}
