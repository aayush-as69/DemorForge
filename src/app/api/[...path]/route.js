import { handle } from "@/server/api/index.js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const wrap = async (req, ctx) => {
  const { path } = await ctx.params;
  return handle(req, "/" + path.join("/"));
};
export const GET = wrap;
export const POST = wrap;
export const PUT = wrap;
export const PATCH = wrap;
export const DELETE = wrap;
