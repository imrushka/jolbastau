import { unstable_rethrow } from "next/navigation";
import { Prisma } from "@/generated/prisma/client";
import { AccessError } from "@/lib/lms/access";
import { UserError } from "@/lib/lms/errors";

export { UserError };

export type FormState = { error?: string; message?: string } | null;

/**
 * Wraps a server action so expected failures come back as `{ error }` for the form,
 * while redirect()/notFound() still propagate.
 */
export function formAction(fn: (fd: FormData) => Promise<FormState | void>) {
  return async (_prev: FormState, fd: FormData): Promise<FormState> => {
    try {
      return (await fn(fd)) ?? null;
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof UserError || e instanceof AccessError) return { error: e.message };
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === "P2002") return { error: "Такая запись уже существует" };
        if (e.code === "P2003" || e.code === "P2014") return { error: "Нельзя удалить: есть связанные записи" };
      }
      console.error(e);
      return { error: "Что-то пошло не так. Попробуйте ещё раз." };
    }
  };
}

export function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

export function req(fd: FormData, key: string, label: string): string {
  const v = str(fd, key);
  if (!v) throw new UserError(`Заполните поле «${label}»`);
  return v;
}

export function opt(fd: FormData, key: string): string | null {
  return str(fd, key) || null;
}

export function int(fd: FormData, key: string, { min = 0, label = key }: { min?: number; label?: string } = {}): number {
  const raw = str(fd, key);
  const n = raw === "" ? 0 : Number(raw);
  if (!Number.isInteger(n) || n < min) throw new UserError(`«${label}»: введите целое число ≥ ${min}`);
  return n;
}

export function bool(fd: FormData, key: string): boolean {
  const v = fd.get(key);
  return v === "on" || v === "true" || v === "1";
}

export function ints(fd: FormData, key: string): number[] {
  return fd.getAll(key).map(Number).filter((n) => Number.isInteger(n));
}

export function time(fd: FormData, key: string, label: string): string {
  const v = req(fd, key, label);
  if (!/^\d{2}:\d{2}$/.test(v)) throw new UserError(`«${label}»: формат ЧЧ:ММ`);
  return v;
}

export function date(fd: FormData, key: string, label: string): string {
  const v = req(fd, key, label);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new UserError(`«${label}»: неверная дата`);
  return v;
}
