import {
  formatDate,
  isSafeHttpUrl,
  sanitizeTag,
  sanitizeTags,
  truncateText
} from "../utils/helpers.js";
import {
  addTag,
  clearAllData,
  deleteResource,
  deleteTag,
  exportAllData,
  getResources,
  getSettings,
  getStorageUsageBytes,
  getTags,
  importData,
  initializeStorage,
  saveResource,
  toggleFavorite,
  updateResource,
  updateSettings
} from "../utils/storage.js";

const $ = (id) => document.getElementById(id);
const elements = {
  sidebar: $("sidebar"),
  sidebarBackdrop: $("sidebar-backdrop"),
  viewHeading: $("view-heading"),
  viewSubheading: $("view-subheading"),
  libraryView: $("library-view"),
  tagsView: $("tags-view"),
  settingsView: $("settings-view"),
  resourcesGrid: $("resources-grid"),
  emptyState: $("empty-state"),
  emptyTitle: $("empty-title"),
  emptyDesc: $("empty-desc"),
  emptyResetBtn: $("empty-reset-btn"),
  tagFilterBar: $("tag-filter-bar"),
  searchInput: $("search-input"),
  clearSearchBtn: $("clear-search-btn"),
  sortSelect: $("sort-select"),
  resultsMeta: $("results-meta"),
  tagsDirectoryGrid: $("tags-directory-grid"),
  sidebarTagsList: $("sidebar-tags-list"),
  confirmModal: $("confirm-modal"),
  confirmMessage: $("confirm-message"),
  confirmOkBtn: $("confirm-ok-btn"),
  toast: $("toast"),
  resourceModal: $("resource-modal"),
  modalHeading: $("modal-heading"),
  modalDomainBadge: $("modal-domain-badge"),
  modalTitleInput: $("modal-title-input"),
  modalUrlInput: $("modal-url-input"),
  modalHighlightInput: $("modal-highlight-input"),
  modalNotesInput: $("modal-notes-input"),
  modalTagsList: $("modal-tags-list"),
  modalCustomTagInput: $("modal-custom-tag-input"),
  modalOpenLink: $("modal-open-link"),
  modalDeleteBtn: $("modal-delete-btn"),
  modalFavoriteBtn: $("modal-favorite-btn"),
  modalSaveStatus: $("modal-save-status"),
  modalTimestamps: $("modal-timestamps"),
  settingConfirmDelete: $("setting-confirm-delete"),
  settingDefaultSort: $("setting-default-sort"),
  storageUsageText: $("storage-usage-text")
};

const state = {
  resources: [],
  tags: [],
  settings: { confirmDelete: true, defaultSort: "newest" },
  view: "all",
  activeTag: "",
  search: "",
  sort: "newest",
  editingId: null,
  modalTags: [],
  modalFavorite: false,
  pendingConfirm: null,
  toastTimer: null
};

function showToast(message, type = "success") {
  elements.toast.textContent = message;
  elements.toast.className = `toast ${type}`;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => elements.toast.classList.add("hidden"), 2800);
}

function askConfirmation(message, confirmLabel = "Confirm") {
  elements.confirmMessage.textContent = message;
  elements.confirmOkBtn.textContent = confirmLabel;
  elements.confirmModal.classList.remove("hidden");
  return new Promise((resolve) => {
    state.pendingConfirm = resolve;
  });
}

function closeConfirmation(confirmed) {
  elements.confirmModal.classList.add("hidden");
  if (state.pendingConfirm) {
    state.pendingConfirm(confirmed);
    state.pendingConfirm = null;
  }
}

function setSidebarOpen(open) {
  elements.sidebar.classList.toggle("open", open);
  elements.sidebarBackdrop.classList.toggle("hidden", !open);
}

function resourceMatchesSearch(resource, query) {
  if (!query) return true;
  const haystack = [
    resource.title,
    resource.url,
    resource.domain,
    resource.selectedText,
    resource.notes,
    ...resource.tags
  ].join(" ").toLocaleLowerCase();
  return haystack.includes(query.toLocaleLowerCase());
}

function getVisibleResources() {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const filtered = state.resources.filter((resource) => {
    if (state.view === "favorites" && !resource.favorite) return false;
    if (state.view === "recent" && resource.createdAt < cutoff) return false;
    if (state.activeTag && !resource.tags.some((tag) => tag.toLowerCase() === state.activeTag.toLowerCase())) {
      return false;
    }
    return resourceMatchesSearch(resource, state.search);
  });

  const sorters = {
    newest: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    updated: (a, b) => b.updatedAt - a.updatedAt,
    title: (a, b) => a.title.localeCompare(b.title),
    favorites: (a, b) => Number(b.favorite) - Number(a.favorite) || b.createdAt - a.createdAt
  };
  return filtered.sort(sorters[state.sort] || sorters.newest);
}

function createIconButton(label, symbol, className, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `card-icon-btn ${className}`;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.textContent = symbol;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

function renderResourceCard(resource) {
  const card = document.createElement("article");
  card.className = "resource-card";
  card.tabIndex = 0;
  card.setAttribute("aria-label", `Edit ${resource.title}`);
  card.addEventListener("click", () => openResourceModal(resource));
  card.addEventListener("keydown", (event) => {
    if (event.target === card && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openResourceModal(resource);
    }
  });

  const top = document.createElement("div");
  top.className = "card-top";
  const domain = document.createElement("span");
  domain.className = "domain-pill";
  domain.textContent = resource.domain || "note";
  top.appendChild(domain);

  const actions = document.createElement("div");
  actions.className = "card-actions";
  const favorite = createIconButton(
    resource.favorite ? "Remove from favorites" : "Add to favorites",
    resource.favorite ? "★" : "☆",
    resource.favorite ? "fav-active" : "",
    async () => {
      try {
        await toggleFavorite(resource.id);
        await refresh();
      } catch (error) {
        showToast(error.message || "Could not update favorite.", "error");
      }
    }
  );
  actions.appendChild(favorite);
  actions.appendChild(createIconButton("Delete resource", "×", "delete-btn", async () => {
    await removeResource(resource);
  }));
  top.appendChild(actions);
  card.appendChild(top);

  const title = document.createElement("h2");
  title.className = "card-title";
  if (isSafeHttpUrl(resource.url)) {
    const link = document.createElement("a");
    link.className = "card-title-link";
    link.href = resource.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = resource.title;
    link.addEventListener("click", (event) => event.stopPropagation());
    title.appendChild(link);
  } else {
    title.textContent = resource.title;
  }
  card.appendChild(title);

  if (resource.selectedText) {
    const highlight = document.createElement("p");
    highlight.className = "card-highlight";
    highlight.textContent = `“${truncateText(resource.selectedText, 180)}”`;
    card.appendChild(highlight);
  }
  if (resource.notes) {
    const note = document.createElement("p");
    note.className = "card-note";
    note.textContent = truncateText(resource.notes, 160);
    card.appendChild(note);
  }

  const footer = document.createElement("div");
  footer.className = "card-footer";
  const tagList = document.createElement("div");
  tagList.className = "card-tags";
  for (const tag of resource.tags) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "card-tag";
    chip.textContent = tag;
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      state.activeTag = tag;
      state.view = "all";
      render();
    });
    tagList.appendChild(chip);
  }
  footer.append(tagList);
  const date = document.createElement("time");
  date.className = "card-date";
  date.dateTime = new Date(resource.createdAt).toISOString();
  date.textContent = formatDate(resource.createdAt);
  footer.appendChild(date);
  card.appendChild(footer);
  return card;
}

function renderLibrary() {
  const visible = getVisibleResources();
  elements.resourcesGrid.replaceChildren(...visible.map(renderResourceCard));
  const noResources = visible.length === 0;
  elements.emptyState.classList.toggle("hidden", !noResources);
  elements.emptyResetBtn.classList.toggle(
    "hidden",
    !state.search && !state.activeTag && state.view === "all" && state.resources.length === 0
  );
  elements.resultsMeta.classList.toggle("hidden", !state.search && !state.activeTag);
  elements.resultsMeta.textContent = `${visible.length} result${visible.length === 1 ? "" : "s"}`;
  elements.emptyTitle.textContent = state.resources.length
    ? "No resources match these filters"
    : "Your knowledge vault is empty";
  elements.emptyDesc.textContent = state.resources.length
    ? "Try a different search or clear the active filters."
    : "Save a webpage, right-click selected text, or create a note to start building your vault.";

  elements.tagFilterBar.replaceChildren();
  const allButton = document.createElement("button");
  allButton.type = "button";
  allButton.className = `filter-pill${state.activeTag ? "" : " active"}`;
  allButton.textContent = "All tags";
  allButton.addEventListener("click", () => {
    state.activeTag = "";
    render();
  });
  elements.tagFilterBar.appendChild(allButton);
  for (const tag of state.tags) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `filter-pill${state.activeTag.toLowerCase() === tag.toLowerCase() ? " active" : ""}`;
    button.textContent = tag;
    button.addEventListener("click", () => {
      state.activeTag = state.activeTag.toLowerCase() === tag.toLowerCase() ? "" : tag;
      render();
    });
    elements.tagFilterBar.appendChild(button);
  }
}

function renderTags() {
  const counts = new Map(state.tags.map((tag) => [tag.toLowerCase(), 0]));
  for (const resource of state.resources) {
    for (const tag of resource.tags) {
      const key = tag.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  elements.sidebarTagsList.replaceChildren();
  elements.tagsDirectoryGrid.replaceChildren();
  for (const tag of state.tags) {
    const count = counts.get(tag.toLowerCase()) || 0;
    const quickFilter = document.createElement("button");
    quickFilter.type = "button";
    quickFilter.className = `sidebar-tag-btn${state.activeTag.toLowerCase() === tag.toLowerCase() ? " active" : ""}`;
    const name = document.createElement("span");
    name.className = "sidebar-tag-name";
    name.textContent = tag;
    const badge = document.createElement("span");
    badge.className = "sidebar-tag-count";
    badge.textContent = String(count);
    quickFilter.append(name, badge);
    quickFilter.addEventListener("click", () => {
      state.view = "all";
      state.activeTag = tag;
      render();
      setSidebarOpen(false);
    });
    elements.sidebarTagsList.appendChild(quickFilter);

    const directoryCard = document.createElement("article");
    directoryCard.className = "tag-dir-card";
    const tagMain = document.createElement("button");
    tagMain.type = "button";
    tagMain.className = "tag-dir-main";
    const tagName = document.createElement("span");
    tagName.className = "tag-dir-name";
    tagName.textContent = tag;
    const tagCount = document.createElement("span");
    tagCount.className = "tag-dir-count";
    tagCount.textContent = `${count} resource${count === 1 ? "" : "s"}`;
    tagMain.append(tagName, tagCount);
    tagMain.addEventListener("click", () => {
      state.view = "all";
      state.activeTag = tag;
      render();
    });
    directoryCard.appendChild(tagMain);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn-danger-ghost";
    remove.textContent = "Delete";
    remove.addEventListener("click", async () => {
      if (!(await askConfirmation(`Delete the “${tag}” tag from all resources?`, "Delete tag"))) return;
      try {
        await deleteTag(tag);
        if (state.activeTag.toLowerCase() === tag.toLowerCase()) state.activeTag = "";
        await refresh();
        showToast("Tag deleted.");
      } catch (error) {
        showToast(error.message || "Could not delete tag.", "error");
      }
    });
    directoryCard.appendChild(remove);
    elements.tagsDirectoryGrid.appendChild(directoryCard);
  }
}

function renderNavigation() {
  const recentCount = state.resources.filter((item) => item.createdAt >= Date.now() - 7 * 86400000).length;
  $("count-all").textContent = String(state.resources.length);
  $("count-favorites").textContent = String(state.resources.filter((item) => item.favorite).length);
  $("count-recent").textContent = String(recentCount);
  $("count-tags").textContent = String(state.tags.length);

  for (const button of document.querySelectorAll(".nav-item[data-view]")) {
    button.classList.toggle("active", button.dataset.view === state.view);
  }
}

function renderHeader() {
  const headings = {
    all: ["All Resources", `${state.resources.length} total saved resource${state.resources.length === 1 ? "" : "s"}`],
    favorites: ["Favorites", "Resources you have marked as favorites"],
    recent: ["Recently Added", "Resources saved in the last 7 days"],
    tags: ["Tags", "Organize and manage your tag catalog"],
    settings: ["Settings", "Manage your local vault and preferences"]
  };
  const [heading, subheading] = headings[state.view] || headings.all;
  elements.viewHeading.textContent = heading;
  elements.viewSubheading.textContent = subheading;
  elements.libraryView.classList.toggle("hidden", state.view === "tags" || state.view === "settings");
  elements.tagsView.classList.toggle("hidden", state.view !== "tags");
  elements.settingsView.classList.toggle("hidden", state.view !== "settings");
  elements.searchInput.value = state.search;
  elements.clearSearchBtn.classList.toggle("hidden", !state.search);
  elements.sortSelect.value = state.sort;
}

function renderSettings() {
  elements.settingConfirmDelete.checked = Boolean(state.settings.confirmDelete);
  elements.settingDefaultSort.value = state.settings.defaultSort || "newest";
}

function render() {
  renderNavigation();
  renderHeader();
  renderTags();
  renderLibrary();
  renderSettings();
}

async function refresh() {
  const [resources, tags, settings] = await Promise.all([
    getResources(),
    getTags(),
    getSettings()
  ]);
  state.resources = resources;
  state.tags = tags;
  state.settings = settings;
  render();
  try {
    const bytes = await getStorageUsageBytes();
    elements.storageUsageText.textContent = bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  } catch (error) {
    elements.storageUsageText.textContent = "Unavailable";
    console.error("[drishya] Could not read storage usage:", error);
  }
}

function renderModalTags() {
  elements.modalTagsList.replaceChildren();
  for (const tag of state.tags) {
    const button = document.createElement("button");
    const selected = state.modalTags.some((item) => item.toLowerCase() === tag.toLowerCase());
    button.type = "button";
    button.className = `tag-chip${selected ? " selected" : ""}`;
    button.textContent = tag;
    button.setAttribute("aria-pressed", String(selected));
    button.addEventListener("click", () => {
      state.modalTags = selected
        ? state.modalTags.filter((item) => item.toLowerCase() !== tag.toLowerCase())
        : sanitizeTags([...state.modalTags, tag]);
      renderModalTags();
    });
    elements.modalTagsList.appendChild(button);
  }
}

function updateModalFavorite() {
  elements.modalFavoriteBtn.classList.toggle("fav-active", state.modalFavorite);
  elements.modalFavoriteBtn.setAttribute("aria-pressed", String(state.modalFavorite));
}

function updateModalLink() {
  const url = elements.modalUrlInput.value.trim();
  if (isSafeHttpUrl(url)) {
    elements.modalOpenLink.href = url;
    elements.modalOpenLink.classList.remove("hidden");
    try {
      elements.modalDomainBadge.textContent = new URL(url).hostname.replace(/^www\./i, "");
    } catch {
      elements.modalDomainBadge.textContent = "note";
    }
  } else {
    elements.modalOpenLink.removeAttribute("href");
    elements.modalOpenLink.classList.add("hidden");
    elements.modalDomainBadge.textContent = "note";
  }
}

function openResourceModal(resource = null) {
  state.editingId = resource?.id || null;
  state.modalTags = resource ? [...resource.tags] : [];
  state.modalFavorite = Boolean(resource?.favorite);
  elements.modalHeading.textContent = resource ? "Edit Resource" : "New Resource";
  elements.modalTitleInput.value = resource?.title || "";
  elements.modalUrlInput.value = resource?.url || "";
  elements.modalHighlightInput.value = resource?.selectedText || "";
  elements.modalNotesInput.value = resource?.notes || "";
  elements.modalSaveStatus.textContent = "";
  elements.modalTimestamps.textContent = resource
    ? `Created ${formatDate(resource.createdAt)} · Updated ${formatDate(resource.updatedAt)}`
    : "Saved locally in your drishya vault.";
  elements.modalDeleteBtn.classList.toggle("hidden", !resource);
  updateModalFavorite();
  updateModalLink();
  renderModalTags();
  elements.resourceModal.classList.remove("hidden");
  elements.modalTitleInput.focus();
}

function closeResourceModal() {
  elements.resourceModal.classList.add("hidden");
  state.editingId = null;
}

async function removeResource(resource) {
  if (state.settings.confirmDelete &&
      !(await askConfirmation(`Permanently delete “${resource.title}”?`, "Delete"))) {
    return;
  }
  try {
    await deleteResource(resource.id);
    if (state.editingId === resource.id) closeResourceModal();
    await refresh();
    showToast("Resource deleted.");
  } catch (error) {
    showToast(error.message || "Could not delete resource.", "error");
  }
}

async function saveModal() {
  const title = elements.modalTitleInput.value.trim();
  const url = elements.modalUrlInput.value.trim();
  const selectedText = elements.modalHighlightInput.value.trim();
  const notes = elements.modalNotesInput.value;
  if (url && !isSafeHttpUrl(url)) {
    showToast("Enter a valid http or https URL, or leave the URL empty.", "error");
    elements.modalUrlInput.focus();
    return;
  }
  if (!title && !url && !selectedText && !notes.trim()) {
    showToast("Add a title, link, highlight, or note before saving.", "error");
    elements.modalTitleInput.focus();
    return;
  }
  elements.modalSaveStatus.textContent = "Saving…";
  try {
    if (state.editingId) {
      const result = await updateResource(state.editingId, {
        title,
        url,
        selectedText,
        notes,
        tags: state.modalTags,
        favorite: state.modalFavorite
      });
      if (!result.ok) throw new Error("This resource no longer exists.");
    } else {
      const result = await saveResource({
        title,
        url,
        selectedText,
        notes,
        tags: state.modalTags,
        favorite: state.modalFavorite
      });
      if (result.duplicate) {
        showToast("This page or highlight is already saved.", "warning");
        elements.modalSaveStatus.textContent = "";
        return;
      }
    }
    closeResourceModal();
    await refresh();
    showToast("Changes saved.");
  } catch (error) {
    elements.modalSaveStatus.textContent = "Not saved";
    showToast(error.message || "Could not save changes.", "error");
  }
}

async function addCustomTag(input) {
  const tag = sanitizeTag(input.value);
  if (!tag) return;
  try {
    state.tags = await addTag(tag);
    state.modalTags = sanitizeTags([...state.modalTags, tag]);
    input.value = "";
    render();
    renderModalTags();
  } catch (error) {
    showToast(error.message || "Could not add tag.", "error");
  }
}

async function exportVault() {
  try {
    const data = await exportAllData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `drishya-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Vault backup exported.");
  } catch (error) {
    showToast(error.message || "Could not export backup.", "error");
  }
}

async function importVault(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    showToast("Backup files must be smaller than 5 MB.", "error");
    return;
  }
  try {
    const payload = JSON.parse(await file.text());
    const result = await importData(payload);
    await refresh();
    showToast(`Imported ${result.added} resource${result.added === 1 ? "" : "s"}; skipped ${result.skipped}.`);
  } catch (error) {
    showToast(error.message || "Could not import this backup.", "error");
  } finally {
    $("import-json-input").value = "";
  }
}

async function handleClearAll() {
  if (!(await askConfirmation("This permanently deletes every saved resource and restores default tags and settings.", "Clear all data"))) {
    return;
  }
  try {
    await clearAllData();
    state.view = "all";
    state.activeTag = "";
    state.search = "";
    await refresh();
    showToast("Your local vault has been cleared.");
  } catch (error) {
    showToast(error.message || "Could not clear vault data.", "error");
  }
}

function bindEvents() {
  for (const button of document.querySelectorAll(".nav-item[data-view]")) {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      state.activeTag = "";
      render();
      setSidebarOpen(false);
    });
  }
  $("new-resource-btn").addEventListener("click", () => openResourceModal());
  $("empty-new-btn").addEventListener("click", () => openResourceModal());
  $("open-sidebar-btn").addEventListener("click", () => setSidebarOpen(true));
  $("close-sidebar-btn").addEventListener("click", () => setSidebarOpen(false));
  elements.sidebarBackdrop.addEventListener("click", () => setSidebarOpen(false));

  elements.searchInput.addEventListener("input", () => {
    state.search = elements.searchInput.value.trim();
    renderLibrary();
    elements.clearSearchBtn.classList.toggle("hidden", !elements.searchInput.value);
  });
  elements.clearSearchBtn.addEventListener("click", () => {
    state.search = "";
    render();
    elements.searchInput.focus();
  });
  elements.sortSelect.addEventListener("change", () => {
    state.sort = elements.sortSelect.value;
    renderLibrary();
  });
  elements.emptyResetBtn.addEventListener("click", () => {
    state.search = "";
    state.activeTag = "";
    state.view = "all";
    render();
  });

  $("tags-view-add-btn").addEventListener("click", async () => {
    const input = $("tags-view-new-input");
    const tag = sanitizeTag(input.value);
    if (!tag) return;
    try {
      await addTag(tag);
      input.value = "";
      await refresh();
      showToast("Tag added.");
    } catch (error) {
      showToast(error.message || "Could not add tag.", "error");
    }
  });
  $("tags-view-new-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("tags-view-add-btn").click();
  });

  $("modal-close-btn").addEventListener("click", closeResourceModal);
  $("modal-cancel-btn").addEventListener("click", closeResourceModal);
  $("modal-save-btn").addEventListener("click", saveModal);
  $("modal-delete-btn").addEventListener("click", async () => {
    const resource = state.resources.find((item) => item.id === state.editingId);
    if (resource) await removeResource(resource);
  });
  elements.modalUrlInput.addEventListener("input", updateModalLink);
  elements.modalFavoriteBtn.addEventListener("click", () => {
    state.modalFavorite = !state.modalFavorite;
    updateModalFavorite();
  });
  $("modal-add-tag-btn").addEventListener("click", () => addCustomTag(elements.modalCustomTagInput));
  elements.modalCustomTagInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addCustomTag(elements.modalCustomTagInput);
    }
  });

  $("confirm-cancel-btn").addEventListener("click", () => closeConfirmation(false));
  elements.confirmOkBtn.addEventListener("click", () => closeConfirmation(true));
  elements.resourceModal.addEventListener("click", (event) => {
    if (event.target === elements.resourceModal) closeResourceModal();
  });
  elements.confirmModal.addEventListener("click", (event) => {
    if (event.target === elements.confirmModal) closeConfirmation(false);
  });

  elements.settingConfirmDelete.addEventListener("change", async () => {
    try {
      state.settings = await updateSettings({ confirmDelete: elements.settingConfirmDelete.checked });
      showToast("Preference saved.");
    } catch (error) {
      showToast(error.message || "Could not save preference.", "error");
    }
  });
  elements.settingDefaultSort.addEventListener("change", async () => {
    try {
      state.settings = await updateSettings({ defaultSort: elements.settingDefaultSort.value });
      state.sort = state.settings.defaultSort;
      render();
      showToast("Preference saved.");
    } catch (error) {
      showToast(error.message || "Could not save preference.", "error");
    }
  });
  $("export-json-btn").addEventListener("click", exportVault);
  $("import-json-input").addEventListener("change", (event) => importVault(event.target.files[0]));
  $("clear-all-btn").addEventListener("click", handleClearAll);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!elements.confirmModal.classList.contains("hidden")) closeConfirmation(false);
      else if (!elements.resourceModal.classList.contains("hidden")) closeResourceModal();
      else setSidebarOpen(false);
    }
    if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      event.preventDefault();
      elements.searchInput.focus();
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" &&
        !elements.resourceModal.classList.contains("hidden")) {
      saveModal();
    }
  });
}

async function init() {
  try {
    await initializeStorage();
    state.settings = await getSettings();
    state.sort = state.settings.defaultSort || "newest";
    bindEvents();
    await refresh();
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local" &&
          (changes.drishya_resources || changes.drishya_tags || changes.drishya_settings)) {
        refresh().catch((error) => showToast(error.message || "Could not refresh vault.", "error"));
      }
    });
  } catch (error) {
    console.error("[drishya] Dashboard initialization failed:", error);
    showToast(error.message || "Could not load your vault.", "error");
  }
}

init();
