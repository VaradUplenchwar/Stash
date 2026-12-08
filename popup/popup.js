/**
 * Popup controller for drishya (Second Brain).
 * Handles active tab inspection, selection capture, duplicate checks,
 * tag selection, notes, and saving/updating resources in chrome.storage.local.
 */

import {
  extractDomain,
  isRestrictedUrl,
  sanitizeTag,
  sanitizeTags
} from "../utils/helpers.js";
import {
  addTag,
  findDuplicateResource,
  findPageResourceByUrl,
  getResources,
  getTags,
  initializeStorage,
  saveResource,
  updateResource
} from "../utils/storage.js";

const elements = {
  openDashboardBtn: document.getElementById("open-dashboard-btn"),
  footerDashboardBtn: document.getElementById("footer-dashboard-btn"),
  statusBanner: document.getElementById("status-banner"),
  restrictedNotice: document.getElementById("restricted-notice"),
  pageCard: document.getElementById("page-card"),
  domainBadge: document.getElementById("page-domain-badge"),
  savedBadge: document.getElementById("saved-badge"),
  titleInput: document.getElementById("page-title-input"),
  urlText: document.getElementById("page-url-text"),
  highlightSection: document.getElementById("highlight-section"),
  highlightPreview: document.getElementById("highlight-preview"),
  clearHighlightBtn: document.getElementById("clear-highlight-btn"),
  notesInput: document.getElementById("notes-input"),
  tagsList: document.getElementById("tags-list"),
  selectedTagsCount: document.getElementById("selected-tags-count"),
  customTagInput: document.getElementById("custom-tag-input"),
  addTagBtn: document.getElementById("add-tag-btn"),
  saveBtn: document.getElementById("save-btn"),
  saveBtnLabel: document.getElementById("save-btn-label"),
  favoriteBtn: document.getElementById("favorite-btn"),
  libraryCount: document.getElementById("library-count")
};

const state = {
  tabUrl: "",
  isRestricted: false,
  selectedText: "",
  existingResource: null,
  availableTags: [],
  selectedTags: new Set(),
  favorite: false,
  isSaving: false
};

/**
 * Displays a status banner message in the popup.
 * @param {string} message
 * @param {"success" | "warning" | "error"} type
 */
function showStatus(message, type = "success") {
  elements.statusBanner.textContent = message;
  elements.statusBanner.className = `status-banner ${type}`;
}

function clearStatus() {
  elements.statusBanner.textContent = "";
  elements.statusBanner.className = "status-banner hidden";
}

function updateFavoriteButtonUI() {
  elements.favoriteBtn.classList.toggle("active", state.favorite);
  elements.favoriteBtn.setAttribute("aria-pressed", String(state.favorite));
  elements.favoriteBtn.title = state.favorite
    ? "Remove from favorites"
    : "Mark as favorite";
}

function updateSaveButtonLabel() {
  if (state.isRestricted) {
    elements.saveBtnLabel.textContent = "Save Quick Note";
    return;
  }
  if (state.selectedText) {
    elements.saveBtnLabel.textContent = "Save Highlight";
    return;
  }
  if (state.existingResource) {
    elements.saveBtnLabel.textContent = "Update Saved Page";
    return;
  }
  elements.saveBtnLabel.textContent = "Save Page";
}

function renderTags() {
  elements.tagsList.replaceChildren();

  for (const tag of state.availableTags) {
    const isSelected = state.selectedTags.has(tag.toLowerCase());
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `tag-chip${isSelected ? " selected" : ""}`;
    chip.textContent = tag;
    chip.setAttribute("aria-pressed", String(isSelected));

    chip.addEventListener("click", () => {
      const key = tag.toLowerCase();
      if (state.selectedTags.has(key)) {
        state.selectedTags.delete(key);
      } else {
        state.selectedTags.add(key);
      }
      renderTags();
    });

    elements.tagsList.appendChild(chip);
  }

  const count = state.selectedTags.size;
  elements.selectedTagsCount.textContent = `${count} selected`;
}

function getSelectedTagNames() {
  const selected = [];
  for (const tag of state.availableTags) {
    if (state.selectedTags.has(tag.toLowerCase())) {
      selected.push(tag);
    }
  }
  return sanitizeTags(selected);
}

function setSelectedTagsFromArray(tags) {
  state.selectedTags.clear();
  for (const tag of sanitizeTags(tags)) {
    state.selectedTags.add(tag.toLowerCase());
  }
  renderTags();
}

async function handleAddCustomTag() {
  const clean = sanitizeTag(elements.customTagInput.value);
  if (!clean) {
    return;
  }
  try {
    state.availableTags = await addTag(clean);
    state.selectedTags.add(clean.toLowerCase());
    elements.customTagInput.value = "";
    renderTags();
  } catch (error) {
    showStatus(error.message || "Could not add tag.", "error");
  }
}

/**
 * Safely queries the active tab's content script for any currently selected text.
 * Returns empty string on restricted pages or if content script is unavailable.
 * @param {number | undefined} tabId
 * @returns {Promise<string>}
 */
async function fetchTabSelection(tabId) {
  if (typeof tabId !== "number") {
    return "";
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["scripts/content.js"]
    });
    const response = await chrome.tabs.sendMessage(tabId, { type: "GET_SELECTION" });
    if (response && typeof response.selectedText === "string") {
      return response.selectedText.trim();
    }
  } catch {
    // Expected on pages where content scripts cannot run or before page reload
  }
  return "";
}

async function updateLibraryCount() {
  const resources = await getResources();
  const count = resources.length;
  elements.libraryCount.textContent =
    count === 1 ? "1 saved item" : `${count} saved items`;
}

/**
 * Opens the full-page Knowledge Dashboard or focuses it if already open.
 */
async function openDashboard() {
  const dashboardUrl = chrome.runtime.getURL("dashboard/dashboard.html");
  try {
    const existingTabs = await chrome.tabs.query({ url: dashboardUrl });
    if (existingTabs.length > 0 && typeof existingTabs[0].id === "number") {
      await chrome.tabs.update(existingTabs[0].id, { active: true });
      if (typeof existingTabs[0].windowId === "number") {
        await chrome.windows.update(existingTabs[0].windowId, { focused: true });
      }
      window.close();
      return;
    }
  } catch {
    // Fall back to creating a new tab
  }
  await chrome.tabs.create({ url: dashboardUrl });
  window.close();
}

async function handleSave() {
  if (state.isSaving) {
    return;
  }
  clearStatus();

  const title = elements.titleInput.value.trim();
  const notes = elements.notesInput.value.trim();
  const tags = getSelectedTagNames();

  if (state.isRestricted && !title && !notes) {
    showStatus("Enter a note title or write a note before saving.", "warning");
    elements.titleInput.focus();
    return;
  }

  state.isSaving = true;
  elements.saveBtn.disabled = true;

  try {
    // Case 1: Updating an already-saved page (when no new highlight is attached)
    if (!state.isRestricted && state.existingResource && !state.selectedText) {
      const result = await updateResource(state.existingResource.id, {
        title: title || state.existingResource.title,
        notes,
        tags,
        favorite: state.favorite
      });

      if (result.ok) {
        state.existingResource = result.resource;
        showStatus("Updated saved resource in your vault.", "success");
      } else {
        showStatus("Could not update the saved resource.", "error");
      }
      return;
    }

    // Case 2: Saving a new page, highlight, or standalone quick note
    const payload = {
      title: title || (state.isRestricted ? "Quick Note" : extractDomain(state.tabUrl)),
      url: state.isRestricted ? "" : state.tabUrl,
      selectedText: state.selectedText,
      notes,
      tags,
      favorite: state.favorite
    };

    const result = await saveResource(payload);

    if (result.duplicate) {
      showStatus(
        state.selectedText
          ? "This exact highlight is already saved."
          : "This page is already in your vault.",
        "warning"
      );
      return;
    }

    if (result.ok) {
      if (!state.isRestricted && !state.selectedText) {
        state.existingResource = result.resource;
        elements.savedBadge.classList.remove("hidden");
      }
      if (state.isRestricted) {
        elements.titleInput.value = "";
        elements.notesInput.value = "";
        setSelectedTagsFromArray([]);
        state.favorite = false;
        updateFavoriteButtonUI();
      }
      updateSaveButtonLabel();
      await updateLibraryCount();

      showStatus(
        state.selectedText
          ? "Highlight saved to Second Brain."
          : state.isRestricted
            ? "Quick note saved to Second Brain."
            : "Page saved to Second Brain.",
        "success"
      );
    }
  } catch (error) {
    showStatus(error.message || "Failed to save resource.", "error");
  } finally {
    state.isSaving = false;
    elements.saveBtn.disabled = false;
  }
}

async function initPopup() {
  try {
    await initializeStorage();

    const [tabs, tags, resources] = await Promise.all([
      chrome.tabs.query({ active: true, currentWindow: true }),
      getTags(),
      getResources()
    ]);

    state.availableTags = tags;
    renderTags();

    const count = resources.length;
    elements.libraryCount.textContent =
      count === 1 ? "1 saved item" : `${count} saved items`;

    const activeTab = tabs && tabs[0] ? tabs[0] : null;
    const rawUrl = activeTab && typeof activeTab.url === "string" ? activeTab.url : "";
    const rawTitle = activeTab && typeof activeTab.title === "string" ? activeTab.title : "";

    state.tabUrl = rawUrl;
    state.isRestricted = isRestrictedUrl(rawUrl);

    if (state.isRestricted) {
      elements.restrictedNotice.classList.remove("hidden");
      elements.domainBadge.textContent = "Quick Note";
      elements.titleInput.value = "";
      elements.titleInput.placeholder = "Quick note or idea title...";
      elements.urlText.textContent = "Saved locally without a webpage URL";
      elements.urlText.title = "";
    } else {
      const domain = extractDomain(rawUrl);
      elements.domainBadge.textContent = domain;
      elements.titleInput.value = rawTitle || domain;
      elements.urlText.textContent = rawUrl;
      elements.urlText.title = rawUrl;

      // Check for active text selection on the page
      const selection = await fetchTabSelection(activeTab?.id);
      if (selection) {
        state.selectedText = selection;
        elements.highlightPreview.textContent = selection;
        elements.highlightSection.classList.remove("hidden");

        // Warn if exact highlight already exists
        const dupHighlight = findDuplicateResource(resources, rawUrl, selection);
        if (dupHighlight) {
          showStatus("This exact highlight is already saved in your library.", "warning");
        }
      }

      // Check if page itself is already saved
      const existingPage = findPageResourceByUrl(resources, rawUrl);
      if (existingPage) {
        state.existingResource = existingPage;
        elements.savedBadge.classList.remove("hidden");

        if (!state.selectedText) {
          elements.titleInput.value = existingPage.title;
          elements.notesInput.value = existingPage.notes || "";
          state.favorite = Boolean(existingPage.favorite);
          updateFavoriteButtonUI();
          setSelectedTagsFromArray(existingPage.tags);
        }
      }
    }

    updateSaveButtonLabel();
  } catch (error) {
    console.error("[drishya] Popup initialization error:", error);
    showStatus("Could not load popup state. Please try again.", "error");
  }
}

// Event bindings
elements.openDashboardBtn.addEventListener("click", openDashboard);
elements.footerDashboardBtn.addEventListener("click", openDashboard);
elements.saveBtn.addEventListener("click", handleSave);

elements.favoriteBtn.addEventListener("click", () => {
  state.favorite = !state.favorite;
  updateFavoriteButtonUI();
});

elements.clearHighlightBtn.addEventListener("click", () => {
  state.selectedText = "";
  elements.highlightSection.classList.add("hidden");
  clearStatus();
  if (state.existingResource) {
    elements.titleInput.value = state.existingResource.title;
    elements.notesInput.value = state.existingResource.notes || "";
    state.favorite = Boolean(state.existingResource.favorite);
    updateFavoriteButtonUI();
    setSelectedTagsFromArray(state.existingResource.tags);
  }
  updateSaveButtonLabel();
});

elements.addTagBtn.addEventListener("click", handleAddCustomTag);
elements.customTagInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    handleAddCustomTag();
  }
});

elements.notesInput.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    handleSave();
  }
});

initPopup();
