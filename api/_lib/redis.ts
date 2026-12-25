// Upstash Redis over its REST API (variables set by the Vercel integration, or by Upstash directly).

export function redisEnv() {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  return url?.trim() && token?.trim() ? { url: url.trim(), token: token.trim() } : null;
}

export async function redis<T>(command: (string | number)[]): Promise<T> {
  const { url, token } = redisEnv()!;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(command),
    });
  } catch (e) {
    // No answer at all: the database was archived or deleted, or the address is wrong.
    throw new Error(`Upstash injoignable (${(e as Error).cause ?? (e as Error).message})`);
  }
  const text = await res.text();
  let data: { result?: T; error?: string } = {};
  try {
    data = JSON.parse(text);
  } catch {
    // not JSON: kept as text below
  }
  if (!res.ok || data.error) throw new Error(`Upstash ${res.status} : ${data.error ?? text.slice(0, 200)}`);
  return data.result as T;
}
