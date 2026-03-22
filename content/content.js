/**
 * content.js
 * Main content script — injected into every exam page.
 * Wires detector.js, blur.js, and submitter.js together.
 * Decides when to activate/deactivate based on page context.
 */

// ─────────────────────────────────────────────
//  ACTIVATION GUARD
//  Ensures activateExamGuard() only ever runs once
//  per page load, no matter how many times it is called.
// ─────────────────────────────────────────────

let guardAlreadyActivated = false;

// ─────────────────────────────────────────────
//  EXAM PAGE DETECTION
//  Only activate when we're confident it's a CBT exam session.
// ─────────────────────────────────────────────

const EXAM_SIGNALS = {
  urlPatterns: [
    /exam/i,
    /quiz/i,
    /test/i,
    /cbt/i,
    /assessment/i,
    /attempt/i,
    /jamb/i,
    /waec/i,
    /prometric/i,
    /pearsonvue/i,
  ],

  domIndicators: [
    '[id*="exam"]',
    '[id*="quiz"]',
    '[id*="timer"]',
    '[id*="countdown"]',
    '[class*="exam"]',
    '[class*="quiz-container"]',
    '[class*="question"]',
    '[data-type="exam"]',
    ".que",               // Moodle question class
    "#mod_quiz_navblock", // Moodle quiz nav
    ".examWrapper",
    "#examContainer",
  ],

  titleKeywords: [
    "exam",
    "quiz",
    "test",
    "cbt",
    "assessment",
  ],
};

/**
 * Returns true if the current page looks like an active CBT exam.
 * @returns {boolean}
 */
function isExamPage() {
  const url   = window.location.href.toLowerCase();
  const title = document.title.toLowerCase();

  const urlMatch   = EXAM_SIGNALS.urlPatterns.some((p) => p.test(url));
  const titleMatch = EXAM_SIGNALS.titleKeywords.some((k) => title.includes(k));
  const domMatch   = EXAM_SIGNALS.domIndicators.some(
    (sel) => !!document.querySelector(sel)
  );

  return urlMatch || titleMatch || domMatch;
}

// ─────────────────────────────────────────────
//  PASSIVE BLOCKERS
//  These run independently of the detector engine.
// ─────────────────────────────────────────────

function initContextMenuBlocker() {
  document.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

function initSelectionBlocker() {
  document.addEventListener("selectstart", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    e.preventDefault();
  }, true);
}

function initDragBlocker() {
  document.addEventListener("dragstart", (e) => {
    e.preventDefault();
  }, true);
}

// ─────────────────────────────────────────────
//  MESSAGE LISTENER
//  Receives commands from background.js and popup.js
// ─────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {

    case "ACTIVATE_GUARD":
      activateExamGuard();
      sendResponse({ success: true });
      break;

    case "DEACTIVATE_GUARD":
      pauseDetection();
      sendResponse({ success: true });
      break;

    case "GET_STATUS":
      // Return explicit local state — no cross-file variable references
      sendResponse({
        active:     guardAlreadyActivated && detectionActive,
        violated:   violationFired,
        isExamPage: isExamPage(),
      });
      break;

    case "MANUAL_TRIGGER_TEST":
      // Dev/test only
      onViolationDetected("DEFAULT");
      sendResponse({ success: true });
      break;
  }

  // Return true to keep the message channel open for async sendResponse
  return true;
});

// ─────────────────────────────────────────────
//  MAIN ACTIVATION
// ─────────────────────────────────────────────

function activateExamGuard() {
  // Hard guard — never activate twice on the same page
  if (guardAlreadyActivated) {
    console.info("[ExamGuard] Already active — skipping duplicate activation.");
    return;
  }
  guardAlreadyActivated = true;

  initContextMenuBlocker();
  initSelectionBlocker();
  initDragBlocker();
  initAllDetectors();

  chrome.runtime.sendMessage({
    type:  "GUARD_ACTIVATED",
    url:   window.location.href,
    title: document.title,
  });

  console.info("[ExamGuard] 🛡️ Guard activated on:", document.title);
}

// ─────────────────────────────────────────────
//  BOOT SEQUENCE
// ─────────────────────────────────────────────

(function boot() {
  // ── Immediate check ──
  function tryActivate() {
    if (!guardAlreadyActivated && isExamPage()) {
      activateExamGuard();
    }
  }

  // Wait for DOM if still loading, otherwise run now
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", tryActivate, { once: true });
  } else {
    tryActivate();
  }

  // ── SPA fallback ──
  // Some CBT platforms load the exam UI dynamically (React/Angular/Vue).
  // We watch for DOM changes and re-check — but disconnect as soon as we fire
  // or after a timeout to avoid watching forever on non-exam pages.

  if (!guardAlreadyActivated) {
    const bootObserver = new MutationObserver(() => {
      if (isExamPage()) {
        bootObserver.disconnect();
        activateExamGuard();
      }
    });

    bootObserver.observe(document.documentElement, {
      childList: true,
      subtree:   true,
    });

    // Stop watching after 30 seconds — if no exam detected, give up
    setTimeout(() => bootObserver.disconnect(), 30_000);
  }
})();
