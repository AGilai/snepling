import { createServerFn } from "@tanstack/react-start";

type AlertItem = { title: string; description: string; publishedAt: string; area: string; kind: string };
type AlertResult = { status: "ok" | "unavailable"; alerts: AlertItem[]; checkedAt: string; sourceUrl: string; message?: string };
const SOURCE = "https://ims.gov.il/he/RSS_ForecastAlerts";

const decodeEntities = (value: string) => value
  .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const clean = (value: string) => decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const tag = (xml: string, name: string) => clean(xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"))?.[1] ?? "");

export const getOfficialAlerts = createServerFn({ method: "GET" }).handler(async (): Promise<AlertResult> => {
  const checkedAt = new Date().toISOString();
  try {
    const catalogResponse = await fetch("https://ims.gov.il/he/rss_data/", { headers: { Accept: "application/json", "User-Agent": "Snappeling-Israel/1.0" }, signal: AbortSignal.timeout(8000) });
    if (!catalogResponse.ok) throw new Error(`IMS catalog ${catalogResponse.status}`);
    const catalog = await catalogResponse.json() as { data?: { alert?: Record<string, Record<string, { file_path?: string }>> } };
    const feeds = Object.entries(catalog.data?.alert ?? {}).flatMap(([area, kinds]) => Object.entries(kinds).filter(([kind]) => ["flood", "storm", "general", "fire"].includes(kind)).map(([kind, item]) => ({ area, kind, path: item.file_path })));
    const results = await Promise.all(feeds.map(async (feed) => {
      if (!feed.path) return [];
      const response = await fetch(new URL(feed.path, "https://ims.gov.il").toString(), { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return [];
      const xml = await response.text();
      return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((match) => { const itemXml = match[1] ?? ""; return { title: tag(itemXml, "title"), description: tag(itemXml, "description"), publishedAt: tag(itemXml, "pubDate"), area: feed.area, kind: feed.kind }; });
    }));
    const unique = Array.from(new Map(results.flat().map((item) => [`${item.title}-${item.description}`, item])).values()).sort((a,b) => Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
    return { status: "ok", alerts: unique, checkedAt, sourceUrl: SOURCE };
  } catch (error) {
    console.error("IMS alerts request failed", error);
    return { status: "unavailable", alerts: [], checkedAt, sourceUrl: SOURCE, message: "לא הצלחנו לקבל כעת נתונים מהשירות המטאורולוגי." };
  }
});
