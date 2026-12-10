// Files of the chat: uploads we send (public, unguessable links for Wazzup to download)
// and local copies of what clients send us (Wazzup's links are not guaranteed to live forever).
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { UserError } from "@/lib/lms/errors";
import { siteUrl } from "./settings";

export const MAX_UPLOAD = 16 * 1024 * 1024;
const MAX_MIRROR = 64 * 1024 * 1024;

export function mediaDir(): string {
  return process.env.MEDIA_DIR ?? path.join(process.cwd(), ".media");
}

const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", "3gp": "video/3gpp",
  mp3: "audio/mpeg", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", m4a: "audio/mp4", wav: "audio/wav", aac: "audio/aac", amr: "audio/amr",
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", txt: "text/plain; charset=utf-8",
};

export function mimeOf(name: string): string {
  return MIME[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
}

/** Wazzup message type for a file we send. */
export function kindOf(name: string): string {
  const m = mimeOf(name);
  return m.startsWith("image/") ? "image" : m.startsWith("video/") ? "video" : m.startsWith("audio/") ? "audio" : "document";
}

const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t",
  у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya", қ: "q", ғ: "g", ң: "n", ә: "a", ө: "o", ұ: "u", ү: "u", һ: "h", і: "i",
};

/** The name shown in the chat: the original, minus anything unsafe. */
function displayName(name: string): string {
  return name.normalize("NFC").replace(/[\\/\u0000-\u001f]+/g, "_").trim().slice(-120) || "file";
}

/** The name in the link: plain Latin letters only, so every downloader copes with the address. */
function urlName(name: string): string {
  const latin = [...name.normalize("NFC").toLowerCase()].map((ch) => TRANSLIT[ch] ?? ch).join("");
  const dot = latin.lastIndexOf(".");
  const ext = dot > 0 ? latin.slice(dot + 1).replace(/[^a-z0-9]/g, "").slice(0, 8) : "";
  const base = (dot > 0 ? latin.slice(0, dot) : latin).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file";
  return ext ? `${base}.${ext}` : base;
}

/** Stores an upload and returns the public link Wazzup will download it from. */
export async function saveUpload(file: File): Promise<{ url: string; fileName: string; type: string }> {
  if (file.size === 0) throw new UserError("Файл пустой");
  if (file.size > MAX_UPLOAD) throw new UserError("Файл больше 16 МБ — WhatsApp такой не примет");
  const token = randomBytes(16).toString("hex");
  const stored = urlName(file.name);
  const dir = path.join(mediaDir(), "out", token);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, stored), Buffer.from(await file.arrayBuffer()));
  return { url: `${siteUrl()}/m/${token}/${stored}`, fileName: displayName(file.name), type: kindOf(stored) };
}

/** Streams a stored file, or null if it does not exist. `rel` is relative to the media folder. */
export async function serveFile(rel: string, downloadName: string, inline = true): Promise<Response | null> {
  const root = mediaDir();
  const full = path.join(root, rel);
  if (!full.startsWith(root + path.sep)) return null;
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return null;
  // The list of known types has nothing a browser would execute (no html/svg/js); everything else downloads.
  const mime = mimeOf(downloadName);
  const show = inline && /^(image|video|audio)\/|^application\/pdf$/.test(mime);
  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(info.size),
      "Content-Disposition": `${show ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Copies an inbound file from Wazzup to our disk. Best effort; the original link stays as a fallback. */
export async function mirrorMedia(messageId: string): Promise<string | null> {
  const msg = await prisma.message.findUnique({ where: { id: messageId }, select: { out: true, contentUri: true, mediaPath: true, fileName: true } });
  if (!msg || msg.out || !msg.contentUri) return null;
  if (msg.mediaPath) return msg.mediaPath;
  try {
    const res = await fetch(msg.contentUri, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_MIRROR) return null;
    const rel = path.join("in", messageId);
    await mkdir(path.join(mediaDir(), "in"), { recursive: true });
    await writeFile(path.join(mediaDir(), rel), buf);
    await prisma.message.update({ where: { id: messageId }, data: { mediaPath: rel } });
    return rel;
  } catch (e) {
    console.error("[crm] could not copy media", messageId, e);
    return null;
  }
}
