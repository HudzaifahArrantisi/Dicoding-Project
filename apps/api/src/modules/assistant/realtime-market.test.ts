import { afterEach, describe, expect, it } from "bun:test";
import {
  clearRealtimeMarketCache,
  extractFoodCommodityName,
  formatRealtimeMarketPromptBlock,
  lookupRealtimeMarketData,
} from "./realtime-market";

const ENV_KEYS = [
  "TAVILY_API_KEY",
  "SERPER_API_KEY",
  "FOOD_PRICE_API_URL",
  "FOOD_PRICE_API_KEY",
] as const;

const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

afterEach(() => {
  clearRealtimeMarketCache();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe("Realtime Market & Food Commodity Lookup", () => {
  it("mengekstrak nama komoditas pangan Indonesia (termasuk typo cabe rawits)", () => {
    expect(extractFoodCommodityName("beraapaharga cabe rawits sekaanag ??")).toBe("cabai rawit");
    expect(extractFoodCommodityName("harga beras premium hari ini")).toBe("beras");
    expect(extractFoodCommodityName("berapa harga iphone 18 promax 2tb")).toBeNull();
  });

  it("mengambil data paralel dari Food Commodity API + Tavily Web Search dan memformat blok prompt", async () => {
    process.env.FOOD_PRICE_API_URL = "https://example.test/api/v1/harga-pangan/harga";
    process.env.FOOD_PRICE_API_KEY = "test-food-key";
    process.env.TAVILY_API_KEY = "test-tavily-key";
    delete process.env.SERPER_API_KEY;

    const mockFetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("harga-pangan")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                komoditas: "Cabai Rawit Merah",
                harga: 58500,
                satuan: "kg",
                provinsi: "DKI Jakarta",
                tanggal: "2026-12-15",
              },
              {
                komoditas: "Cabai Rawit Merah",
                harga: 49000,
                satuan: "kg",
                provinsi: "DKI Jakarta",
                tanggal: "2025-11-15",
              },
              {
                komoditas: "Beras Premium",
                harga: 16200,
                satuan: "kg",
                provinsi: "DKI Jakarta",
                tanggal: "2026-12-15",
              },
              {
                komoditas: "Bawang Merah",
                harga: 42000,
                satuan: "kg",
                provinsi: "DKI Jakarta",
                tanggal: "2026-12-15",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.tavily.com")) {
        return new Response(
          JSON.stringify({
            answer: "Harga cabai rawit merah nasional hari ini berkisar Rp 55.000 - Rp 62.000/kg.",
            results: [
              {
                title: "Panel Harga Pangan Bapanas",
                url: "https://panelharga.badanpangan.go.id",
                content: "Rata-rata harga cabai rawit merah Rp 58.500/kg.",
                published_date: "2026-12-15",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as unknown as typeof fetch;

    const res = await lookupRealtimeMarketData({
      query: "berapa harga cabe rawit sekarang",
      isFoodCommodity: true,
      provinceHint: "DKI Jakarta",
      fetchImpl: mockFetch,
    });

    expect(res.used_providers).toContain("food_commodity_api");
    expect(res.used_providers).toContain("tavily");
    const foodItems = res.items.filter((i) => i.source_type === "food_commodity_api");
    expect(foodItems).toHaveLength(3);
    expect(foodItems[0]?.title).toContain("Cabai Rawit Merah");
    expect(foodItems[0]?.price_rp).toBe(58500);
    expect(foodItems.some((i) => i.title.includes("Beras Premium"))).toBe(true);
    expect(foodItems.some((i) => i.title.includes("Bawang Merah"))).toBe(true);
    expect(res.cached).toBe(false);

    const block = formatRealtimeMarketPromptBlock(res);
    expect(block).toContain("<data_pasar_realtime>");
    expect(block).toContain("58500");

    // Panggilan kedua dengan query sama harus hit cache
    const cachedRes = await lookupRealtimeMarketData({
      query: "berapa harga cabe rawit sekarang",
      isFoodCommodity: true,
      provinceHint: "DKI Jakarta",
      fetchImpl: mockFetch,
    });
    expect(cachedRes.cached).toBe(true);
  });

  it("mendukung fallback ke Serper.dev jika TAVILY_API_KEY kosong", async () => {
    delete process.env.FOOD_PRICE_API_URL;
    delete process.env.TAVILY_API_KEY;
    process.env.SERPER_API_KEY = "test-serper-key";

    const mockFetch = (async () =>
      new Response(
        JSON.stringify({
          answerBox: { title: "Harga iPhone", snippet: "Estimasi mulai Rp 24.999.000" },
          organic: [{ title: "Info Harga", snippet: "Harga terbaru di Indonesia Rp 25.000.000" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;

    const res = await lookupRealtimeMarketData({
      query: "berapa harga iphone 18 promax 2tb",
      isFoodCommodity: false,
      fetchImpl: mockFetch,
    });

    expect(res.used_providers).toEqual(["serper"]);
    expect(res.items[0]?.snippet).toContain("24.999.000");
  });
});
