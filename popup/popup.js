/**
 * popup.js
 * Handles popup UI state — reads guard status from background/content.
 */

document.addEventListener("DOMContentLoaded", () => {
  const statusDot    = document.getElementById("statusDot");
  const statusLabel  = document.getElementById("statusLabel");
  const statusDesc   = document.getElementById("statusDesc");
  const activateBtn  = document.getElementById("activateBtn");
  const versionEl    = document.getElementById("version");

  // Set version from manifest
  const manifest = chrome.runtime.getManifest();
  versionEl.textContent = `v${manifest.version}`;

  // ── Fetch status from content script via background ──
  chrome.runtime.sendMessage({ type: "REQUEST_CONTENT_STATUS" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      setStatus("inactive", "Not active", "No exam page detected on this tab.");
      return;
    }

    if (res.violated) {
      setStatus("violated", "Violation Fired", "Exam was terminated on this page.");
      activateBtn.textContent = "Exam Terminated";
      activateBtn.disabled = true;
      activateBtn.classList.add("already-active");
      return;
    }

    if (res.active) {
      setStatus("active", "Guard Active", "ExamGuard is monitoring this exam page.");
      activateBtn.textContent = "✓ Already Active";
      activateBtn.classList.add("already-active");
      activateBtn.disabled = true;
      return;
    }

    if (res.isExamPage) {
      setStatus("inactive", "Exam Page Detected", "Guard is initializing on this page.");
    } else {
      setStatus("inactive", "Not an Exam Page", "Navigate to a CBT exam to activate.");
    }
  });

  // ── Manual Activate Button ──
  activateBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "MANUAL_ACTIVATE" }, (res) => {
      if (res?.success) {
        setStatus("active", "Guard Active", "ExamGuard is now monitoring this page.");
        activateBtn.textContent = "✓ Activated";
        activateBtn.classList.add("already-active");
        activateBtn.disabled = true;
      }
    });
  });

  // ── Helpers ──
  function setStatus(state, label, desc) {
    statusDot.className   = `status-dot ${state}`;
    statusLabel.textContent = label;
    statusDesc.textContent  = desc;
  }
});
