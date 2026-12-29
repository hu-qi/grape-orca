export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeUrl(raw: string): string {
  const s = raw.trim()
  if (/^https?:\/\//i.test(s)) return s
  return ''
}

function renderInline(text: string): string {
  let out = ''
  let rest = text
  const tokenRe =
    /(\[chat_img:([^\]]+)\]|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*)/
  while (rest.length > 0) {
    const m = tokenRe.exec(rest)
    if (!m) {
      out += escapeHtml(rest)
      break
    }
    if (m.index > 0) out += escapeHtml(rest.slice(0, m.index))
    if (m[2]) {
      const url = safeUrl(m[2])
      out += url
        ? `<img src="${escapeHtml(url)}" alt="chat image" loading="lazy" />`
        : escapeHtml(m[1])
    } else if (m[3]) {
      out += `<code>${escapeHtml(m[3])}</code>`
    } else if (m[4] && m[5]) {
      const url = safeUrl(m[5])
      out += url
        ? `<a href="#" data-open-url="${escapeHtml(url)}">${escapeHtml(m[4])}</a>`
        : escapeHtml(m[1])
    } else if (m[6]) {
      out += `<strong>${escapeHtml(m[6])}</strong>`
    }
    rest = rest.slice(m.index + m[0].length)
  }
  return out
}

/** Minimal safe Markdown -> HTML renderer (escaped text, fenced code blocks, lists, inline images). */
export function renderMarkdownSafe(markdown: string): string {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n')
  const html: string[] = []
  let inCode = false
  let codeLines: string[] = []
  let inList = false

  const closeList = () => {
    if (inList) {
      html.push('</ul>')
      inList = false
    }
  }

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      closeList()
      if (inCode) {
        html.push(
          `<div class="g-code-wrap"><button class="g-code-copy" data-act="copy-code">复制</button><pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
        )
        codeLines = []
        inCode = false
      } else {
        inCode = true
      }
      continue
    }
    if (inCode) {
      codeLines.push(line)
      continue
    }
    const trimmed = line.trim()
    if (!trimmed) {
      closeList()
      continue
    }
    const ulMatch = /^[-*]\s+(.*)$/.exec(trimmed)
    if (ulMatch) {
      if (!inList) {
        html.push('<ul>')
        inList = true
      }
      html.push(`<li>${renderInline(ulMatch[1])}</li>`)
      continue
    }
    closeList()
    const hMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed)
    if (hMatch) {
      const lvl = Math.min(3, hMatch[1].length) + 2
      html.push(`<h${lvl} style="margin:6px 0 4px;font-size:13px">${renderInline(hMatch[2])}</h${lvl}>`)
      continue
    }
    html.push(`<p>${renderInline(trimmed)}</p>`)
  }
  if (inCode) {
    html.push(
      `<div class="g-code-wrap"><button class="g-code-copy" data-act="copy-code">复制</button><pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
    )
  }
  closeList()
  return `<div class="g-md">${html.join('')}</div>`
}
