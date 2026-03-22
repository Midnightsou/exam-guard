/**
 * submitter.js
 * Smart DOM submit scanner.
 * Attempts to find and trigger the exam's submit button.
 * Falls back to lockdown mode if no submit button is found.
 */

// Keywords that strongly suggest a submit/finish button
const SUBMIT_KEYWORDS = [
  "submit",
  "finish",
  "end exam",
  "end test",
  "submit exam",
  "submit test",
  "finish exam",
  "finish test",
  "complete exam",
  "done",
  "submit answers",
  "finish attempt",
  "submit attempt",
];

// Selectors that commonly wrap CBT submit actions
const SUBMIT_SELECTORS = [
  'button[type="submit"]',
  'input[type="submit"]',
  'button[id*="submit"]',
  'button[id*="finish"]',
  'button[id*="end"]',
  'button[class*="submit"]',
  'button[class*="finish"]',
  'a[id*="submit"]',
  'a[class*="submit"]',
  '[role="button"][id*="submit"]',
  '[role="button"][class*="submit"]',
  // JAMB-specific patterns
  'button[id*="btnSubmit"]',
  '#submitBtn',
  '#finishBtn',
  // Moodle
  'button[data-action="submit"]',
  '.submitbtns button',
  // Generic form submit
  'form button:last-of-type',
];

let lockdownInterval = null;
let submitAttempted = false;

/**
 * Main entry point.
 * Tries to submit the exam. Falls back to lockdown if it can't.
 */
function triggerAutoSubmit() {
  if (submitAttempted) return;
  submitAttempted = true;

  const submitted = attemptSmartSubmit();

  if (!submitted) {
    console.warn("[ExamGuard] No submit button found. Activating lockdown.");
    activateLockdown();
  }
}

/**
 * Scans the DOM for a submit button and clicks it.
 * Returns true if a candidate was found and clicked.
 */
function attemptSmartSubmit() {
  // Strategy 1 — known selectors
  for (const selector of SUBMIT_SELECTORS) {
    try {
      const el = document.querySelector(selector);
      if (el && isVisible(el)) {
        simulateClick(el);
        return true;
      }
    } catch (_) {}
  }

  // Strategy 2 — text content scan across all buttons and links
  const candidates = [
    ...document.querySelectorAll("button"),
    ...document.querySelectorAll('input[type="submit"]'),
    ...document.querySelectorAll('input[type="button"]'),
    ...document.querySelectorAll("a"),
    ...document.querySelectorAll('[role="button"]'),
  ];

  const scored = candidates
    .filter(isVisible)
    .map((el) => ({
      el,
      score: scoreElement(el),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    simulateClick(scored[0].el);
    return true;
  }

  // Strategy 3 — look inside iframes (some CBT platforms use iframes)
  try {
    const frames = document.querySelectorAll("iframe");
    for (const frame of frames) {
      try {
        const frameDoc = frame.contentDocument || frame.contentWindow.document;
        if (!frameDoc) continue;
        const frameBtn = findSubmitInDocument(frameDoc);
        if (frameBtn) {
          simulateClick(frameBtn);
          return true;
        }
      } catch (_) {}
    }
  } catch (_) {}

  return false;
}

/**
 * Scores an element on how likely it is to be a submit button.
 */
function scoreElement(el) {
  const text = (el.innerText || el.value || el.getAttribute("aria-label") || "")
    .toLowerCase()
    .trim();

  const id = (el.id || "").toLowerCase();
  const cls = (el.className || "").toLowerCase();

  let score = 0;

  for (const keyword of SUBMIT_KEYWORDS) {
    if (text === keyword) score += 10;         // exact match
    else if (text.includes(keyword)) score += 6; // partial match
    if (id.includes(keyword)) score += 4;
    if (cls.includes(keyword)) score += 3;
  }

  return score;
}

/**
 * Searches for a submit button within a given document (for iframe support).
 */
function findSubmitInDocument(doc) {
  for (const selector of SUBMIT_SELECTORS) {
    try {
      const el = doc.querySelector(selector);
      if (el && isVisible(el)) return el;
    } catch (_) {}
  }
  return null;
}

/**
 * Simulates a real user click — dispatches mousedown, mouseup, click.
 */
function simulateClick(el) {
  ["mousedown", "mouseup", "click"].forEach((eventType) => {
    el.dispatchEvent(new MouseEvent(eventType, { bubbles: true, cancelable: true }));
  });
  // Also attempt direct .click() as fallback
  if (typeof el.click === "function") el.click();
}

/**
 * Checks whether an element is visible in the DOM.
 */
function isVisible(el) {
  if (!el) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Lockdown mode — when no submit button is found.
 * Freezes the page completely. Exam timer will naturally expire.
 * Reinforces the overlay every 500ms to prevent JS removal attempts.
 */
function activateLockdown() {
  // Disable all inputs, buttons, links
  freezePage();

  // Re-inject overlay periodically in case the exam page tries to remove it
  lockdownInterval = setInterval(() => {
    if (!isOverlayActive()) {
      injectBlurOverlay("DEFAULT");
    }
    freezePage();
  }, 500);
}

/**
 * Disables all interactive elements on the page.
 */
function freezePage() {
  const interactives = document.querySelectorAll(
    "input, button, select, textarea, a, [role='button'], [tabindex]"
  );
  interactives.forEach((el) => {
    el.disabled = true;
    el.style.pointerEvents = "none";
  });

  // Prevent form submissions
  document.querySelectorAll("form").forEach((form) => {
    form.addEventListener("submit", (e) => e.preventDefault(), true);
  });
}
