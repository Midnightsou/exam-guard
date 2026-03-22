/**
 * blur.js
 * Handles screen blur and violation overlay injection.
 * Uses an iframe pointing to overlay.html (extension origin) so the
 * exam page's JavaScript cannot read, modify, or remove the overlay content.
 */

const OVERLAY_IFRAME_ID = "examguard-overlay-frame";
const OVERLAY_SHIELD_ID = "examguard-shield";

/**
 * Injects the full-screen violation overlay as an iframe.
 * The iframe loads overlay.html from the extension's own origin —
 * completely isolated from the exam page's JS and CSS.
 *
 * @param {string} violationType - matches a key in overlay.html's VIOLATION_MESSAGES
 */
function injectBlurOverlay(violationType = "DEFAULT") {
  // Prevent duplicate overlays
  if (document.getElementById(OVERLAY_IFRAME_ID)) return;

  // ── Step 1: Blur shield injected immediately (before iframe loads) ──
  const shield = document.createElement("div");
  shield.id = OVERLAY_SHIELD_ID;
  Object.assign(shield.style, {
    position:             "fixed",
    inset:                "0",
    zIndex:               "2147483646",
    backdropFilter:       "blur(20px)",
    webkitBackdropFilter: "blur(20px)",
    backgroundColor:      "rgba(0,0,0,0.75)",
    pointerEvents:        "all",
    cursor:               "not-allowed",
  });
  shield.addEventListener("contextmenu", (e) => e.preventDefault());
  document.documentElement.appendChild(shield);

  // Freeze body scrolling and interaction
  document.body.style.overflow     = "hidden";
  document.body.style.userSelect   = "none";
  document.body.style.pointerEvents = "none";

  // ── Step 2: Inject the iframe on top ──
  const overlayUrl = chrome.runtime.getURL(
    `overlay/overlay.html#${violationType}`
  );

  const iframe = document.createElement("iframe");
  iframe.id  = OVERLAY_IFRAME_ID;
  iframe.src = overlayUrl;

  Object.assign(iframe.style, {
    position:      "fixed",
    inset:         "0",
    width:         "100vw",
    height:        "100vh",
    zIndex:        "2147483647",
    border:        "none",
    margin:        "0",
    padding:       "0",
    background:    "transparent",
    pointerEvents: "all",
    cursor:        "not-allowed",
  });

  iframe.setAttribute("sandbox",        "allow-scripts allow-same-origin");
  iframe.setAttribute("allowfullscreen","false");
  iframe.setAttribute("tabindex",       "-1");

  document.documentElement.appendChild(iframe);

  // ── Step 3: Mutation guard ──
  // Re-inject if the exam page attempts to remove our overlay
  const removalGuard = new MutationObserver(() => {
    const frameGone  = !document.getElementById(OVERLAY_IFRAME_ID);
    const shieldGone = !document.getElementById(OVERLAY_SHIELD_ID);
    if (frameGone || shieldGone) {
      removalGuard.disconnect();
      injectBlurOverlay(violationType);
    }
  });

  removalGuard.observe(document.documentElement, {
    childList: true,
    subtree:   false,
  });
}

/**
 * Returns true if the overlay is currently active.
 * @returns {boolean}
 */
function isOverlayActive() {
  return !!document.getElementById(OVERLAY_IFRAME_ID);
}

/**
 * Removes the overlay — DEV/TEST only, never called in production.
 */
function removeBlurOverlay() {
  document.getElementById(OVERLAY_IFRAME_ID)?.remove();
  document.getElementById(OVERLAY_SHIELD_ID)?.remove();
  document.body.style.overflow      = "";
  document.body.style.userSelect    = "";
  document.body.style.pointerEvents = "";
}
