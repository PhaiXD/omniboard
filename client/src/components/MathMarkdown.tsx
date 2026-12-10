import katex from 'katex'
import { Fragment } from 'react'
import { formatProseMathSymbols } from '../lib/mathSymbols'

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

function renderInlineSegments(text: string) {
  // Split on inline $...$ (non-greedy, single-line) and **bold** and `code`
  const tokenRegex = /(\$[^$\n]+?\$|\*\*[^*\n]+?\*\*|`[^`\n]+?`)/g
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
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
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
    return <Fragment key={idx}>{formatProseMathSymbols(part)}</Fragment>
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
              if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                return (
                  <div key={lIdx} className="flex gap-2 pl-1">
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
