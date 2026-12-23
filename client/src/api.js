// Talks to the server. Every change carries the X-Office header, which other sites cannot send.
export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || "Something went wrong.");
    this.status = status;
    this.errors = body?.errors || null;
    this.body = body || {};
  }
}

export async function api(path, { method = "GET", body, form } = {}) {
  const opts = { method, headers: { Accept: "application/json" }, credentials: "same-origin" };
  if (method !== "GET") opts.headers["X-Office"] = "1";
  if (form) opts.body = form;
  else if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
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
