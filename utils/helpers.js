/**
 * Shared utility helpers for drishya (Second Brain).
 * Pure ES module functions with zero external dependencies.
 */

export const DEFAULT_TAGS = [
  "Technology",
  "Programming",
  "AI/ML",
  "Finance",
  "Learning",
  "Research",
  "Ideas"
];

const RESTRICTED_PROTOCOLS = new Set([
  "chrome:",
  "chrome-extension:",
  "edge:",
  "about:",
  "devtools:",
  "view-source:",
  "moz-extension:",
  "javascript:",
  "data:"
]);

/**
 * Generates a unique resource identifier using Web Crypto when available.
 * @returns {string}
 */
export function generateId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `res_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Checks whether a URL belongs to an internal/restricted browser page.
 * @param {string | undefined | null} url
 * @returns {boolean}
 */
export function isRestrictedUrl(url) {
  if (!url || typeof url !== "string") {
    return true;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return RESTRICTED_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return true;
  }
}

/**
 * Validates that a URL uses http: or https: before rendering clickable links.
 * Prevents javascript: or data: URI injection.
 * @param {string | undefined | null} url
 * @returns {boolean}
 */
export function isSafeHttpUrl(url) {
  if (!url || typeof url !== "string") {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    const protocol = parsed.protocol.toLowerCase();
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Extracts a clean hostname without leading "www.".
 * @param {string | undefined | null} url
 * @returns {string}
 */
export function extractDomain(url) {
  if (!url || typeof url !== "string") {
    return "note";
  }
  try {
    const parsed = new URL(url.trim());
    if (!parsed.hostname) {
      return parsed.protocol.replace(":", "") || "note";
    }
    return parsed.hostname.replace(/^www\./i, "");
  } catch {
    return "note";
  }
}

/**
 * Normalizes a URL for consistent duplicate comparison.
 * @param {string | undefined | null} url
 * @returns {string}
 */
export function normalizeUrl(url) {
  if (!url || typeof url !== "string") {
    return "";
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return "";
  }
  try {
    const parsed = new URL(trimmed);
    // Normalize hostname casing and strip trailing slash on non-root paths
    const pathname =
      parsed.pathname.length > 1 && parsed.pathname.endsWith("/")
        ? parsed.pathname.slice(0, -1)
        : parsed.pathname;
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return trimmed.toLowerCase();
  }
}

/**
 * Normalizes selected text for whitespace-insensitive duplicate checks.
 * @param {string | undefined | null} text
 * @returns {string}
 */
export function normalizeText(text) {
  if (!text || typeof text !== "string") {
    return "";
  }
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Cleans and validates a single tag string.
 * @param {string | unknown} tag
 * @returns {string}
 */
export function sanitizeTag(tag) {
  if (typeof tag !== "string") {
    return "";
  }
  return tag.replace(/\s+/g, " ").trim().slice(0, 32);
}

/**
 * Deduplicates and sanitizes an array of tags (case-insensitive deduplication).
 * @param {unknown} tags
 * @returns {string[]}
 */
export function sanitizeTags(tags) {
  if (!Array.isArray(tags)) {
    return [];
  }
  const seen = new Set();
  const result = [];
  for (const item of tags) {
    const clean = sanitizeTag(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

/**
 * Truncates text cleanly with an ellipsis.
 * @param {string | undefined | null} text
 * @param {number} maxLength
 * @returns {string}
 */
export function truncateText(text, maxLength = 140) {
  if (!text || typeof text !== "string") {
    return "";
  }
  const clean = text.trim();
  if (clean.length <= maxLength) {
    return clean;
  }
  return `${clean.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/**
 * Formats a timestamp into a short readable date (e.g., "Dec 9, 2026").
 * @param {number} timestamp
 * @returns {string}
 */
export function formatDate(timestamp) {
  const num = Number(timestamp);
  if (!Number.isFinite(num) || num <= 0) {
    return "Unknown date";
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(num));
}

/**
 * Formats a timestamp into a compact relative label with fallback to date.
 * @param {number} timestamp
 * @returns {string}
 */
export function formatRelativeTime(timestamp) {
  const num = Number(timestamp);
  if (!Number.isFinite(num) || num <= 0) {
    return "Unknown";
  }
  const diffMs = Date.now() - num;
  if (diffMs < 0) {
    return formatDate(num);
  }
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(num);
}

/**
 * Normalizes an arbitrary/partial object into the canonical resource schema.
 * Protects against missing or malformed stored data.
 * @param {Record<string, unknown>} raw
 * @returns {object | null}
 */
export function normalizeResource(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const now = Date.now();
  const rawUrl = typeof raw.url === "string" ? raw.url.trim() : "";
  const url = isSafeHttpUrl(rawUrl) ? rawUrl.slice(0, 2048) : "";
  const selectedText =
    typeof raw.selectedText === "string" ? raw.selectedText.trim().slice(0, 200000) : "";
  const notes = typeof raw.notes === "string" ? raw.notes.slice(0, 50000) : "";
  const rawTitle = typeof raw.title === "string" ? raw.title.trim().slice(0, 240) : "";
  const domain =
    typeof raw.domain === "string" && raw.domain.trim()
      ? raw.domain.trim()
      : extractDomain(url);

  const title = rawTitle || (url ? domain : "Untitled Note");
  const maxTimestamp = 8640000000000000;
  const createdCandidate = Number(raw.createdAt);
  const updatedCandidate = Number(raw.updatedAt);
  const createdAt =
    Number.isFinite(createdCandidate) && createdCandidate > 0 && createdCandidate <= maxTimestamp
      ? createdCandidate
      : now;
  const updatedAt =
    Number.isFinite(updatedCandidate) && updatedCandidate > 0 && updatedCandidate <= maxTimestamp
      ? updatedCandidate
      : createdAt;

  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : generateId(),
    title,
    url,
    domain,
    selectedText,
    notes,
    tags: sanitizeTags(raw.tags),
    favorite: Boolean(raw.favorite),
    createdAt,
    updatedAt
  };
}

/**
 * Creates a debounced version of a function.
 * @param {Function} fn
 * @param {number} waitMs
 * @returns {Function}
 */
export function debounce(fn, waitMs = 300) {
  let timerId = null;
  return (...args) => {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
    timerId = setTimeout(() => {
      timerId = null;
      fn(...args);
    }, waitMs);
  };
}
