export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.extra = extra;
  }
}

export function errorBody(err) {
  return {
    ok: false,
    error: err?.message || '알 수 없는 오류가 발생했습니다.',
    ...(err?.extra || {}),
  };
}
