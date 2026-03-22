/**
 * background.js
 * Service worker — handles extension lifecycle, tab events,
 * and relays messages between popup and content scripts.
 */

// ─────────────────────────────────────────────
//  EXTENSION INSTALL / UPDATE
// ─────────────────────────────────────────────

chrome.runtime.onInstalled.addListener((details) => {
  console.info("[ExamGuard Background] Installed.", details.reason);

  // Set default storage state
  chrome.storage.local.set({
    guardEnabled: true,
    installedAt:  Date.now(),
    version:      chrome.runtime.getManifest().version,
  });
});

// ─────────────────────────────────────────────
//  TAB TRACKING
//  Tracks which tabs have an active ExamGuard session
// ─────────────────────────────────────────────

const activeGuardTabs = new Set();

// When a tab is closed — clean up
chrome.tabs.onRemoved.addListener((tabId) => {
  activeGuardTabs.delete(tabId);
});

// When a tab navigates away — clean up
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading") {
    activeGuardTabs.delete(tabId);
  }
});

// ─────────────────────────────────────────────
//  MESSAGE HANDLER
//  Receives messages from content.js and popup.js
// ─────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {

    // Content script reports it has activated on an exam page
    case "GUARD_ACTIVATED": {
      if (sender.tab?.id) {
        activeGuardTabs.add(sender.tab.id);
        // Update extension icon to show active state
        chrome.action.setIcon({
          tabId: sender.tab.id,
          path: {
            16:  "icons/icon16.png",
            48:  "icons/icon48.png",
            128: "icons/icon128.png",
          },
        });
        chrome.action.setBadgeText({
          tabId: sender.tab.id,
          text:  "ON",
        });
        chrome.action.setBadgeBackgroundColor({
          tabId: sender.tab.id,
          color: "#22c55e",
        });
      }
      sendResponse({ success: true });
      break;
    }

    // Popup requesting status of current tab
    case "GET_TAB_STATUS": {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tabId = tabs[0]?.id;
        sendResponse({
          isActiveGuardTab: activeGuardTabs.has(tabId),
          tabId,
        });
      });
      return true; // Keep channel open for async response
    }

    // Popup requesting manual activation of guard on current tab
    case "MANUAL_ACTIVATE": {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tabId = tabs[0]?.id;
        if (tabId) {
          chrome.tabs.sendMessage(tabId, { type: "ACTIVATE_GUARD" }, (res) => {
            sendResponse(res || { success: false });
          });
        }
      });
      return true;
    }

    // Popup requesting status from content script of current tab
    case "REQUEST_CONTENT_STATUS": {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tabId = tabs[0]?.id;
        if (tabId) {
          chrome.tabs.sendMessage(tabId, { type: "GET_STATUS" }, (res) => {
            sendResponse(res || { active: false, violated: false, isExamPage: false });
          });
        }
      });
      return true;
    }
  }
});
