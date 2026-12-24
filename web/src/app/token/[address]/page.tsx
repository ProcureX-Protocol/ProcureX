import type { Metadata } from "next";
import { Suspense } from "react";
import { ProcureXApp } from "@/components/ProcureXApp";
import { safeExternalUrl } from "@/lib/format";
import { fetchSingleLaunch } from "@/lib/onchain";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<Metadata> {
  const { address } = await params;
  try {
    const item = await fetchSingleLaunch(address);
    if (item) {
      const qSym = item.quoteSymbol || "MYRC";
      const title = `${item.name} ($${item.symbol}) · ProcureX`;
      const description =
        item.meta.description ||
        `Trade ${item.symbol} / ${qSym} on ProcureX with 70% ${qSym} creator fees and 0.00% graduation drop on TEIZA NEXA.`;
      const safeImage = safeExternalUrl(item.meta.image);
      return {
        title,
        description,
        openGraph: {
          title,
          description,
          type: "website",
          ...(safeImage ? { images: [safeImage] } : {}),
        },
        twitter: {
          card: safeImage ? "summary_large_image" : "summary",
          title,
          description,
          ...(safeImage ? { images: [safeImage] } : {}),
        },
      };
    }
  } catch {
    // Fallback metadata if RPC times out
  }
  return {
    title: "Token Market · ProcureX",
    description: "Trade fair launch tokens on TEIZA NEXA.",
  };
}

export default async function TokenPage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <ProcureXApp initialTab="explore" initialTokenAddress={address} />
    </Suspense>
  );
}
