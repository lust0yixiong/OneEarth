export function createLogger(_name: string) {
  return { info: (_message: string, _details?: unknown) => undefined,
    warn: (_message: string, _details?: unknown) => undefined }
}

// Caller-facing errors never copy an upstream response body into OneEarth logs.
export function redactSensitiveText(_text: string) {
  return 'Provider returned an error'
}
