import katex from 'katex'
import { Fragment } from 'react'
import { parseProseMathSegments } from '../lib/mathSymbols'

function normalizeLatexDelimiters(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => `$$${inner}$$`)
    .replace(/\\\(([^\n]+?)\\\)/g, (_m, inner: string) => `$${inner}$`)
}

function renderLatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    })
  } catch {
    return tex
  }
}

function formatScriptText(text: string): string {
  return text.replace(/-/g, '−')
}

function renderFormattedProse(text: string, keyPrefix: string) {
  const segments = parseProseMathSegments(text)
  return segments.map((seg, i) => {
    if (seg.type === 'text') {
      return <Fragment key={`${keyPrefix}-${i}`}>{seg.value}</Fragment>
    }
    return (
      <Fragment key={`${keyPrefix}-${i}`}>
        {seg.base}
        {seg.sub && (
          <sub className="relative top-[0.22em] text-[0.72em] leading-none align-baseline">
            {formatScriptText(seg.sub)}
          </sub>
        )}
        {seg.sup && (
          <sup className="relative -top-[0.35em] text-[0.72em] leading-none align-baseline">
            {formatScriptText(seg.sup)}
          </sup>
        )}
      </Fragment>
    )
  })
}

function renderInlineSegments(text: string, depth = 0) {
  // Split on inline $...$, **bold**, `code`, and single-asterisk *italic* (without grabbing 2*x + 3*y)
  const tokenRegex =
    /(\$[^$\n]+?\$|\*\*[^*\n]+?\*\*|`[^`\n]+?`|(?<![A-Za-z0-9])\*[^\s*](?:[^*\n]*[^\s*])?\*(?![A-Za-z0-9]))/g
  const parts = text.split(tokenRegex)

  return parts.map((part, idx) => {
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      const html = renderLatex(part.slice(1, -1), false)
      return (
        <span
          key={idx}
          className="inline-block align-middle"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2)
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {depth < 2
            ? renderInlineSegments(inner, depth + 1)
            : renderFormattedProse(inner, `b${depth}-${idx}`)}
        </strong>
      )
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[0.85em] text-slate-800 dark:bg-slate-800 dark:text-slate-200"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    if (
      part.startsWith('*') &&
      part.endsWith('*') &&
      !part.startsWith('**') &&
      part.length > 2
    ) {
      const inner = part.slice(1, -1)
      return (
        <em key={idx} className="italic">
          {depth < 2
            ? renderInlineSegments(inner, depth + 1)
            : renderFormattedProse(inner, `i${depth}-${idx}`)}
        </em>
      )
    }
    return <Fragment key={idx}>{renderFormattedProse(part, `p${depth}-${idx}`)}</Fragment>
  })
}

export function InlineMathText({ content }: { content: string }) {
  return <>{renderInlineSegments(normalizeLatexDelimiters(content))}</>
}

export function MathMarkdown({ content }: { content: string }) {
  // Normalize \[...\] and \(...\) then split display math blocks $$...$$ first
  const blocks = normalizeLatexDelimiters(content).split(/(\$\$[\s\S]+?\$\$)/g)

  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {blocks.map((block, bIdx) => {
        if (block.startsWith('$$') && block.endsWith('$$') && block.length > 4) {
          const html = renderLatex(block.slice(2, -2), true)
          return (
            <div
              key={bIdx}
              className="my-1 overflow-x-auto rounded-lg bg-slate-100/80 px-3 py-1.5 dark:bg-slate-800/80"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )
        }

        const lines = block.split('\n')
        return (
          <Fragment key={bIdx}>
            {lines.map((line, lIdx) => {
              const trimmed = line.trim()
              if (!trimmed) return null

              const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/)
              if (headingMatch) {
                const level = headingMatch[1].length
                const headingText = headingMatch[2]
                if (level === 1) {
                  return (
                    <h1
                      key={lIdx}
                      className="pt-1 text-base font-bold text-slate-900 dark:text-white"
                    >
                      {renderInlineSegments(headingText)}
                    </h1>
                  )
                }
                if (level === 2) {
                  return (
                    <h2
                      key={lIdx}
                      className="pt-1 text-[15px] font-bold text-slate-900 dark:text-white"
                    >
                      {renderInlineSegments(headingText)}
                    </h2>
                  )
                }
                if (level === 3) {
                  return (
                    <h3
                      key={lIdx}
                      className="pt-1 text-sm font-semibold text-indigo-700 dark:text-indigo-300"
                    >
                      {renderInlineSegments(headingText)}
                    </h3>
                  )
                }
                return (
                  <h4
                    key={lIdx}
                    className="pt-0.5 text-[13px] font-semibold text-slate-800 dark:text-slate-100"
                  >
                    {renderInlineSegments(headingText)}
                  </h4>
                )
              }

              if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
                return (
                  <hr
                    key={lIdx}
                    className="my-2 border-slate-200 dark:border-slate-700"
                  />
                )
              }

              const quoteMatch = trimmed.match(/^>\s?(.*)$/)
              if (quoteMatch) {
                return (
                  <div
                    key={lIdx}
                    className="border-l-2 border-indigo-400/70 pl-2.5 text-slate-600 dark:text-slate-300"
                  >
                    {renderInlineSegments(quoteMatch[1])}
                  </div>
                )
              }

              const orderedMatch = trimmed.match(/^(\d+)\.\s+(.+)$/)
              if (orderedMatch) {
                const indent = line.search(/\S/) >= 2 ? 'pl-5' : 'pl-1'
                return (
                  <div key={lIdx} className={`flex gap-2 ${indent}`}>
                    <span className="shrink-0 font-semibold text-indigo-600 dark:text-indigo-400">
                      {orderedMatch[1]}.
                    </span>
                    <span>{renderInlineSegments(orderedMatch[2])}</span>
                  </div>
                )
              }

              if (
                trimmed.startsWith('- ') ||
                trimmed.startsWith('* ') ||
                trimmed.startsWith('• ')
              ) {
                const indent = line.search(/\S/) >= 2 ? 'pl-5' : 'pl-1'
                return (
                  <div key={lIdx} className={`flex gap-2 ${indent}`}>
                    <span className="text-indigo-500 dark:text-indigo-400">•</span>
                    <span>{renderInlineSegments(trimmed.slice(2))}</span>
                  </div>
                )
              }

              return <p key={lIdx}>{renderInlineSegments(line)}</p>
            })}
          </Fragment>
        )
      })}
    </div>
  )
}
