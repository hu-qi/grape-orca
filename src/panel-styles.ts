export const PANEL_CSS = `
:root {
  --g-accent: #007aff;
  --g-accent-bg: color-mix(in srgb, #007aff 10%, transparent);
  --g-accent-border: color-mix(in srgb, #007aff 26%, transparent);
  --g-ok: #1a8f3e;
  --g-ok-bg: color-mix(in srgb, #1a8f3e 10%, transparent);
  --g-warn: #b26200;
  --g-warn-bg: color-mix(in srgb, #b26200 11%, transparent);
  --g-err: var(--orca-destructive, #d92d20);
  --g-err-bg: color-mix(in srgb, var(--orca-destructive, #d92d20) 10%, transparent);
  --g-info: var(--g-accent);
  --g-info-bg: var(--g-accent-bg);
  --g-radius: 10px;
  --g-card-radius: 12px;
  --g-hairline: color-mix(in srgb, var(--orca-border) 68%, transparent);
  --g-surface: color-mix(in srgb, var(--orca-card) 86%, var(--orca-background));
  --g-inset-bg: color-mix(in srgb, var(--orca-muted) 56%, transparent);
  --g-ease: cubic-bezier(0.22, 1, 0.36, 1);
}
html.dark {
  --g-accent: #0a84ff;
  --g-accent-bg: color-mix(in srgb, #0a84ff 15%, transparent);
  --g-accent-border: color-mix(in srgb, #0a84ff 32%, transparent);
  --g-ok: #30d158;
  --g-ok-bg: color-mix(in srgb, #30d158 13%, transparent);
  --g-warn: #ffd60a;
  --g-warn-bg: color-mix(in srgb, #ffd60a 13%, transparent);
  --g-err: #ff453a;
  --g-err-bg: color-mix(in srgb, #ff453a 14%, transparent);
  --g-surface: color-mix(in srgb, var(--orca-card) 92%, var(--orca-background));
  --g-inset-bg: color-mix(in srgb, var(--orca-muted) 44%, transparent);
}

* { box-sizing: border-box; }
::selection {
  background: color-mix(in srgb, var(--g-accent) 24%, transparent);
}
*::-webkit-scrollbar {
  width: 5px;
  height: 5px;
}
*::-webkit-scrollbar-track {
  background: transparent;
}
*::-webkit-scrollbar-thumb {
  background: color-mix(in srgb, var(--orca-muted-foreground) 22%, transparent);
  border-radius: 999px;
}
*::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--orca-muted-foreground) 40%, transparent);
}

html, body {
  margin: 0;
  padding: 0;
  height: 100%;
  background: var(--orca-background);
  color: var(--orca-foreground);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "HarmonyOS Sans SC", "PingFang SC", var(--orca-font-sans, "Segoe UI"), sans-serif;
  font-size: 13px;
  line-height: 1.48;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
button, input, textarea, select {
  font: inherit;
  color: inherit;
}
:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--g-accent) 65%, transparent);
  outline-offset: 1px;
}

.g-app {
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-height: 0;
}

/* ── Header ── */
.g-header {
  flex: none;
  padding: 9px 14px;
  border-bottom: 1px solid var(--g-hairline);
  background: color-mix(in srgb, var(--orca-background) 86%, transparent);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 20;
}
.g-header-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.g-seg {
  display: inline-flex;
  flex: 1;
  min-width: 0;
  background: var(--g-inset-bg);
  border-radius: 9px;
  padding: 2px;
  gap: 2px;
}
.g-seg-btn {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--orca-muted-foreground);
  padding: 4px 6px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: background .16s var(--g-ease), color .14s ease, box-shadow .16s var(--g-ease);
}
.g-seg-btn:hover:not(.active) {
  color: var(--orca-foreground);
}
.g-seg-btn.active {
  background: var(--orca-card);
  color: var(--orca-foreground);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 0.5px var(--g-hairline);
}

.g-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 28px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ── Buttons ── */
.g-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid var(--g-hairline);
  background: var(--orca-card);
  color: var(--orca-foreground);
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: background .13s ease, border-color .13s ease, opacity .13s ease, transform .1s var(--g-ease);
}
.g-btn:hover:not(:disabled) {
  background: var(--orca-accent);
}
.g-btn:active:not(:disabled) {
  transform: scale(0.97);
}
.g-btn:disabled {
  opacity: 0.42;
  cursor: default;
}
.g-btn-primary {
  background: var(--orca-primary);
  color: var(--orca-primary-foreground);
  border-color: transparent;
}
.g-btn-primary:hover:not(:disabled) {
  filter: brightness(1.08);
  background: var(--orca-primary);
}
.g-btn-tinted {
  background: var(--g-accent-bg);
  color: var(--g-accent);
  border-color: transparent;
}
.g-btn-tinted:hover:not(:disabled) {
  background: color-mix(in srgb, var(--g-accent) 18%, transparent);
}
.g-btn-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--orca-muted-foreground);
}
.g-btn-ghost:hover:not(:disabled) {
  background: var(--g-inset-bg);
  color: var(--orca-foreground);
}
.g-btn-danger {
  color: var(--g-err);
  border-color: color-mix(in srgb, var(--g-err) 30%, transparent);
  background: transparent;
}
.g-btn-danger:hover:not(:disabled) {
  background: var(--g-err-bg);
}
.g-btn-xs {
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
  border-radius: 6px;
  gap: 4px;
}
.g-btn-pill {
  border-radius: 999px;
  padding: 0 11px;
}

/* ── Surfaces & Inset Grouped Lists (macOS / HarmonyOS Native) ── */
.g-card {
  background: var(--g-surface);
  color: var(--orca-card-foreground);
  border: 1px solid var(--g-hairline);
  border-radius: var(--g-card-radius);
  padding: 12px 13px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.g-card-muted {
  background: var(--g-inset-bg);
}
.g-inset {
  background: var(--g-inset-bg);
  border-radius: 10px;
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.g-group {
  background: var(--g-surface);
  border: 1px solid var(--g-hairline);
  border-radius: var(--g-card-radius);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.g-group-row {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  cursor: pointer;
  transition: background .12s ease;
}
.g-group-row + .g-group-row {
  border-top: 1px solid var(--g-hairline);
}
.g-group-row:hover {
  background: color-mix(in srgb, var(--orca-accent) 62%, transparent);
}
.g-group-row-static {
  cursor: default;
}
.g-group-row-static:hover {
  background: transparent;
}

.g-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.g-row-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.g-wrap {
  flex-wrap: wrap;
}
.g-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* ── Typography ── */
.g-title {
  font-weight: 600;
  font-size: 13px;
  letter-spacing: -0.015em;
  line-height: 1.35;
}
.g-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 2px 0;
  font-size: 11px;
  font-weight: 600;
  color: var(--orca-muted-foreground);
  letter-spacing: 0.03em;
  text-transform: uppercase;
  cursor: pointer;
  user-select: none;
}
.g-section-head:hover {
  color: var(--orca-foreground);
}
.g-muted {
  color: var(--orca-muted-foreground);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.g-caption {
  color: var(--orca-muted-foreground);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.g-mono {
  font-family: var(--orca-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* ── Empty State (Editorial, Unboxed) ── */
.g-empty {
  padding: 36px 18px 28px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
}
.g-empty-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--g-inset-bg);
  color: var(--orca-muted-foreground);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 2px;
}

/* ── Status Dots & Quiet Badges ── */
.g-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1.5px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  background: var(--g-inset-bg);
  color: var(--orca-muted-foreground);
  white-space: nowrap;
}
.g-tag-ok { color: var(--g-ok); background: var(--g-ok-bg); }
.g-tag-warn { color: var(--g-warn); background: var(--g-warn-bg); }
.g-tag-err { color: var(--g-err); background: var(--g-err-bg); }
.g-tag-info { color: var(--g-info); background: var(--g-info-bg); }

.g-status-text {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--orca-muted-foreground);
  white-space: nowrap;
}
.g-status-ok { color: var(--g-ok); }
.g-status-warn { color: var(--g-warn); }
.g-status-err { color: var(--g-err); }
.g-status-info { color: var(--g-info); }

.g-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  display: inline-block;
  flex-shrink: 0;
  background: var(--orca-muted-foreground);
}
.g-dot-ok { background: var(--g-ok); }
.g-dot-warn { background: var(--g-warn); }
.g-dot-err { background: var(--g-err); }
.g-dot-info { background: var(--g-info); }

/* ── Inputs & Select ── */
.g-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}
.g-search-icon {
  position: absolute;
  left: 10px;
  color: var(--orca-muted-foreground);
  pointer-events: none;
  display: inline-flex;
  opacity: 0.7;
}
.g-input, .g-textarea, .g-select {
  width: 100%;
  background: var(--orca-background);
  color: var(--orca-foreground);
  border: 1px solid var(--orca-input, var(--g-hairline));
  border-radius: 9px;
  padding: 5px 10px;
  font-size: 12.5px;
  outline: none;
  transition: border-color .14s ease, box-shadow .14s ease;
}
.g-input {
  height: 30px;
}
.g-select-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 100%;
  min-width: 0;
}
.g-select {
  appearance: none;
  -webkit-appearance: none;
  height: 30px;
  padding: 4px 28px 4px 10px;
  cursor: pointer;
  text-overflow: ellipsis;
}
.g-select-chev {
  position: absolute;
  right: 9px;
  pointer-events: none;
  display: inline-flex;
  color: var(--orca-muted-foreground);
  opacity: 0.75;
}
.g-search-wrap .g-input {
  padding-left: 30px;
  border-radius: 9px;
}
.g-input:focus, .g-textarea:focus, .g-select:focus {
  border-color: var(--g-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--g-accent) 15%, transparent);
}
.g-textarea {
  resize: vertical;
  min-height: 64px;
  line-height: 1.5;
  padding: 8px 10px;
}

/* ── Callouts & Toasts ── */
.g-callout {
  padding: 8px 11px;
  border-radius: 9px;
  background: var(--g-inset-bg);
  font-size: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.g-callout-err { background: var(--g-err-bg); color: var(--g-err); }
.g-callout-warn { background: var(--g-warn-bg); color: var(--g-warn); }
.g-callout-ok { background: var(--g-ok-bg); color: var(--g-ok); }
.g-callout-info { background: var(--g-info-bg); color: var(--g-info); }

@keyframes g-toast-in {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}
.g-toast {
  padding: 6px 10px;
  border-radius: 9px;
  font-size: 12px;
  border: 1px solid var(--g-hairline);
  animation: g-toast-in 0.16s var(--g-ease);
}

/* ── Sleek Pipeline Stepper (No Box-Chain Clutter) ── */
.g-stepper {
  display: flex;
  align-items: stretch;
  gap: 4px;
  overflow-x: auto;
  padding: 2px 0;
}
.g-step {
  flex: 1 0 76px;
  min-width: 76px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 6px 5px;
  border-radius: 8px;
  background: var(--g-inset-bg);
  position: relative;
}
.g-step-bar {
  height: 2.5px;
  border-radius: 999px;
  background: var(--g-hairline);
  margin-bottom: 1px;
}
.g-step-2 .g-step-bar { background: var(--g-ok); }
.g-step-1 .g-step-bar, .g-step-1 { background: var(--g-accent-bg); }
.g-step-1 .g-step-bar { background: var(--g-accent); }
.g-step-3 .g-step-bar { background: var(--g-err); }
.g-step-4 .g-step-bar, .g-step-6 .g-step-bar { background: var(--g-warn); }
.g-step-0, .g-step-5 { opacity: 0.62; }
.g-step-tag {
  font-weight: 600;
  font-size: 11px;
  letter-spacing: 0.02em;
  display: flex;
  align-items: center;
  gap: 4px;
}
.g-step-meta {
  font-size: 10.5px;
  color: var(--orca-muted-foreground);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

/* ── Filter Bar (Clean Segmented/Chip Strip) ── */
.g-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}
.g-chip {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--g-inset-bg);
  color: var(--orca-muted-foreground);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: background .12s ease, color .12s ease;
}
.g-chip:hover {
  color: var(--orca-foreground);
}
.g-chip.active {
  background: var(--g-accent-bg);
  color: var(--g-accent);
  font-weight: 600;
}

/* ── Settings / Inspector Key-Value Group ── */
.g-kv-group {
  border-radius: 10px;
  background: var(--g-surface);
  border: 1px solid var(--g-hairline);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.g-kv-row {
  display: grid;
  grid-template-columns: 84px 1fr;
  gap: 8px;
  padding: 8px 11px;
  font-size: 12px;
  align-items: baseline;
}
.g-kv-row + .g-kv-row {
  border-top: 1px solid var(--g-hairline);
}
.g-kv-k { color: var(--orca-muted-foreground); font-size: 11.5px; }
.g-kv-v { word-break: break-word; font-variant-numeric: tabular-nums; }

.g-stat-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-radius: 10px;
  background: var(--g-surface);
  border: 1px solid var(--g-hairline);
  overflow: hidden;
}
.g-stat {
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.g-stat + .g-stat {
  border-left: 1px solid var(--g-hairline);
}
.g-stat-val {
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}

/* ── Event Timeline ── */
.g-timeline {
  display: flex;
  flex-direction: column;
  padding-left: 13px;
  border-left: 1.5px solid var(--g-hairline);
  margin-left: 5px;
  gap: 11px;
}
.g-timeline-item {
  position: relative;
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}
.g-timeline-dot {
  position: absolute;
  left: -17px;
  top: 5px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--orca-muted-foreground);
  border: 1.5px solid var(--orca-background);
}

/* ── Machine Hero Header ── */
.g-machine-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 2px 0;
}
.g-dot-lg {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  display: inline-block;
  flex-shrink: 0;
}

/* ── Chat Experience ── */
.g-chat-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 160px;
  overflow-y: auto;
  padding-right: 2px;
}
.g-chat-item {
  padding: 7px 9px;
  border-radius: 8px;
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  transition: background .12s ease;
}
.g-chat-item:hover {
  background: var(--g-inset-bg);
}
.g-chat-item.active {
  background: var(--g-accent-bg);
  color: var(--g-accent);
}
.g-chat-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 500;
  min-width: 0;
  flex: 1;
}
.g-chat-time {
  color: var(--orca-muted-foreground);
  font-size: 11px;
  white-space: nowrap;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}
.g-chat-msgs {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: clamp(280px, 54vh, 580px);
  overflow-y: auto;
  padding: 10px 2px;
  border-top: 1px solid var(--g-hairline);
  border-bottom: 1px solid var(--g-hairline);
}
.g-msg {
  max-width: 88%;
  padding: 9px 13px;
  border-radius: 16px;
  background: var(--g-inset-bg);
  word-break: break-word;
  font-size: 12.5px;
  line-height: 1.52;
}
.g-msg-user {
  align-self: flex-end;
  background: var(--g-accent-bg);
  border: 1px solid var(--g-accent-border);
  border-bottom-right-radius: 5px;
}
.g-msg-assistant {
  align-self: flex-start;
  border-bottom-left-radius: 5px;
}

.g-md p { margin: 0 0 6px; }
.g-md p:last-child { margin-bottom: 0; }
.g-md pre {
  margin: 5px 0;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--orca-background);
  border: 1px solid var(--g-hairline);
  overflow-x: auto;
  font-family: var(--orca-font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
}
.g-md code {
  font-family: var(--orca-font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  background: color-mix(in srgb, var(--orca-background) 75%, transparent);
  padding: 1px 4px;
  border-radius: 4px;
}
.g-md pre code { background: transparent; padding: 0; }
.g-md ul, .g-md ol { margin: 4px 0 6px 18px; padding: 0; }
.g-md img { max-width: 100%; border-radius: 9px; margin-top: 4px; }
.g-code-wrap {
  position: relative;
  margin: 5px 0;
}
.g-code-copy {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 2px 7px;
  font-size: 10.5px;
  border-radius: 6px;
  border: 1px solid var(--g-hairline);
  background: var(--orca-card);
  color: var(--orca-muted-foreground);
  cursor: pointer;
  opacity: 0;
  transition: opacity .14s ease, color .14s ease;
}
.g-code-wrap:hover .g-code-copy, .g-code-copy:focus-visible {
  opacity: 1;
}
.g-code-copy:hover {
  color: var(--orca-foreground);
}

/* ── Modern AI Chat Composer ── */
.g-thumb-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 12px 0;
}
.g-composer {
  display: flex;
  flex-direction: column;
  background: var(--orca-background);
  border: 1px solid var(--orca-input, var(--g-hairline));
  border-radius: 16px;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.g-composer:focus-within {
  border-color: var(--g-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--g-accent) 16%, transparent);
}
.g-composer-input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--orca-foreground);
  padding: 10px 13px 4px;
  font-size: 13px;
  line-height: 1.48;
  min-height: 36px;
  max-height: 144px;
  resize: none;
  outline: none;
  overflow-y: auto;
}
.g-composer-input:focus-visible {
  outline: none;
}
.g-composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px 8px;
}
.g-icon-btn {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--orca-muted-foreground);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background .13s ease, color .13s ease, transform .1s ease;
}
.g-icon-btn:hover:not(:disabled) {
  background: var(--g-inset-bg);
  color: var(--orca-foreground);
}
.g-icon-btn:active:not(:disabled) {
  transform: scale(0.92);
}
.g-send-btn {
  width: 30px;
  height: 30px;
  border-radius: 999px;
  border: none;
  background: var(--orca-primary);
  color: var(--orca-primary-foreground);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: opacity .14s ease, transform .1s ease, filter .14s ease;
}
.g-send-btn:hover:not(:disabled) {
  filter: brightness(1.08);
}
.g-send-btn:active:not(:disabled) {
  transform: scale(0.92);
}
.g-send-btn:disabled {
  opacity: 0.3;
  cursor: default;
}
.g-send-btn.stop {
  background: var(--g-err);
  color: #fff;
}
.g-composer-hint {
  font-size: 11px;
  color: var(--orca-muted-foreground);
  opacity: 0.72;
}
.g-thumb {
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: 9px;
  overflow: hidden;
  border: 1px solid var(--g-hairline);
  background: var(--orca-muted);
}
.g-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.g-thumb-rm {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 16px;
  height: 16px;
  border-radius: 999px;
  border: none;
  background: rgba(0, 0, 0, 0.65);
  color: #fff;
  font-size: 11px;
  line-height: 16px;
  text-align: center;
  cursor: pointer;
  padding: 0;
}

/* ── GenUI Quick Prompts ── */
.g-prompt-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px 0;
}
.g-prompt-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--g-hairline);
  background: var(--orca-background);
  color: var(--orca-foreground);
  font-size: 12px;
  cursor: pointer;
  transition: background .14s ease, border-color .14s ease;
}
.g-prompt-chip:hover {
  background: var(--g-accent-bg);
  border-color: var(--g-accent-border);
}

@keyframes g-pulse {
  0%, 80%, 100% { opacity: 0.25; transform: scale(0.85); }
  40% { opacity: 1; transform: scale(1); }
}
.g-typing {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.g-typing i {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  background: var(--orca-muted-foreground);
  display: inline-block;
  animation: g-pulse 1.2s infinite ease-in-out;
}
.g-typing i:nth-child(2) { animation-delay: 0.2s; }
.g-typing i:nth-child(3) { animation-delay: 0.4s; }

/* ── Modals ── */
@keyframes g-modal-in {
  from { opacity: 0; transform: translateY(8px) scale(0.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
.g-modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.34);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  z-index: 99;
}
.g-modal {
  width: 100%;
  max-width: 460px;
  max-height: 90vh;
  overflow-y: auto;
  background: var(--orca-popover, var(--orca-card));
  color: var(--orca-popover-foreground, var(--orca-foreground));
  border: 1px solid var(--g-hairline);
  border-radius: 15px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.22);
  animation: g-modal-in 0.18s var(--g-ease);
}

@media (prefers-reduced-motion: reduce) {
  .g-modal, .g-toast { animation: none; }
  .g-btn, .g-seg-btn, .g-group-row, .g-prompt-chip, .g-icon-btn, .g-send-btn { transition: none; }
  .g-typing i { animation: none; opacity: 0.6; }
}

.g-pre-log {
  margin: 0;
  padding: 9px 11px;
  border-radius: 9px;
  background: var(--orca-background);
  border: 1px solid var(--g-hairline);
  font-family: var(--orca-font-mono, ui-monospace, SFMono-Regular, monospace);
  font-size: 11px;
  max-height: 160px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
details summary {
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  color: var(--orca-muted-foreground);
  user-select: none;
}
`
