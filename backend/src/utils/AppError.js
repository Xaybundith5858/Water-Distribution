// Errors meant for the client. Anything else is logged and returned as a generic 500.
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message, details) {
    const { code = 'BAD_REQUEST', ...rest } = details || {};
    return new AppError(400, code, message, Object.keys(rest).length ? rest : undefined);
  }
  static unauthorized(message = 'Login required') { return new AppError(401, 'UNAUTHORIZED', message); }
  static forbidden(message = 'No permission') { return new AppError(403, 'FORBIDDEN', message); }
  static notFound(message = 'Not found') { return new AppError(404, 'NOT_FOUND', message); }
  static tooMany(message, details) { return new AppError(429, 'TOO_MANY_ATTEMPTS', message, details); }
  // details.code, when given, becomes the error code the client switches on (e.g. INSUFFICIENT_FUNDS)
  static conflict(message, details) {
    const { code = 'CONFLICT', ...rest } = details || {};
    return new AppError(409, code, message, Object.keys(rest).length ? rest : undefined);
  }
}

module.exports = AppError;
