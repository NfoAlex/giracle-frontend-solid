import { Buffer } from "node:buffer";
import type { ServerResponse } from "node:http";
import type { IMockStore, MockHub } from "./store.ts";

export const NAME_MAX_LENGTH = 64;

export type MockRoleTerm =
  | "manageServer"
  | "manageChannel"
  | "manageRole"
  | "manageUser"
  | "manageEmoji";

export interface MockCtx {
  res: ServerResponse;
  url: URL;
  body: unknown;
  rawBody?: { buffer: Buffer; contentType: string };
  params: string[];
  userId: string;
  token: string;
  store: IMockStore;
  hub: MockHub;
}

export const obj = (body: unknown): Record<string, unknown> =>
  body !== null && typeof body === "object"
    ? (body as Record<string, unknown>)
    : {};

export interface MockMultipartPart {
  name: string;
  filename: string | null;
  contentType: string;
  data: Buffer;
}

/** 空白・全角空白・改行のみなら空扱い（backend Utils/isBlankString 準拠） */
export const isBlankString = (value: string): boolean => {
  const spaceCount =
    (value.match(/ /g) || "").length +
    (value.match(/　/g) || "").length +
    (value.match(/\n/g) || "").length;
  return spaceCount === value.length;
};

/** ローカル dev 用の簡易 multipart パーサ */
export const parseMultipart = (
  rawBody: { buffer: Buffer; contentType: string } | undefined,
): MockMultipartPart[] => {
  if (rawBody === undefined) return [];
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/.exec(rawBody.contentType);
  if (m === null) return [];
  const boundary = m[1] ?? m[2];
  const raw = rawBody.buffer.toString("binary");
  return raw
    .split(`--${boundary}`)
    .slice(1, -1) // 先頭 preamble(通常空)と終端 `--` を除外
    .map((segment) => segment.replace(/^\r\n/, "").replace(/\r\n$/, ""))
    .filter((segment) => segment.includes("\r\n\r\n"))
    .map((segment) => {
      const headerEnd = segment.indexOf("\r\n\r\n");
      const headers = segment.slice(0, headerEnd);
      const data = Buffer.from(segment.slice(headerEnd + 4), "binary");
      const name = /name="([^"]*)"/.exec(headers)?.[1] ?? "";
      const filename = /filename="([^"]*)"/.exec(headers)?.[1] ?? null;
      const contentType =
        /^content-type:\s*(.+)$/im.exec(headers)?.[1].trim() ??
        "application/octet-stream";
      return { name, filename, contentType, data };
    });
};

export type MockHandler = (ctx: MockCtx) => void | Promise<void>;

export interface MockRoute {
  method: string;
  pattern: RegExp;
  public?: boolean;
  roleTerm?: MockRoleTerm;
  handler: MockHandler;
}

export const json = (
  res: ServerResponse,
  message: string,
  data?: unknown,
  status = 200,
) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data === undefined ? { message } : { message, data }));
};

export const jsonError = (
  res: ServerResponse,
  status: number,
  message: string,
) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ message }));
};

export const text = (res: ServerResponse, status: number, body: string) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(body);
};

export const binary = (
  res: ServerResponse,
  status: number,
  body: Buffer | string,
  contentType: string,
  extraHeaders?: Record<string, string>,
) => {
  res.statusCode = status;
  res.setHeader("Content-Type", contentType);
  if (extraHeaders !== undefined) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      res.setHeader(key, value);
    }
  }
  res.end(body);
};

export const escapeXml = (value: string) => {
  const table: Record<string, string> = {
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
  };
  return value.replace(/[<>&"]/g, (c) => table[c] ?? c);
};

export const makeSvg = (
  width: number,
  height: number,
  label: string,
  bgColor = "#5865f2",
): Buffer =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${bgColor}"/><text x="${width / 2}" y="${height * 0.65}" font-size="${Math.min(width, height) * 0.45}" text-anchor="middle" fill="white">${escapeXml(label)}</text></svg>`,
    "utf8",
  );

export const setTokenCookie = (res: ServerResponse, token: string) => {
  res.setHeader(
    "Set-Cookie",
    `token=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=1296000`,
  );
};

export const clearTokenCookie = (res: ServerResponse) => {
  res.setHeader(
    "Set-Cookie",
    "token=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
  );
};

export const cookieToken = (cookie: string | undefined): string | undefined => {
  if (cookie === undefined) return undefined;
  for (const part of cookie.split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === "token") return value.join("=");
  }
  return undefined;
};
