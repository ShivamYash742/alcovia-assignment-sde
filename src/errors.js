export class ToolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function invalid(message) {
  throw new ToolError('invalid_request', message);
}
