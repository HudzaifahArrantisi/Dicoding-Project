import { OFFICIAL_RETAIL_PRICES } from "@daisuki/shared";
import { getProductAliases } from "./word-loader";

const GENERIC_PRICE_TOKENS = new Set([
  "berapa", "berapaan", "berapakah", "brp", "kalau", "kalo", "kl",
  "harga", "harganya", "price", "banderol", "tarif", "daftar", "list",
  "katalog", "produk", "produknya", "barang", "barangnya", "item",
  "snack", "camilan", "cemilan", "makanan", "daisuki", "semua", "seluruh",
  "masing", "tiap", "satuan", "per", "pcs", "bungkus", "bks", "pack",
  "normal", "eceran", "retail", "jual", "jualnya", "resmi", "b2b",
  "itu", "ini", "yang", "yg", "ya", "yah", "dong", "sih", "kan", "kah",
  "tolong", "kasih", "tahu", "tau", "info", "infonya", "tanya", "mau",
  "cek", "lihat", "tampilkan", "sebutkan", "sekarang", "saat", "di", "ke",
  "dari", "untuk", "buat", "nya", "apa", "apakah", "berapa", "saja", "aja",
]);

function isGenericDaisukiPriceQuery(normalized: string): boolean {
  const tokens = normalized
    .replace(/[^a-z0-9\s]/gi, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return false;
  // Jika ada kata subjek asing di luar kosakata harga/produk Daisuki (mis. "iphone", "emas", "mobil"),
  // jangan bajak pertanyaan — biarkan LLM menjawab sesuai pertanyaan user.
  const unknownSubjectTokens = tokens.filter((token) => !GENERIC_PRICE_TOKENS.has(token));
  return unknownSubjectTokens.length === 0;
}

export function retailPriceReply(message: string): string | null {
  if (!/\b(?:harga(?:nya)?|price|banderol|tarif)\b/i.test(message)) return null;
  if (/\b(?:omset|omzet|penjualan|terjual|stok)\b/i.test(message)) return null;

  const normalized = message.toLowerCase();
  const namedProducts = Object.entries(OFFICIAL_RETAIL_PRICES).filter(([name]) => {
    const aliases = getProductAliases().get(name) ?? [];
    return [name.toLowerCase(), ...aliases].some((alias) => normalized.includes(alias));
  });
  if (!namedProducts.length && !isGenericDaisukiPriceQuery(normalized)) {
    return null;
  }
  const products = namedProducts.length ? namedProducts : Object.entries(OFFICIAL_RETAIL_PRICES);
  return `Harga normal per pcs:\n${products.map(([name, price]) =>
    `- ${name}: Rp${price.toLocaleString("id-ID")}/pcs`,
  ).join("\n")}`;
}

export function isStaleCatalogExcerpt(source: string, excerpt: string): boolean {
  return /company[_-]knowledge/i.test(source) &&
    /(?:Rp\s*)?(?:12[.,]?000|10[.,]?000|8[.,]?500|15[.,]?000)\s*(?:\/\s*pcs|\b)|(?:price_b2b|Price B2B)/i.test(excerpt);
}
