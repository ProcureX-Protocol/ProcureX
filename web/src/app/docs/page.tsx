import type { Metadata } from "next";
import { DocsView } from "@/components/DocsView";

export const metadata: Metadata = {
  title: "Docs, llms.txt & MCP | Swiez",
  description:
    "Live TEIZA NEXA Devnet contract addresses, StableSwap A=50 and Launchpad V2.10 multi-quote mechanics, security audit, llms.txt index, and non-custodial MCP server documentation.",
};

export default function DocsPage() {
  return <DocsView />;
}
