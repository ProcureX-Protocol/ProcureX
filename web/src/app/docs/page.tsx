import type { Metadata } from "next";
import { DocsView } from "@/components/DocsView";

export const metadata: Metadata = {
  title: "Docs, llms.txt & MCP | ProcureX",
  description:
    "Live TEIZA NEXA Devnet contract addresses, StableSwap and Launchpad V2.6 mechanics, llms.txt index, and non-custodial MCP server documentation.",
};

export default function DocsPage() {
  return <DocsView />;
}
