// Errors meant for the client. Anything else is logged and returned as a generic 500.
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message, details) { return new AppError(400, 'BAD_REQUEST', message, details); }
  static unauthorized(message = 'Login required') { return new AppError(401, 'UNAUTHORIZED', message); }
  static forbidden(message = 'No permission') { return new AppError(403, 'FORBIDDEN', message); }
  static notFound(message = 'Not found') { return new AppError(404, 'NOT_FOUND', message); }
  static conflict(message, details) { return new AppError(409, 'CONFLICT', message, details); }
}

module.exports = AppError;
