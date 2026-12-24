import { NextRequest, NextResponse } from "next/server";
import { safeExternalUrl } from "@/lib/format";

export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export async function POST(req: NextRequest) {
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
      if (!file.type.startsWith("image/")) {
        return NextResponse.json({ ok: false, error: "Only image files are supported" }, { status: 400 });
      }
      const pinForm = new FormData();
      pinForm.append("file", file, file.name || `${symbol.toLowerCase()}.png`);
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
      launchpad: "ProcureX V2/V3 · TEIZA NEXA",
    };

    const metaRes = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pinataJwt}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        pinataMetadata: { name: `procurex-${symbol.toLowerCase()}` },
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
