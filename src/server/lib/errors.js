export class ApiError extends Error {
  constructor(status, message, code = "error", details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const notFound = (what = "Resource") => new ApiError(404, `${what} not found`, "not_found");
