import type { MetadataRoute } from "next";
import { fetchLiveLaunches } from "@/lib/onchain";

export const dynamic = "force-dynamic";

const BASE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://procurex.teiza").replace(/\/+$/, "");

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${BASE_URL}/`, lastModified: now, changeFrequency: "hourly", priority: 1 },
    { url: `${BASE_URL}/app`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${BASE_URL}/docs`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${BASE_URL}/llms.txt`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${BASE_URL}/llms-full.txt`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
  ];

  try {
    const launches = await fetchLiveLaunches();
    const tokenEntries: MetadataRoute.Sitemap = launches.map((item) => ({
      url: `${BASE_URL}/token/${item.token}`,
      lastModified: item.createdAt ? new Date(item.createdAt * 1000) : now,
      changeFrequency: "hourly",
      priority: 0.7,
    }));
    return [...staticEntries, ...tokenEntries];
  } catch {
    return staticEntries;
  }
}
