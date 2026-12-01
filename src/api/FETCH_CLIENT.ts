import { storeAppStatus } from "~/stores/AppStatus.store.ts";

type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH";

interface FetchClientOptions {
  url: string;
  method: HttpMethod;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  credentials?: RequestCredentials;
  label: string;
}

//応答が返らないバックエンドで待ち続けないための上限
const FETCH_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  constructor(
    readonly label: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(body || `${label} :: HTTP ${status}`);
    this.name = "ApiError";
  }
}

export async function FETCH_CLIENT<TResponse>(
  options: FetchClientOptions,
): Promise<TResponse> {
  const { url, method, body, query, credentials, label } = options;

  let finalUrl = url;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) continue;
      params.append(key, String(value));
    }
    const queryString = params.toString();
    if (queryString) finalUrl = `${url}?${queryString}`;
  }

  const isFormData = body instanceof FormData;

  const res = await fetch(finalUrl, {
    method,
    credentials,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: isFormData
      ? undefined
      : body !== undefined
        ? { "Content-Type": "application/json" }
        : undefined,
    body:
      body !== undefined
        ? isFormData
          ? body
          : JSON.stringify(body)
        : undefined,
  }).catch((err) => {
    throw new Error(`${label} :: fetch failed`, { cause: err });
  });

  const responseBody = await res.text();

  if (!res.ok) {
    //認証失効は AuthGuard の監視対象へ集約する
    if ((res.status === 401 || res.status === 403) && storeAppStatus.loggedIn) {
      storeAppStatus.loggedIn = false;
    }
    throw new ApiError(label, res.status, responseBody);
  }

  //204 と空 200 は本文を持たない正常応答として扱う
  return responseBody === ""
    ? (undefined as TResponse)
    : (JSON.parse(responseBody) as TResponse);
}
