import { NextRequest, NextResponse } from "next/server";
import { buildLlmsFullTxt } from "@/lib/protocolDocs";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const body = buildLlmsFullTxt(req.nextUrl.origin);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
