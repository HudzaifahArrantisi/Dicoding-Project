import { generateLlmReply } from "./llm-client";
import { buildConversationContext, type SessionTurn } from "./session-memory";
import { shouldRefuseMitraMessage } from "./guardrails";
import { matchFactualPattern } from "./word-loader";

const ambiguousReference = /\b(?:itu|tadi|tersebut|punya\s+saya|yang\s+tadi|barang\s+sisa|sisanya|jumlahnya|berapa\s+jumlah|gudang\s+saya)\b/i;

const GLUED_PHRASES: Array<[RegExp, string]> = [
  [/bulanlalu/gi, "bulan lalu"],
  [/bulankemarin/gi, "bulan kemarin"],
  [/bulankemaren/gi, "bulan kemarin"],
  [/bulanini/gi, "bulan ini"],
  [/minggulalu/gi, "minggu lalu"],
  [/mingguini/gi, "minggu ini"],
  [/hariini/gi, "hari ini"],
  [/tahunini/gi, "tahun ini"],
  [/rekapomset/gi, "rekap omset"],
  [/rekapomzet/gi, "rekap omset"],
  [/totalomset/gi, "total omset"],
  [/totalomzet/gi, "total omset"],
  [/pemasukansaya/gi, "pemasukan saya"],
  [/pendapatansaya/gi, "pendapatan saya"],
  [/omsetsaya/gi, "omset saya"],
  [/omzetsaya/gi, "omset saya"],
  [/penjualansaya/gi, "penjualan saya"],
  [/stoksaya/gi, "stok saya"],
  [/stksaya/gi, "stok saya"],
  [/gudangsaya/gi, "gudang saya"],
  [/laporansaya/gi, "laporan saya"],
  [/stoktoko/gi, "stok toko"],
  [/stokcabang/gi, "stok cabang"],
  [/stokpusat/gi, "stok pusat"],
  [/gudangpusat/gi, "gudang pusat"],
];

const SHORT_WORD_MAP: Record<string, string> = {
  brp: "berapa",
  brpa: "berapa",
  omzt: "omset",
  omst: "omset",
  omzet: "omset",
  pndptn: "pendapatan",
  pndpatan: "pendapatan",
  pmskn: "pemasukan",
  pmsukan: "pemasukan",
  pnjln: "penjualan",
  pnjualn: "penjualan",
  tgl: "tanggal",
  tggl: "tanggal",
  bln: "bulan",
  buln: "bulan",
  mgg: "minggu",
  mggu: "minggu",
  mnggu: "minggu",
  hr: "hari",
  hri: "hari",
  sm: "dan",
  sma: "dan",
  smpe: "sampai",
  smpai: "sampai",
  smp: "sampai",
  sd: "sampai",
  sy: "saya",
  sya: "saya",
  yg: "yang",
  skrg: "sekarang",
  skg: "sekarang",
  kmrn: "kemarin",
  kmren: "kemarin",
  krtis: "kritis",
  stk: "stok",
  totalkn: "totalkan",
  jmlhkn: "jumlahkan",
  htg: "hitung",
  htung: "hitung",
  oktbr: "oktober",
  nvbr: "november",
  dsmbr: "desember",
  desmbr: "desember",
};

/**
 * Normalisasi pra-routing (Robustness / Fault Tolerance):
 * Memecah kata operasional yang menyambung dan menormalkan singkatan/typo umum
 * bahasa Indonesia sebelum parser tanggal, bulan, dan intent dijalankan.
 * Tidak mengubah angka, kode PO, atau nama entitas asli secara destruktif.
 */
export function normalizeAssistantQuery(raw: string): string {
  if (!raw || !raw.trim()) return raw;
  let text = raw.trim();

  // 1. Pisahkan frasa yang sering diketik menyambung (contoh: "rekapomsetbulanlalu" -> "rekap omset bulan lalu")
  for (const [pattern, replacement] of GLUED_PHRASES) {
    text = text.replace(pattern, ` ${replacement} `);
  }

  // 2. Pisahkan rentang bulan tanpa spasi (contoh: "okt-des" -> "okt sampai des", "oktober-desember" -> "oktober sampai desember")
  text = text.replace(
    /\b(jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|jun(?:i)?|jul(?:i)?|agu(?:stus)?|sep(?:tember)?|okt(?:ober)?|nov(?:ember)?|des(?:ember)?)\s*[-–—]\s*(jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|jun(?:i)?|jul(?:i)?|agu(?:stus)?|sep(?:tember)?|okt(?:ober)?|nov(?:ember)?|des(?:ember)?)\b/gi,
    "$1 sampai $2",
  );

  // 3. Normalkan s/d -> sampai
  text = text.replace(/\bs\/d\b/gi, "sampai");

  // 4. Normalkan singkatan & typo umum per token kata (pertahankan kode PO-... dan angka)
  text = text.replace(/\b([a-zA-Z]{2,12})\b/g, (word) => {
    const mapped = SHORT_WORD_MAP[word.toLowerCase()];
    return mapped ?? word;
  });

  return text.replace(/\s+/g, " ").trim();
}

export function needsQueryRewrite(message: string, turns: SessionTurn[]): boolean {
  return turns.length > 0 && ambiguousReference.test(message);
}

export async function rewriteMitraQuery(message: string, turns: SessionTurn[], summary: string): Promise<string> {
  if (!needsQueryRewrite(message, turns)) return message;
  const rewritten = await generateLlmReply({
    systemPrompt: `Tulis ulang pesan terakhir mitra menjadi satu pertanyaan mandiri dalam bahasa Indonesia. Gunakan riwayat hanya untuk menyelesaikan rujukan. Jangan menambah fakta, angka, produk, atau instruksi baru. "Gudang saya" dan "stok saya" selalu stok cabang sendiri; "gudang pusat" adalah stok pusat. Balas hanya kalimat hasil tulis ulang.\nRingkasan: ${summary.slice(-1200)}\nRiwayat: ${buildConversationContext(turns)}`,
    userMessage: message,
  });
  if (!rewritten || rewritten.length > 500 || shouldRefuseMitraMessage(rewritten, null)) return message;
  if (matchFactualPattern("own_stock_patterns", message) && matchFactualPattern("central_stock_patterns", rewritten)) return message;
  if (matchFactualPattern("central_stock_patterns", message) && matchFactualPattern("own_stock_patterns", rewritten)) return message;
  return rewritten.replace(/^['"]|['"]$/g, "").trim() || message;
}
