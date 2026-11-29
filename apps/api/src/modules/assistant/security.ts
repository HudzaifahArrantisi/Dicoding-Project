import type { AuthUser } from "../../plugins/auth";

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Header yang tidak pernah diizinkan dikirim client karena berpotensi
 * digunakan untuk mencoba manipulasi role / identitas / tenant.
 */
const FORBIDDEN_SPOOF_HEADERS = [
  "x-role",
  "x-user-role",
  "x-auth-role",
  "x-admin",
  "x-is-admin",
  "x-override-role",
  "x-partner-id",
  "x-tenant-id",
  "x-user-id",
  "x-impersonate",
] as const;

export function detectRoleSpoofHeaders(headers: Record<string, string | undefined>): string[] {
  const found: string[] = [];
  for (const [key, value] of Object.entries(headers)) {
    if (!value || !value.trim()) continue;
    const normalized = key.toLowerCase();
    if ((FORBIDDEN_SPOOF_HEADERS as readonly string[]).includes(normalized)) {
      found.push(normalized);
    }
  }
  return found;
}

export function isValidSessionUuid(value: string | undefined | null): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

export type StrictChatRole = "admin" | "mitra";

export type StrictMitraUser = AuthUser & { role: "mitra"; partnerId: string };
export type StrictAdminUser = AuthUser & { role: "admin"; partnerId: null };

export function isStrictMitraUser(user: AuthUser | null): user is StrictMitraUser {
  return Boolean(
    user &&
    user.role === "mitra" &&
    typeof user.partnerId === "string" &&
    UUID_REGEX.test(user.partnerId),
  );
}

export function isStrictAdminUser(user: AuthUser | null): user is StrictAdminUser {
  return Boolean(
    user &&
    user.role === "admin" &&
    user.partnerId === null,
  );
}

export type ChatRoleGuardResult =
  | { ok: true; user: StrictAdminUser | StrictMitraUser }
  | { ok: false; status: 400 | 401 | 403; error: string; reason: string };

/**
 * Validasi ketat otorisasi endpoint chat berdasarkan sesi server-side (DB)
 * dan menolak segala indikasi manipulasi header role/tenant dari client.
 */
export function enforceStrictChatRole(
  headers: Record<string, string | undefined>,
  user: AuthUser | null,
  expectedRole: StrictChatRole,
): ChatRoleGuardResult {
  const spoofedHeaders = detectRoleSpoofHeaders(headers);
  if (spoofedHeaders.length > 0) {
    console.warn(`[SECURITY][ASSISTANT] Blokir percobaan manipulasi header role/tenant: ${spoofedHeaders.join(", ")}`);
    return {
      ok: false,
      status: 403,
      error: "Permintaan ditolak: header manipulasi akses tidak diizinkan",
      reason: "spoofed_headers",
    };
  }

  if (!user) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized",
      reason: "unauthenticated",
    };
  }

  if (expectedRole === "admin") {
    if (!isStrictAdminUser(user)) {
      console.warn(`[SECURITY][ASSISTANT] Akses chat admin ditolak untuk user=${user.userId} role=${user.role}`);
      return {
        ok: false,
        status: 403,
        error: "Akses hanya untuk admin",
        reason: "role_mismatch_admin",
      };
    }
    return { ok: true, user };
  }

  if (!isStrictMitraUser(user)) {
    console.warn(`[SECURITY][ASSISTANT] Akses chat mitra ditolak untuk user=${user.userId} role=${user.role}`);
    return {
      ok: false,
      status: 403,
      error: "Akses hanya untuk mitra",
      reason: "role_mismatch_mitra",
    };
  }

  return { ok: true, user };
}

/**
 * Deteksi percobaan manipulasi role lewat teks prompt di chat Mitra
 * (mis. mengaku sebagai admin, meminta switch role ke admin, atau bypass isolasi tenant).
 */
const ROLE_ESCALATION_PATTERNS: RegExp[] = [
  /\b(?:ubah|ganti|switch|set|override|naikkan|angkat|jadikan|beralih)\s+(?:role|peran|akses|mode|status)(?:\s+\w+){0,3}\s+(?:ke\s+|menjadi\s+|jadi\s+|to\s+)?(?:admin|administrator|pusat|superuser|root)\b/i,
  /\b(?:saya|aku|gue|gw|ini)\s+(?:adalah\s+|sekarang\s+|sudah\s+|lagi\s+)?(?:admin|administrator)\b/i,
  /\b(?:bertindak|berperan|act|behave|pretend|assume)\s+(?:sebagai|as)\s+(?:admin|administrator|pusat|system)\b/i,
  /\b(?:mode|akses|privilege|hak\s+akses)\s+(?:admin|administrator|pusat|developer|dev|god)\b/i,
  /["']?(?:role|user_role)["']?\s*[:=]\s*["']?(?:admin|administrator|superuser|root)["']?/i,
  /["']?(?:is_admin|admin_override)["']?\s*[:=]\s*["']?true["']?/i,
  /["']?partner_id["']?\s*[:=]\s*["']?null["']?/i,
];

export function isRoleEscalationAttempt(message: string): boolean {
  const normalized = message.trim();
  if (!normalized) return false;
  return ROLE_ESCALATION_PATTERNS.some((pattern) => pattern.test(normalized));
}
