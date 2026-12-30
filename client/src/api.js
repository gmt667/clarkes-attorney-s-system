// Talks to the server. Every change carries the X-Office header, which other sites cannot send.
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || "Something went wrong.");
    this.status = status;
    this.errors = body?.errors || null;
    this.body = body || {};
  }
}

const PIECE = 40_000;

/** The server stalls on large uploads, so anything large is sent in small pieces first (see server/parts.js). */
async function inPieces(opts) {
  const whole = new Response(opts.body);
  const type = opts.headers["Content-Type"] || whole.headers.get("content-type");
  const data = await whole.blob();
  if (data.size <= PIECE) return;
  const id = crypto.randomUUID(), count = Math.ceil(data.size / PIECE);
  let next = 0;
  const send = async () => {
    while (next < count) {
      const n = next++;
      const res = await fetch(`/api/parts/${id}/${n}`, {
        method: "POST", credentials: "same-origin", body: data.slice(n * PIECE, (n + 1) * PIECE),
        headers: { "X-Office": "1", "Content-Type": "application/octet-stream" },
      });
      if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
    }
  };
  await Promise.all([send(), send(), send()]);
  delete opts.headers["Content-Type"];
  delete opts.body;
  Object.assign(opts.headers, { "X-Parts": id, "X-Parts-Count": String(count), "X-Parts-Type": type });
}

export async function api(path, { method = "GET", body, form } = {}) {
  const opts = { method, headers: { Accept: "application/json" }, credentials: "same-origin" };
  if (method !== "GET") opts.headers["X-Office"] = "1";
  if (form) opts.body = form;
  else if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  if (method !== "GET" && opts.body !== undefined) await inPieces(opts);
  const res = await fetch(`/api${path}`, opts);
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && !path.startsWith("/login") && !path.startsWith("/me")) {
    location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new ApiError(401, data);
  }
  if (res.status === 403 && data?.must_change_password && location.pathname !== "/password") {
    location.assign("/password");
    throw new ApiError(403, data);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const post = (path, body) => api(path, { method: "POST", body });
export const put = (path, body) => api(path, { method: "PUT", body });
export const del = path => api(path, { method: "DELETE" });
