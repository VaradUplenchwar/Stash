/**
 * Chrome Storage utility module for drishya (Second Brain).
 * All persistence uses chrome.storage.local — no remote backend or sync.
 */

import {
  DEFAULT_TAGS,
  extractDomain,
  generateId,
  isSafeHttpUrl,
  normalizeResource,
  normalizeText,
  normalizeUrl,
  sanitizeTag,
  sanitizeTags
} from "./helpers.js";

export const STORAGE_KEYS = {
  RESOURCES: "drishya_resources",
  TAGS: "drishya_tags",
  SETTINGS: "drishya_settings"
};

export const DEFAULT_SETTINGS = {
  confirmDelete: true,
  defaultSort: "newest"
};

// Serialize storage write operations within the current execution context
let writeQueue = Promise.resolve();

function enqueueWrite(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

/**
 * Safely reads keys from chrome.storage.local.
 * @param {string | string[] | null} keys
 * @returns {Promise<Record<string, unknown>>}
 */
async function storageGet(keys) {
  try {
    return await chrome.storage.local.get(keys);
  } catch (error) {
    console.error("[drishya] Failed to read from chrome.storage.local:", error);
    throw new Error("Unable to access local storage.");
  }
}

/**
 * Safely writes key-value pairs to chrome.storage.local.
 * @param {Record<string, unknown>} items
 * @returns {Promise<void>}
 */
async function storageSet(items) {
  try {
    await chrome.storage.local.set(items);
  } catch (error) {
    console.error("[drishya] Failed to write to chrome.storage.local:", error);
    throw new Error("Unable to save changes to local storage.");
  }
}

/**
 * Ensures default tags and settings exist in storage on first run.
 * @returns {Promise<void>}
 */
export async function initializeStorage() {
  return enqueueWrite(async () => {
    const data = await storageGet([
      STORAGE_KEYS.RESOURCES,
      STORAGE_KEYS.TAGS,
      STORAGE_KEYS.SETTINGS
    ]);

    const updates = {};

    if (!Array.isArray(data[STORAGE_KEYS.RESOURCES])) {
      updates[STORAGE_KEYS.RESOURCES] = [];
    }

    if (!Array.isArray(data[STORAGE_KEYS.TAGS])) {
      updates[STORAGE_KEYS.TAGS] = [...DEFAULT_TAGS];
    }

    if (!data[STORAGE_KEYS.SETTINGS] || typeof data[STORAGE_KEYS.SETTINGS] !== "object") {
      updates[STORAGE_KEYS.SETTINGS] = { ...DEFAULT_SETTINGS };
    }

    if (Object.keys(updates).length > 0) {
      await storageSet(updates);
    }
  });
}

/**
 * Retrieves all saved resources, filtering out any malformed entries.
 * @returns {Promise<Array<object>>}
 */
export async function getResources() {
  const data = await storageGet(STORAGE_KEYS.RESOURCES);
  const rawList = data[STORAGE_KEYS.RESOURCES];
  if (!Array.isArray(rawList)) {
    return [];
  }
  const normalized = [];
  for (const item of rawList) {
    const clean = normalizeResource(item);
    if (clean) {
      normalized.push(clean);
    }
  }
  return normalized;
}

/**
 * Retrieves the tag catalog, initializing with defaults if missing.
 * @returns {Promise<string[]>}
 */
export async function getTags() {
  const data = await storageGet(STORAGE_KEYS.TAGS);
  const rawTags = data[STORAGE_KEYS.TAGS];
  if (!Array.isArray(rawTags)) {
    return [...DEFAULT_TAGS];
  }
  return sanitizeTags(rawTags);
}

/**
 * Merges new tags into the stored tag catalog if they do not exist yet.
 * @param {string[]} currentCatalog
 * @param {string[]} incomingTags
 * @returns {string[]}
 */
function mergeCatalogTags(currentCatalog, incomingTags) {
  return sanitizeTags([...currentCatalog, ...incomingTags]);
}

/**
 * Finds an existing duplicate resource.
 * - If selectedText is provided: matches same normalized URL + same normalized selectedText.
 * - If selectedText is empty: matches same normalized URL with empty selectedText.
 * @param {Array<object>} resources
 * @param {string} url
 * @param {string} selectedText
 * @returns {object | null}
 */
export function findDuplicateResource(resources, url, selectedText = "") {
  const normUrl = normalizeUrl(url);
  const normText = normalizeText(selectedText);

  if (!normUrl) {
    return null;
  }

  return (
    resources.find((item) => {
      if (normalizeUrl(item.url) !== normUrl) {
        return false;
      }
      const itemText = normalizeText(item.selectedText);
      if (normText) {
        return itemText === normText;
      }
      return itemText === "";
    }) || null
  );
}

/**
 * Finds a saved page-level resource matching the given URL.
 * @param {Array<object>} resources
 * @param {string} url
 * @returns {object | null}
 */
export function findPageResourceByUrl(resources, url) {
  const normUrl = normalizeUrl(url);
  if (!normUrl) {
    return null;
  }
  const exactPage = resources.find(
    (item) => normalizeUrl(item.url) === normUrl && normalizeText(item.selectedText) === ""
  );
  return exactPage || null;
}

/**
 * Creates and persists a new knowledge resource.
 * @param {object} input
 * @param {{ allowDuplicate?: boolean }} options
 * @returns {Promise<{ ok: boolean, resource?: object, duplicate?: boolean, existing?: object }>}
 */
export async function saveResource(input, options = {}) {
  const { allowDuplicate = false } = options;

  return enqueueWrite(async () => {
    const resources = await getResources();
    const tagsCatalog = await getTags();

    const url = typeof input?.url === "string" ? input.url.trim() : "";
    if (url && !isSafeHttpUrl(url)) {
      throw new Error("Only http and https webpage URLs can be saved.");
    }
    const selectedText =
      typeof input?.selectedText === "string" ? input.selectedText.trim().slice(0, 200000) : "";
    const notes = typeof input?.notes === "string" ? input.notes.trim().slice(0, 50000) : "";
    const titleInput =
      typeof input?.title === "string" ? input.title.trim().slice(0, 240) : "";

    if (!url && !selectedText && !notes && !titleInput) {
      throw new Error("Cannot save an empty resource.");
    }

    if (!allowDuplicate && url) {
      const existing = findDuplicateResource(resources, url, selectedText);
      if (existing) {
        return { ok: false, duplicate: true, existing };
      }
    }

    const now = Date.now();
    const cleanTags = sanitizeTags(input?.tags);
    const domain = extractDomain(url);
    const newResource = {
      id: generateId(),
      title: titleInput || (url ? domain : "Untitled Note"),
      url,
      domain,
      selectedText,
      notes,
      tags: cleanTags,
      favorite: Boolean(input?.favorite),
      createdAt: now,
      updatedAt: now
    };

    const nextResources = [newResource, ...resources];
    const nextTags = mergeCatalogTags(tagsCatalog, cleanTags);

    await storageSet({
      [STORAGE_KEYS.RESOURCES]: nextResources,
      [STORAGE_KEYS.TAGS]: nextTags
    });

    return { ok: true, resource: newResource };
  });
}

/**
 * Updates an existing resource by ID.
 * @param {string} id
 * @param {object} updates
 * @returns {Promise<{ ok: boolean, resource?: object }>}
 */
export async function updateResource(id, updates) {
  return enqueueWrite(async () => {
    const resources = await getResources();
    const tagsCatalog = await getTags();
    const index = resources.findIndex((item) => item.id === id);

    if (index === -1) {
      return { ok: false };
    }

    const current = resources[index];
    const nextUrl =
      typeof updates.url === "string" ? updates.url.trim() : current.url;
    if (nextUrl && !isSafeHttpUrl(nextUrl)) {
      throw new Error("Only http and https webpage URLs can be saved.");
    }
    const nextTags =
      updates.tags !== undefined ? sanitizeTags(updates.tags) : current.tags;
    const nextTitle =
      typeof updates.title === "string"
        ? updates.title.trim().slice(0, 240) || (nextUrl ? extractDomain(nextUrl) : "Untitled Note")
        : current.title;

    const updated = {
      ...current,
      title: nextTitle,
      url: nextUrl,
      domain: extractDomain(nextUrl),
      selectedText:
        typeof updates.selectedText === "string"
          ? updates.selectedText.trim().slice(0, 200000)
          : current.selectedText,
      notes: typeof updates.notes === "string" ? updates.notes.slice(0, 50000) : current.notes,
      tags: nextTags,
      favorite:
        updates.favorite !== undefined ? Boolean(updates.favorite) : current.favorite,
      updatedAt: Date.now()
    };

    const nextResources = [...resources];
    nextResources[index] = updated;
    const nextTagsCatalog = mergeCatalogTags(tagsCatalog, nextTags);

    await storageSet({
      [STORAGE_KEYS.RESOURCES]: nextResources,
      [STORAGE_KEYS.TAGS]: nextTagsCatalog
    });

    return { ok: true, resource: updated };
  });
}

/**
 * Toggles the favorite state of a resource.
 * @param {string} id
 * @returns {Promise<{ ok: boolean, resource?: object }>}
 */
export async function toggleFavorite(id) {
  return enqueueWrite(async () => {
    const resources = await getResources();
    const index = resources.findIndex((item) => item.id === id);
    if (index === -1) {
      return { ok: false };
    }

    const updated = {
      ...resources[index],
      favorite: !resources[index].favorite,
      updatedAt: Date.now()
    };

    const nextResources = [...resources];
    nextResources[index] = updated;

    await storageSet({ [STORAGE_KEYS.RESOURCES]: nextResources });
    return { ok: true, resource: updated };
  });
}

/**
 * Deletes a single resource by ID.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteResource(id) {
  return enqueueWrite(async () => {
    const resources = await getResources();
    const nextResources = resources.filter((item) => item.id !== id);
    if (nextResources.length === resources.length) {
      return false;
    }
    await storageSet({ [STORAGE_KEYS.RESOURCES]: nextResources });
    return true;
  });
}

/**
 * Adds a new tag to the tag catalog.
 * @param {string} tagName
 * @returns {Promise<string[]>}
 */
export async function addTag(tagName) {
  const clean = sanitizeTag(tagName);
  if (!clean) {
    return getTags();
  }
  return enqueueWrite(async () => {
    const tags = await getTags();
    const nextTags = mergeCatalogTags(tags, [clean]);
    await storageSet({ [STORAGE_KEYS.TAGS]: nextTags });
    return nextTags;
  });
}

/**
 * Deletes a tag from the catalog and removes it from saved resources.
 * @param {string} tagName
 * @returns {Promise<string[]>}
 */
export async function deleteTag(tagName) {
  const target = sanitizeTag(tagName).toLowerCase();
  return enqueueWrite(async () => {
    const tags = await getTags();
    const resources = await getResources();

    const nextTags = tags.filter((t) => t.toLowerCase() !== target);
    const nextResources = resources.map((res) => {
      const filtered = res.tags.filter((t) => t.toLowerCase() !== target);
      if (filtered.length === res.tags.length) {
        return res;
      }
      return {
        ...res,
        tags: filtered,
        updatedAt: Date.now()
      };
    });

    await storageSet({
      [STORAGE_KEYS.TAGS]: nextTags,
      [STORAGE_KEYS.RESOURCES]: nextResources
    });

    return nextTags;
  });
}

/**
 * Reads user settings merged with defaults.
 * @returns {Promise<object>}
 */
export async function getSettings() {
  const data = await storageGet(STORAGE_KEYS.SETTINGS);
  const raw = data[STORAGE_KEYS.SETTINGS];
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...raw
  };
}

/**
 * Updates user settings.
 * @param {object} partial
 * @returns {Promise<object>}
 */
export async function updateSettings(partial) {
  return enqueueWrite(async () => {
    const current = await getSettings();
    const next = { ...current };
    if (typeof partial?.confirmDelete === "boolean") {
      next.confirmDelete = partial.confirmDelete;
    }
    if (["newest", "oldest", "updated", "title", "favorites"].includes(partial?.defaultSort)) {
      next.defaultSort = partial.defaultSort;
    }
    await storageSet({ [STORAGE_KEYS.SETTINGS]: next });
    return next;
  });
}

/**
 * Exports all resources, tags, and settings for JSON backup.
 * @returns {Promise<object>}
 */
export async function exportAllData() {
  const [resources, tags, settings] = await Promise.all([
    getResources(),
    getTags(),
    getSettings()
  ]);

  return {
    app: "drishya",
    version: 1,
    exportedAt: new Date().toISOString(),
    resources,
    tags,
    settings
  };
}

/**
 * Imports resources and tags from a JSON backup object, skipping duplicates.
 * @param {unknown} payload
 * @returns {Promise<{ added: number, skipped: number }>}
 */
export async function importData(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.resources)) {
    throw new Error("Invalid backup file format. Expected a resources array.");
  }

  return enqueueWrite(async () => {
    const existingResources = await getResources();
    const existingTags = await getTags();

    const existingIds = new Set(existingResources.map((r) => r.id));
    let added = 0;
    let skipped = 0;
    const merged = [...existingResources];
    const incomingTags = Array.isArray(payload.tags) ? sanitizeTags(payload.tags) : [];

    for (const rawItem of payload.resources) {
      const normalized = normalizeResource(rawItem);
      if (!normalized) {
        skipped += 1;
        continue;
      }

      if (existingIds.has(normalized.id)) {
        skipped += 1;
        continue;
      }

      if (
        normalized.url &&
        findDuplicateResource(merged, normalized.url, normalized.selectedText)
      ) {
        skipped += 1;
        continue;
      }

      existingIds.add(normalized.id);
      merged.unshift(normalized);
      incomingTags.push(...normalized.tags);
      added += 1;
    }

    merged.sort((a, b) => b.createdAt - a.createdAt);

    const nextTags = mergeCatalogTags(existingTags, incomingTags);

    await storageSet({
      [STORAGE_KEYS.RESOURCES]: merged,
      [STORAGE_KEYS.TAGS]: nextTags
    });

    return { added, skipped };
  });
}

/**
 * Clears all saved resources and restores default tags/settings.
 * @returns {Promise<void>}
 */
export async function clearAllData() {
  return enqueueWrite(async () => {
    await storageSet({
      [STORAGE_KEYS.RESOURCES]: [],
      [STORAGE_KEYS.TAGS]: [...DEFAULT_TAGS],
      [STORAGE_KEYS.SETTINGS]: { ...DEFAULT_SETTINGS }
    });
  });
}

/**
 * Returns local storage usage in bytes.
 * @returns {Promise<number>}
 */
export async function getStorageUsageBytes() {
  try {
    return await chrome.storage.local.getBytesInUse(null);
  } catch (error) {
    console.error("[drishya] Failed to read storage usage:", error);
    throw new Error("Unable to read local storage usage.");
  }
}
