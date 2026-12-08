if (!globalThis.__drishyaSelectionListenerInstalled) {
  globalThis.__drishyaSelectionListenerInstalled = true;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "GET_SELECTION") {
      return false;
    }

    const selection = window.getSelection();
    sendResponse({
      selectedText: selection ? selection.toString().trim() : ""
    });
    return false;
  });
}
