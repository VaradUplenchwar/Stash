import { initializeStorage, saveResource } from "../utils/storage.js";
import { isSafeHttpUrl } from "../utils/helpers.js";

const CONTEXT_MENU_ID = "drishya-save-selection";

async function createContextMenu() {
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: CONTEXT_MENU_ID,
    title: "Save selection to drishya",
    contexts: ["selection"]
  });
}

chrome.runtime.onInstalled.addListener(() => {
  initializeStorage().catch((error) => {
    console.error("[drishya] Storage initialization failed:", error);
  });
  createContextMenu().catch((error) => {
    console.error("[drishya] Could not create the selection menu:", error);
  });
});

chrome.runtime.onStartup.addListener(() => {
  initializeStorage().catch((error) => {
    console.error("[drishya] Storage initialization failed:", error);
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) {
    return;
  }

  const selectedText = typeof info.selectionText === "string" ? info.selectionText.trim() : "";
  const url = typeof tab?.url === "string" ? tab.url : "";
  if (!selectedText || !isSafeHttpUrl(url)) {
    return;
  }

  try {
    const result = await saveResource({
      title: typeof tab.title === "string" ? tab.title : "",
      url,
      selectedText
    });

    await chrome.action.setBadgeText({
      tabId: tab.id,
      text: result.duplicate ? "!" : "✓"
    });
    await chrome.action.setBadgeBackgroundColor({
      tabId: tab.id,
      color: result.duplicate ? "#b45309" : "#166534"
    });
    setTimeout(() => {
      chrome.action.setBadgeText({ tabId: tab.id, text: "" }).catch(() => {});
    }, 1800);
  } catch (error) {
    console.error("[drishya] Could not save selected text:", error);
  }
});
