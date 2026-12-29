export const PANEL_CSS = `
:root {
  --g-accent: #007aff;
  --g-accent-bg: color-mix(in srgb, #007aff 10%, transparent);
  --g-accent-border: color-mix(in srgb, #007aff 28%, transparent);
  --g-ok: #1a8f3e;
  --g-ok-bg: color-mix(in srgb, #1a8f3e 10%, transparent);
  --g-warn: #b26200;
  --g-warn-bg: color-mix(in srgb, #b26200 11%, transparent);
  --g-err: var(--orca-destructive, #d92d20);
  --g-err-bg: color-mix(in srgb, var(--orca-destructive, #d92d20) 10%, transparent);
  --g-info: var(--g-accent);
  --g-info-bg: var(--g-accent-bg);
  --g-radius: 10px;
  --g-card-radius: 14px;
  --g-hairline: color-mix(in srgb, var(--orca-border) 72%, transparent);
  --g-inset-bg: color-mix(in srgb, var(--orca-muted) 64%, transparent);
  --g-card-shadow: 0 1px 2px rgba(0, 0, 0, 0.035), 0 4px 12px rgba(0, 0, 0, 0.025);
  --g-ease: cubic-bezier(0.22, 1, 0.36, 1);
}
html.dark {
  --g-accent: #0a84ff;
  --g-accent-bg: color-mix(in srgb, #0a84ff 15%, transparent);
  --g-accent-border: color-mix(in srgb, #0a84ff 34%, transparent);
  --g-ok: #30d158;
  --g-ok-bg: color-mix(in srgb, #30d158 13%, transparent);
  --g-warn: #ffd60a;
  --g-warn-bg: color-mix(in srgb, #ffd60a 13%, transparent);
  --g-err: #ff453a;
  --g-err-bg: color-mix(in srgb, #ff453a 14%, transparent);
  --g-inset-bg: color-mix(in srgb, var(--orca-muted) 52%, transparent);
  --g-card-shadow: 0 1px 2px rgba(0, 0, 0, 0.24), 0 6px 16px rgba(0, 0, 0, 0.14);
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
  background: color-mix(in srgb, var(--orca-muted-foreground) 24%, transparent);
  border-radius: 999px;
}
*::-webkit-scrollbar-thumb:hover {
  background: color-mix(in srgb, var(--orca-muted-foreground) 42%, transparent);
}

html, body {
  margin: 0;
  padding: 0;
  height: 100%;
  background: var(--orca-background);
  color: var(--orca-foreground);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "HarmonyOS Sans SC", "PingFang SC", var(--orca-font-sans, "Segoe UI"), sans-serif;
  font-size: 13px;
  line-height: 1.5;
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

/* ── Sticky Translucent Header (Apple macOS / HarmonyOS Vibrancy) ── */
.g-header {
  flex: none;
  padding: 10px 14px;
  border-bottom: 1px solid var(--g-hairline);
  background: color-mix(in srgb, var(--orca-background) 84%, transparent);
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
  border: 1px solid var(--g-hairline);
  border-radius: 10px;
  padding: 2px;
  gap: 2px;
}
.g-seg-btn {
  flex: 1;
  border: none;
  background: transparent;
  color: var(--orca-muted-foreground);
  padding: 4px 6px;
  border-radius: 7.5px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: background .18s var(--g-ease), color .16s ease, box-shadow .18s var(--g-ease), transform .12s ease;
}
.g-seg-btn:hover:not(.active) {
  color: var(--orca-foreground);
}
.g-seg-btn:active {
  transform: scale(0.97);
}
.g-seg-btn.active {
  background: var(--orca-card);
  color: var(--orca-foreground);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), 0 0 0 0.5px rgba(0, 0, 0, 0.05);
}

.g-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 28px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* ── Buttons & Controls ── */
.g-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 9px;
  border: 1px solid var(--g-hairline);
  background: var(--orca-card);
  color: var(--orca-foreground);
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: background .14s ease, border-color .14s ease, opacity .14s ease, transform .1s var(--g-ease);
}
.g-btn:hover:not(:disabled) {
  background: var(--orca-accent);
  border-color: color-mix(in srgb, var(--orca-border) 100%, transparent);
}
.g-btn:active:not(:disabled) {
  transform: scale(0.97);
}
.g-btn:disabled {
  opacity: 0.45;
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
  border-color: transparent;
}
.g-btn-ghost {
  background: transparent;
  border-color: transparent;
  color: var(--orca-muted-foreground);
}
.g-btn-ghost:hover:not(:disabled) {
  background: var(--orca-accent);
  color: var(--orca-foreground);
  border-color: transparent;
}
.g-btn-danger {
  color: var(--g-err);
  border-color: color-mix(in srgb, var(--g-err) 32%, transparent);
  background: transparent;
}
.g-btn-danger:hover:not(:disabled) {
  background: var(--g-err-bg);
  border-color: color-mix(in srgb, var(--g-err) 45%, transparent);
}
.g-btn-xs {
  padding: 3px 8px;
  font-size: 11px;
  border-radius: 7px;
  gap: 4px;
}
.g-btn-pill {
  border-radius: 999px;
  padding: 4px 10px;
}

/* ── Cards & Grouped Surfaces (HarmonyOS / macOS Inspector) ── */
.g-card {
  background: var(--orca-card);
  color: var(--orca-card-foreground);
  border: 1px solid var(--g-hairline);
  border-radius: var(--g-card-radius);
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: var(--g-card-shadow);
}
.g-card-muted {
  background: var(--g-inset-bg);
  box-shadow: none;
}
.g-inset {
  background: var(--g-inset-bg);
  border-radius: 11px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.g-divider {
  height: 1px;
  background: var(--g-hairline);
  margin: 2px 0;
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
  gap: 7px;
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
  padding: 4px 2px 2px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--orca-muted-foreground);
  letter-spacing: 0.01em;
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
.g-mono {
  font-family: var(--orca-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* ── Status Pills & Dots ── */
.g-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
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

.g-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  display: inline-block;
  flex-shrink: 0;
}
.g-dot-ok { background: var(--g-ok); }
.g-dot-warn { background: var(--g-warn); }
.g-dot-err { background: var(--g-err); }
.g-dot-info { background: var(--g-info); }

/* ── Inputs & Search Bar ── */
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
  opacity: 0.75;
}
.g-input, .g-textarea, .g-select {
  width: 100%;
  background: var(--orca-background);
  color: var(--orca-foreground);
  border: 1px solid var(--orca-input, var(--g-hairline));
  border-radius: 9px;
  padding: 6px 10px;
  font-size: 12.5px;
  outline: none;
  transition: border-color .14s ease, box-shadow .14s ease;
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
  opacity: 0.78;
}
.g-search-wrap .g-input {
  padding-left: 30px;
  border-radius: 10px;
}
.g-input:focus, .g-textarea:focus, .g-select:focus {
  border-color: var(--g-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--g-accent) 16%, transparent);
}
.g-textarea {
  resize: vertical;
  min-height: 64px;
  line-height: 1.5;
}

/* ── Callouts & Toasts ── */
.g-callout {
  padding: 8px 11px;
  border-radius: 10px;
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
  border-radius: 10px;
  font-size: 12px;
  border: 1px solid var(--g-hairline);
  animation: g-toast-in 0.18s var(--g-ease);
}

/* ── Pipeline Node Chain (Sleek Step Cards) ── */
.g-chain {
  display: flex;
  align-items: stretch;
  gap: 5px;
  overflow-x: auto;
  padding: 2px 0 4px;
}
.g-node {
  flex: 0 0 108px;
  border-radius: 11px;
  border: 1px solid var(--g-hairline);
  padding: 8px 9px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  background: var(--orca-background);
}
.g-node-0 { opacity: 0.56; }
.g-node-1 { border-color: color-mix(in srgb, var(--g-accent) 45%, transparent); background: var(--g-accent-bg); }
.g-node-2 { border-color: color-mix(in srgb, var(--g-ok) 36%, transparent); background: var(--g-ok-bg); }
.g-node-3 { border-color: color-mix(in srgb, var(--g-err) 42%, transparent); background: var(--g-err-bg); }
.g-node-4 { opacity: 0.7; }
.g-node-5 { opacity: 0.6; border-style: dashed; }
.g-node-6 { border-color: color-mix(in srgb, var(--g-warn) 45%, transparent); background: var(--g-warn-bg); }
.g-node-tag { font-weight: 700; font-size: 11.5px; letter-spacing: 0.02em; }
.g-node-meta {
  font-size: 11px;
  color: var(--orca-muted-foreground);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}
.g-chain-arrow {
  display: flex;
  align-items: center;
  color: var(--orca-muted-foreground);
  opacity: 0.55;
  flex: none;
}

/* ── List Rows & Filter Chips ── */
.g-list-row {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--g-hairline);
  background: var(--orca-card);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 5px;
  transition: background .14s ease, border-color .14s ease, transform .1s var(--g-ease);
}
.g-list-row:hover {
  background: color-mix(in srgb, var(--orca-accent) 72%, var(--orca-card));
  border-color: color-mix(in srgb, var(--orca-border) 100%, transparent);
}
.g-list-row:active {
  transform: scale(0.992);
}

.g-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}
.g-chip {
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--g-hairline);
  background: transparent;
  color: var(--orca-muted-foreground);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: background .14s ease, color .14s ease, border-color .14s ease;
}
.g-chip:hover {
  color: var(--orca-foreground);
  background: var(--g-inset-bg);
}
.g-chip.active {
  border-color: transparent;
  background: var(--g-accent-bg);
  color: var(--g-accent);
  font-weight: 600;
}

/* ── HarmonyOS / Apple Settings Inset Key-Value Group ── */
.g-kv-group {
  border-radius: 11px;
  background: var(--g-inset-bg);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.g-kv-row {
  display: grid;
  grid-template-columns: 86px 1fr;
  gap: 8px;
  padding: 7px 11px;
  font-size: 12px;
  align-items: baseline;
}
.g-kv-row + .g-kv-row {
  border-top: 1px solid var(--g-hairline);
}
.g-kv {
  display: grid;
  grid-template-columns: 86px 1fr;
  gap: 5px 10px;
  font-size: 12px;
}
.g-kv-k { color: var(--orca-muted-foreground); }
.g-kv-v { word-break: break-word; font-variant-numeric: tabular-nums; }

.g-stat-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.g-stat {
  padding: 9px 10px;
  border-radius: 11px;
  background: var(--orca-background);
  border: 1px solid var(--g-hairline);
  display: flex;
  flex-direction: column;
  gap: 2px;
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
  padding-left: 12px;
  border-left: 1.5px solid var(--g-hairline);
  margin-left: 5px;
  gap: 10px;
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
  left: -16px;
  top: 5px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--orca-muted-foreground);
  border: 1.5px solid var(--orca-card);
}

/* ── Chat Experience ── */
.g-chat-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-height: 160px;
  overflow-y: auto;
  padding-right: 2px;
}
.g-chat-item {
  padding: 7px 10px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: transparent;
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
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--orca-muted-foreground);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: background .14s ease, color .14s ease, transform .1s ease;
}
.g-icon-btn:hover:not(:disabled) {
  background: var(--orca-accent);
  color: var(--orca-foreground);
}
.g-icon-btn:active:not(:disabled) {
  transform: scale(0.93);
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
  border-radius: 11px;
  border: 1px solid var(--g-hairline);
  background: var(--orca-background);
  color: var(--orca-foreground);
  font-size: 12px;
  cursor: pointer;
  transition: background .14s ease, border-color .14s ease, transform .1s var(--g-ease);
}
.g-prompt-chip:hover {
  background: var(--g-accent-bg);
  border-color: var(--g-accent-border);
}
.g-prompt-chip:active {
  transform: scale(0.99);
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

/* ── Modals (Apple Sheet / HarmonyOS Dialog) ── */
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
  border-radius: 16px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.22);
  animation: g-modal-in 0.2s var(--g-ease);
}

@media (prefers-reduced-motion: reduce) {
  .g-modal, .g-toast { animation: none; }
  .g-btn, .g-seg-btn, .g-list-row, .g-prompt-chip, .g-icon-btn, .g-send-btn { transition: none; }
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
