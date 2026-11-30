export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body === undefined || body instanceof FormData ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = `${method} ${path} failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // non-JSON error body; keep the default message
    }
    throw new ApiError(res.status, message);
  }
  return res;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** GET a list endpoint that reports its unpaged total in the X-Total-Count header. */
async function getPage<T>(path: string): Promise<{ items: T[]; total: number }> {
  const res = await send('GET', path);
  const items = (await res.json()) as T[];
  const header = Number(res.headers.get('x-total-count'));
  return { items, total: Number.isFinite(header) && res.headers.has('x-total-count') ? header : items.length };
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  getPage,
  post: <T>(path: string, body: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};
