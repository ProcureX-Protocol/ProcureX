import { NextRequest, NextResponse } from "next/server";
import { safeExternalUrl } from "@/lib/format";

export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_UPLOADS_PER_WINDOW = 10;
const MAX_TRACKED_IPS = 500;

const uploadHitsByIp = new Map<string, number[]>();

function getClientIp(req: NextRequest): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;

  if (uploadHitsByIp.size >= MAX_TRACKED_IPS && !uploadHitsByIp.has(ip)) {
    for (const [key, timestamps] of uploadHitsByIp) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) uploadHitsByIp.delete(key);
      else uploadHitsByIp.set(key, fresh);
    }
    if (uploadHitsByIp.size >= MAX_TRACKED_IPS) {
      const oldestKey = uploadHitsByIp.keys().next().value;
      if (oldestKey) uploadHitsByIp.delete(oldestKey);
    }
  }

  const hits = (uploadHitsByIp.get(ip) ?? []).filter((ts) => ts > cutoff);
  if (hits.length >= MAX_UPLOADS_PER_WINDOW) {
    const retryAfterSec = Math.max(1, Math.ceil((hits[0] + RATE_WINDOW_MS - now) / 1000));
    uploadHitsByIp.set(ip, hits);
    return { allowed: false, retryAfterSec };
  }

  hits.push(now);
  uploadHitsByIp.set(ip, hits);
  return { allowed: true, retryAfterSec: 0 };
}

function isAllowedOrigin(req: NextRequest): boolean {
  const reqHost = req.headers.get("host")?.toLowerCase() ?? "";
  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const hasPinata = Boolean(process.env.PINATA_JWT?.trim());

  const candidate = origin || referer;
  if (!candidate) {
    // Require Origin/Referer whenever Pinata quota is active to block unauthenticated script abuse
    return !hasPinata;
  }
  try {
    const parsed = new URL(candidate);
    const candHost = parsed.host.toLowerCase();
    if (reqHost && candHost === reqHost) return true;
    const hostname = parsed.hostname.toLowerCase();
    return hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // GIF: 47 49 46 38 (GIF8)
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return "image/gif";
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export async function POST(req: NextRequest) {
  if (!isAllowedOrigin(req)) {
    return NextResponse.json({ ok: false, error: "Forbidden origin" }, { status: 403 });
  }

  const rate = checkRateLimit(getClientIp(req));
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many uploads. Please wait before trying again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  try {
    const form = await req.formData();
    const name = String(form.get("name") || "").trim().slice(0, 48);
    const symbol = String(form.get("symbol") || "").trim().toUpperCase().slice(0, 12);
    const description = String(form.get("description") || "").trim().slice(0, 220);
    const rawWebsite = String(form.get("website") || "").trim().slice(0, 120);
    const website = safeExternalUrl(rawWebsite) ?? "";
    const twitter = String(form.get("twitter") || "").trim().slice(0, 80);
    const telegram = String(form.get("telegram") || "").trim().slice(0, 80);
    const file = form.get("file");

    if (!name || !symbol) {
      return NextResponse.json({ ok: false, error: "Name and symbol are required" }, { status: 400 });
    }

    const pinataJwt = process.env.PINATA_JWT?.trim();
    const gatewayBase = (process.env.NEXT_PUBLIC_IPFS_GATEWAY || "https://gateway.pinata.cloud/ipfs/").replace(/\/+$/, "");

    // Fallback: compact inline JSON metadata (<= 240 chars) when PINATA_JWT is not configured
    if (!pinataJwt) {
      const compactObj: Record<string, string> = {};
      if (description) compactObj.d = description;
      if (website) compactObj.w = website;
      if (twitter) compactObj.x = twitter;
      if (telegram) compactObj.t = telegram;
      let metadataUri = JSON.stringify(compactObj);
      if (metadataUri.length > 240) {
        metadataUri = JSON.stringify({ d: description.slice(0, 180) });
      }
      return NextResponse.json({
        ok: true,
        mode: "inline",
        metadataUri,
        imageUri: null,
        gatewayUrl: null,
      });
    }

    // 1. Pin image file to Pinata IPFS if supplied
    let imageUri: string | null = null;
    if (file && file instanceof File && file.size > 0) {
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json({ ok: false, error: "Image must be under 2 MB" }, { status: 400 });
      }
      if (file.type === "image/svg+xml" || !file.type.startsWith("image/")) {
        return NextResponse.json(
          { ok: false, error: "Only PNG, JPEG, GIF, or WebP images are supported" },
          { status: 400 }
        );
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const detectedMime = detectImageMime(bytes);
      if (!detectedMime) {
        return NextResponse.json(
          { ok: false, error: "Invalid image binary signature (PNG, JPEG, GIF, or WebP only)" },
          { status: 400 }
        );
      }
      const pinForm = new FormData();
      const safeFile = new File([bytes], file.name || `${symbol.toLowerCase()}.png`, {
        type: detectedMime,
      });
      pinForm.append("file", safeFile);
      const imgRes = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
        method: "POST",
        headers: { Authorization: `Bearer ${pinataJwt}` },
        body: pinForm,
      });
      if (!imgRes.ok) {
        return NextResponse.json({ ok: false, error: "Pinata image upload failed" }, { status: 502 });
      }
      const imgJson = (await imgRes.json()) as { IpfsHash?: string };
      if (imgJson.IpfsHash) {
        imageUri = `ipfs://${imgJson.IpfsHash}`;
      }
    }

    // 2. Pin metadata JSON to Pinata IPFS
    const metadata = {
      name,
      symbol,
      description,
      image: imageUri,
      external_url: website || undefined,
      socials: {
        website: website || undefined,
        twitter: twitter || undefined,
        telegram: telegram || undefined,
      },
      launchpad: "Swiez V2.10/V3 · TEIZA NEXA",
    };

    const metaRes = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pinataJwt}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        pinataMetadata: { name: `swiez-${symbol.toLowerCase()}` },
        pinataContent: metadata,
      }),
    });

    if (!metaRes.ok) {
      return NextResponse.json({ ok: false, error: "Pinata metadata upload failed" }, { status: 502 });
    }
    const metaJson = (await metaRes.json()) as { IpfsHash?: string };
    if (!metaJson.IpfsHash) {
      return NextResponse.json({ ok: false, error: "Pinata did not return CID" }, { status: 502 });
    }

    const metadataUri = `ipfs://${metaJson.IpfsHash}`;
    return NextResponse.json({
      ok: true,
      mode: "pinata",
      metadataUri,
      imageUri,
      gatewayUrl: `${gatewayBase}/${metaJson.IpfsHash}`,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 }
    );
  }
}
