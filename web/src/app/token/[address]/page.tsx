import type { Metadata } from "next";
import { Suspense } from "react";
import { ProcureXApp } from "@/components/ProcureXApp";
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
      const title = `${item.name} ($${item.symbol}) · ProcureX`;
      const description =
        item.meta.description ||
        `Trade ${item.symbol} / MYRC on ProcureX with 70% MYRC creator fees and 0.00% graduation drop on TEIZA NEXA.`;
      return {
        title,
        description,
        openGraph: {
          title,
          description,
          type: "website",
        },
        twitter: {
          card: "summary",
          title,
          description,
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
