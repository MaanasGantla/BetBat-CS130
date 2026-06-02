// Shared HTTP error type used by API route handlers to short-circuit
// inside transactions with a status code. Was previously duplicated in
// four route files.

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
