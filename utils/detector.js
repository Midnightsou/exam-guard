/**
 * detector.js
 * All malpractice detection handlers.
 * Each detector is independent — registers its own event listeners.
 * All detectors call the central onViolationDetected() callback.
 */

let violationFired = false;        // Global guard — only fire once
let detectionActive = false;       // Set to true when exam session starts

// ─────────────────────────────────────────────
//  CENTRAL VIOLATION HANDLER
// ─────────────────────────────────────────────

/**
 * Called by any detector when a violation is confirmed.
 * Fires only once per session.
 * @param {string} violationType
 */
function onViolationDetected(violationType) {
  if (violationFired || !detectionActive) return;
  violationFired = true;

  console.warn(`[ExamGuard] Violation detected: ${violationType}`);

  // 1. Blur the screen immediately
  injectBlurOverlay(violationType);

  // 2. Attempt auto-submit
  setTimeout(() => {
    triggerAutoSubmit();
  }, 300); // Small delay so blur renders first
}

// ─────────────────────────────────────────────
//  1. TAB SWITCH DETECTOR
// ─────────────────────────────────────────────

function initTabSwitchDetector() {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      onViolationDetected("TAB_SWITCH");
    }
  });

  window.addEventListener("blur", () => {
    onViolationDetected("TAB_SWITCH");
  });
}

// ─────────────────────────────────────────────
//  2. COPY / PASTE DETECTOR
// ─────────────────────────────────────────────

function initCopyPasteDetector() {
  ["copy", "cut", "paste"].forEach((eventType) => {
    document.addEventListener(eventType, (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      onViolationDetected("COPY_PASTE");
    }, true);
  });
}

// ─────────────────────────────────────────────
//  3. DEVTOOLS DETECTOR  (F12, Ctrl+Shift+I/J/C, Ctrl+U)
// ─────────────────────────────────────────────

function initDevToolsDetector() {
  // Method 1 — Block known keyboard shortcuts
  const DEVTOOLS_COMBOS = [
    { key: "F12" },
    { key: "I",  ctrlKey: true, shiftKey: true },
    { key: "J",  ctrlKey: true, shiftKey: true },
    { key: "C",  ctrlKey: true, shiftKey: true },
    { key: "u",  ctrlKey: true },
    { key: "U",  ctrlKey: true },
    { key: "s",  ctrlKey: true },   // Save page source
    { key: "S",  ctrlKey: true },
  ];

  document.addEventListener("keydown", (e) => {
    const isMatch = DEVTOOLS_COMBOS.some((combo) => {
      return (
        e.key === combo.key &&
        !!combo.ctrlKey  === e.ctrlKey &&
        !!combo.shiftKey === e.shiftKey
      );
    });

    if (isMatch) {
      e.preventDefault();
      e.stopImmediatePropagation();
      onViolationDetected("DEVTOOLS");
    }
  }, true);

  // Method 2 — Size-based devtools open detection
  // DevTools opening shifts window.outerWidth vs window.innerWidth significantly
  const THRESHOLD = 160;
  let devtoolsCheckInterval = setInterval(() => {
    if (!detectionActive) return;
    const widthDiff  = window.outerWidth  - window.innerWidth;
    const heightDiff = window.outerHeight - window.innerHeight;
    if (widthDiff > THRESHOLD || heightDiff > THRESHOLD) {
      clearInterval(devtoolsCheckInterval);
      onViolationDetected("DEVTOOLS");
    }
  }, 1000);

  // Method 3 — debugger timing trick
  // A paused debugger causes measurable delay in this loop
  let devtoolsTimingCheck = setInterval(() => {
    if (!detectionActive) return;
    const start = performance.now();
    // eslint-disable-next-line no-debugger
    debugger;
    const elapsed = performance.now() - start;
    if (elapsed > 100) {
      clearInterval(devtoolsTimingCheck);
      onViolationDetected("DEVTOOLS");
    }
  }, 3000);
}

// ─────────────────────────────────────────────
//  4. SCREEN CAPTURE / RECORDING DETECTOR
// ─────────────────────────────────────────────

function initScreenCaptureDetector() {
  // Intercept getDisplayMedia (screen share / OBS capture)
  if (navigator.mediaDevices) {
    const originalGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(
      navigator.mediaDevices
    );
    navigator.mediaDevices.getDisplayMedia = async function (...args) {
      onViolationDetected("SCREEN_CAPTURE");
      // Still block the call — return a rejected promise
      return Promise.reject(new DOMException("Not allowed", "NotAllowedError"));
    };

    // Intercept getUserMedia (webcam/screen capture via older API)
    const originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices
    );
    navigator.mediaDevices.getUserMedia = async function (constraints) {
      if (constraints && (constraints.video || constraints.screen)) {
        onViolationDetected("SCREEN_CAPTURE");
        return Promise.reject(new DOMException("Not allowed", "NotAllowedError"));
      }
      return originalGetUserMedia(constraints);
    };
  }

  // Intercept legacy getUserMedia
  if (navigator.getUserMedia) {
    navigator.getUserMedia = function (constraints, success, error) {
      onViolationDetected("SCREEN_CAPTURE");
      if (error) error(new DOMException("Not allowed", "NotAllowedError"));
    };
  }
}

// ─────────────────────────────────────────────
//  5. DOM MUTATION DETECTOR
// ─────────────────────────────────────────────

function initDomMutationDetector() {
  const SUSPICIOUS_PATTERNS = [
    /cheat/i,
    /answer/i,
    /hack/i,
    /exploit/i,
    /tamper/i,
    /inject/i,
  ];

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      // Watch for injected script tags
      for (const node of mutation.addedNodes) {
        if (node.nodeName === "SCRIPT") {
          onViolationDetected("DOM_MUTATION");
          observer.disconnect();
          return;
        }

        // Watch for injected elements with suspicious content
        if (node.nodeType === Node.ELEMENT_NODE) {
          const text = (node.innerText || node.textContent || "").toLowerCase();
          const isSuspicious = SUSPICIOUS_PATTERNS.some((p) => p.test(text));
          if (isSuspicious && node.id !== "examguard-overlay") {
            onViolationDetected("DOM_MUTATION");
            observer.disconnect();
            return;
          }
        }
      }
    }
  });

  observer.observe(document.documentElement, {
    childList:  true,
    subtree:    true,
    attributes: false,
  });
}

// ─────────────────────────────────────────────
//  6. FULLSCREEN VIOLATION DETECTOR
// ─────────────────────────────────────────────

function initFullscreenDetector() {
  // Only enforce if the exam page itself requested fullscreen
  // We watch for fullscreen exits after an exam has gone fullscreen

  let wasFullscreen = false;

  const checkFullscreen = () => {
    const isFullscreen =
      !!document.fullscreenElement ||
      !!document.webkitFullscreenElement ||
      !!document.mozFullScreenElement;

    if (wasFullscreen && !isFullscreen) {
      onViolationDetected("FULLSCREEN_EXIT");
    }

    wasFullscreen = isFullscreen;
  };

  document.addEventListener("fullscreenchange",       checkFullscreen);
  document.addEventListener("webkitfullscreenchange", checkFullscreen);
  document.addEventListener("mozfullscreenchange",    checkFullscreen);

  // Also detect via window resize — user pressing Esc exits fullscreen
  window.addEventListener("resize", () => {
    // If screen is clearly not fullscreen anymore
    if (
      wasFullscreen &&
      (window.innerHeight < screen.height * 0.95 ||
        window.innerWidth < screen.width * 0.95)
    ) {
      onViolationDetected("FULLSCREEN_EXIT");
    }
  });
}

// ─────────────────────────────────────────────
//  7. RESTRICTED KEYBOARD SHORTCUT DETECTOR
// ─────────────────────────────────────────────

function initKeyboardShortcutDetector() {
  const BLOCKED_COMBOS = [
    { key: "Tab",    altKey: true },        // Alt+Tab (OS-level, best effort)
    { key: "Escape" },                       // Escape (exits fullscreen)
    { key: "F5" },                           // Refresh
    { key: "r",     ctrlKey: true },         // Ctrl+R refresh
    { key: "R",     ctrlKey: true },
    { key: "F11" },                          // Toggle fullscreen
    { key: "l",     ctrlKey: true },         // Address bar focus
    { key: "L",     ctrlKey: true },
    { key: "n",     ctrlKey: true },         // New window
    { key: "N",     ctrlKey: true },
    { key: "t",     ctrlKey: true },         // New tab
    { key: "T",     ctrlKey: true },
    { key: "w",     ctrlKey: true },         // Close tab
    { key: "W",     ctrlKey: true },
    { key: "Print" },                        // Print Screen
  ];

  document.addEventListener("keydown", (e) => {
    const isBlocked = BLOCKED_COMBOS.some((combo) => {
      return (
        e.key === combo.key &&
        !!combo.ctrlKey  === e.ctrlKey  &&
        !!combo.altKey   === e.altKey   &&
        !!combo.shiftKey === e.shiftKey
      );
    });

    if (isBlocked) {
      e.preventDefault();
      e.stopImmediatePropagation();

      // Only fire violation for the most critical ones
      const VIOLATION_TRIGGERS = ["Tab", "F5", "r", "R", "n", "N", "t", "T", "Print"];
      if (VIOLATION_TRIGGERS.includes(e.key)) {
        onViolationDetected("KEYBOARD_SHORTCUT");
      }
    }
  }, true);
}

// ─────────────────────────────────────────────
//  INIT ALL DETECTORS
// ─────────────────────────────────────────────

/**
 * Activates all detectors.
 * Called from content.js when the exam session starts.
 */
function initAllDetectors() {
  detectionActive = true;
  violationFired  = false;

  initTabSwitchDetector();
  initCopyPasteDetector();
  initDevToolsDetector();
  initScreenCaptureDetector();
  initDomMutationDetector();
  initFullscreenDetector();
  initKeyboardShortcutDetector();

  console.info("[ExamGuard] All detectors active.");
}

/**
 * Pauses detection — e.g., while extension popup is open.
 */
function pauseDetection() {
  detectionActive = false;
}

/**
 * Resumes detection.
 */
function resumeDetection() {
  detectionActive = true;
}
