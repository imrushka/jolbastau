import { serveFile } from "@/lib/crm/media";

/**
 * Public link to a file a manager is sending: Wazzup downloads it from here.
 * The 32-character random token in the address is the only key.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string; name: string }> }) {
  const { token, name } = await ctx.params;
  if (!/^[0-9a-f]{32}$/.test(token) || name.includes("/") || name.includes("\\") || name.startsWith(".")) return new Response("not found", { status: 404 });
  return (await serveFile(`out/${token}/${name}`, name, false)) ?? new Response("not found", { status: 404 });
}
