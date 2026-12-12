export const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  a: 'ᵃ',
  b: 'ᵇ',
  c: 'ᶜ',
  d: 'ᵈ',
  e: 'ᵉ',
  f: 'ᶠ',
  g: 'ᵍ',
  h: 'ʰ',
  i: 'ⁱ',
  j: 'ʲ',
  k: 'ᵏ',
  l: 'ˡ',
  m: 'ᵐ',
  n: 'ⁿ',
  o: 'ᵒ',
  p: 'ᵖ',
  r: 'ʳ',
  s: 'ˢ',
  t: 'ᵗ',
  u: 'ᵘ',
  v: 'ᵛ',
  w: 'ʷ',
  x: 'ˣ',
  y: 'ʸ',
  z: 'ᶻ',
  A: 'ᴬ',
  B: 'ᴮ',
  D: 'ᴰ',
  E: 'ᴱ',
  G: 'ᴳ',
  H: 'ᴴ',
  I: 'ᴵ',
  J: 'ᴶ',
  K: 'ᴷ',
  L: 'ᴸ',
  M: 'ᴹ',
  N: 'ᴺ',
  O: 'ᴼ',
  P: 'ᴾ',
  R: 'ᴿ',
  T: 'ᵀ',
  U: 'ᵁ',
  V: 'ⱽ',
  W: 'ᵂ',
}

export const SUBSCRIPTS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  h: 'ₕ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
}

function mapScriptChars(
  text: string,
  table: Record<string, string>
): string | null {
  const mapped: string[] = []
  for (const ch of text) {
    if (ch === ' ') continue
    const sub = table[ch]
    if (!sub) return null
    mapped.push(sub)
  }
  return mapped.length > 0 ? mapped.join('') : null
}

function isAtomicRadicalArg(s: string): boolean {
  const trimmed = s.trim()
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return true
  if (/^[A-Za-z\u0370-\u03FF][\u2070-\u209F²³¹⁰]*$/.test(trimmed)) return true
  return false
}

function splitTopLevelComma(inner: string): [string, string] | null {
  let depth = 0
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch === '(') depth++
    else if (ch === ')' && depth > 0) depth--
    else if (ch === ',' && depth === 0) {
      return [inner.slice(0, i).trim(), inner.slice(i + 1).trim()]
    }
  }
  return null
}

function replaceBalancedCall(
  text: string,
  fnNamePattern: RegExp,
  formatArg: (inner: string, fnName: string) => string
): string {
  let result = text
  // Loop handles sequential/nested matches cleanly
  for (let pass = 0; pass < 8; pass++) {
    const regex = new RegExp(`\\b(${fnNamePattern.source})\\s*\\(`, 'g')
    const match = regex.exec(result)
    if (!match) break

    const fnName = match[1]
    const openParenIdx = match.index + match[0].length - 1
    let depth = 1
    let i = openParenIdx + 1
    while (i < result.length && depth > 0) {
      if (result[i] === '(') depth++
      else if (result[i] === ')') depth--
      i++
    }
    if (depth !== 0) break

    const rawInner = result.slice(openParenIdx + 1, i - 1)
    const formattedInner = replaceBalancedCall(
      rawInner,
      fnNamePattern,
      formatArg
    )
    const replacement = formatArg(formattedInner.trim(), fnName)
    result = result.slice(0, match.index) + replacement + result.slice(i)
  }
  return result
}

function formatRadicalCalls(text: string): string {
  return replaceBalancedCall(
    text,
    /nthroot|root|cbrt|sqrt|abs/,
    (inner, fnName) => {
      if (fnName === 'abs') {
        return `|${inner}|`
      }
      if (fnName === 'nthroot' || fnName === 'root') {
        const parts = splitTopLevelComma(inner)
        if (parts) {
          const [degRaw, radicandRaw] = parts
          const deg = degRaw.trim()
          const radicand = radicandRaw.trim()
          const body = isAtomicRadicalArg(radicand)
            ? radicand
            : `(${radicand})`
          if (deg === '2') return `√${body}`
          if (deg === '3') return `∛${body}`
          if (deg === '4') return `∜${body}`
          const supDeg = mapScriptChars(deg, SUPERSCRIPTS)
          return supDeg ? `${supDeg}√${body}` : `${deg}√${body}`
        }
        const body = isAtomicRadicalArg(inner) ? inner : `(${inner})`
        return `√${body}`
      }
      const radical = fnName === 'cbrt' ? '∛' : '√'
      return isAtomicRadicalArg(inner) ? `${radical}${inner}` : `${radical}(${inner})`
    }
  )
}

function applySuperscriptsAndSubscripts(
  text: string,
  options?: { singleLetterSubscripts?: boolean }
): string {
  let s = text

  // Python exponentiation syntax -> ^
  s = s.replace(/\*\*/g, '^')

  // Convert braced, parenthesized, signed/multi-digit (including ion charges like Ca^2+), and single-char superscripts
  s = s.replace(/\^\{([^{}]+)\}/g, (_m, inner: string) => {
    const trimmed = inner.trim()
    const mapped = mapScriptChars(trimmed, SUPERSCRIPTS)
    return mapped ?? `^(${trimmed})`
  })
  s = s.replace(/\^\(([^()]+)\)/g, (full, inner: string) => {
    const trimmed = inner.trim()
    const mapped = mapScriptChars(trimmed, SUPERSCRIPTS)
    return mapped ?? full
  })
  s = s.replace(
    /\^([+-]?\d+(?:[+-](?![A-Za-z0-9(\u0370-\u03FF]))?)/g,
    (full, digits: string) => {
      const mapped = mapScriptChars(digits, SUPERSCRIPTS)
      return mapped ?? full
    }
  )
  s = s.replace(/\^([+-])(?![A-Za-z0-9(\u0370-\u03FF])/g, (_m, sign: string) => {
    return SUPERSCRIPTS[sign] ?? `^${sign}`
  })
  s = s.replace(/\^([+-]?[A-Za-z])(?![A-Za-z0-9_])/g, (full, ch: string) => {
    const mapped = mapScriptChars(ch, SUPERSCRIPTS)
    return mapped ?? full
  })

  // Convert braced & numeric subscripts (e.g. v_0, x_12, C_6H_12O_6)
  s = s.replace(/_\{([^{}]+)\}/g, (_m, inner: string) => {
    const trimmed = inner.trim()
    const mapped = mapScriptChars(trimmed, SUBSCRIPTS)
    return mapped ?? `_${trimmed}`
  })
  s = s.replace(
    /([A-Za-z0-9)\u0370-\u03FF])_(\d+)/g,
    (_m, pre: string, digits: string) => {
      const mapped = mapScriptChars(digits, SUBSCRIPTS)
      return mapped ? `${pre}${mapped}` : `${pre}_${digits}`
    }
  )

  if (options?.singleLetterSubscripts !== false) {
    s = s.replace(
      /(?<![A-Za-z_])(KE|PE|TE|EMF|log|ln|[A-Za-z0-9)\u0370-\u03FF])_([aehijklmnoprstuvx0-9]{1,6})(?![A-Za-z0-9_])/g,
      (full, pre: string, sub: string) => {
        const mapped = mapScriptChars(sub, SUBSCRIPTS)
        return mapped ? `${pre}${mapped}` : full
      }
    )
  }

  return s
}

function applyAsciiOperatorsAndArrows(text: string): string {
  return text
    .replace(/<==>/g, '⇔')
    .replace(/<=>/g, '⇔')
    .replace(/<->/g, '↔')
    .replace(/==>/g, '⇒')
    .replace(/=>/g, '⇒')
    .replace(/<==/g, '⇐')
    .replace(/->/g, '→')
    .replace(/<-/g, '←')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!==/g, '≠')
    .replace(/!=/g, '≠')
    .replace(/~=/g, '≈')
    .replace(/~~/g, '≈')
    .replace(/\+\/-/g, '±')
    .replace(/-\/\+/g, '∓')
}

const MATH_GREEK_NAMES: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  lambda: 'λ',
  mu: 'μ',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  psi: 'ψ',
  omega: 'ω',
  Sigma: 'Σ',
  Omega: 'Ω',
}

const LATEX_COMMAND_REPLACEMENTS: Array<[RegExp, string]> = [
  // Standard math & trig function names
  [
    /\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|csc|sec|cot|log|ln|lg|exp|limsup|liminf|lim|max|min|sup|inf|arg|det|dim|gcd|lcm|ker|deg|Pr)\b/g,
    '$1',
  ],
  [/\\(?:bmod|pmod|mod)\b/g, 'mod'],

  // Lowercase Greek (including variant forms)
  [/\\varepsilon\b/g, 'ε'],
  [/\\vartheta\b/g, 'θ'],
  [/\\varphi\b/g, 'φ'],
  [/\\varrho\b/g, 'ρ'],
  [/\\varsigma\b/g, 'ς'],
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\delta\b/g, 'δ'],
  [/\\epsilon\b/g, 'ε'],
  [/\\zeta\b/g, 'ζ'],
  [/\\eta\b/g, 'η'],
  [/\\theta\b/g, 'θ'],
  [/\\iota\b/g, 'ι'],
  [/\\kappa\b/g, 'κ'],
  [/\\lambda\b/g, 'λ'],
  [/\\mu\b/g, 'μ'],
  [/\\nu\b/g, 'ν'],
  [/\\xi\b/g, 'ξ'],
  [/\\pi\b/g, 'π'],
  [/\\rho\b/g, 'ρ'],
  [/\\sigma\b/g, 'σ'],
  [/\\tau\b/g, 'τ'],
  [/\\upsilon\b/g, 'υ'],
  [/\\phi\b/g, 'φ'],
  [/\\chi\b/g, 'χ'],
  [/\\psi\b/g, 'ψ'],
  [/\\omega\b/g, 'ω'],

  // Uppercase Greek
  [/\\Gamma\b/g, 'Γ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\Theta\b/g, 'Θ'],
  [/\\Lambda\b/g, 'Λ'],
  [/\\Xi\b/g, 'Ξ'],
  [/\\Pi\b/g, 'Π'],
  [/\\Sigma\b/g, 'Σ'],
  [/\\Upsilon\b/g, 'Υ'],
  [/\\Phi\b/g, 'Φ'],
  [/\\Psi\b/g, 'Ψ'],
  [/\\Omega\b/g, 'Ω'],

  // Calculus & special constants
  [/\\sum\b/g, '∑'],
  [/\\prod\b/g, '∏'],
  [/\\coprod\b/g, '∐'],
  [/\\iiint\b/g, '∭'],
  [/\\iint\b/g, '∬'],
  [/\\oint\b/g, '∮'],
  [/\\int\b/g, '∫'],
  [/\\partial\b/g, '∂'],
  [/\\nabla\b/g, '∇'],
  [/\\infty\b/g, '∞'],
  [/\\dprime\b/g, '″'],
  [/\\prime\b/g, '′'],
  [/\\hbar\b/g, 'ℏ'],
  [/\\ell\b/g, 'ℓ'],
  [/\\Re\b/g, 'ℜ'],
  [/\\Im\b/g, 'ℑ'],
  [/\\aleph\b/g, 'ℵ'],

  // Relations
  [/\\neq\b|\\ne\b/g, '≠'],
  [/\\leqslant\b|\\leq\b|\\le\b/g, '≤'],
  [/\\geqslant\b|\\geq\b|\\ge\b/g, '≥'],
  [/\\approx\b/g, '≈'],
  [/\\equiv\b/g, '≡'],
  [/\\simeq\b/g, '≃'],
  [/\\cong\b/g, '≅'],
  [/\\sim\b/g, '∼'],
  [/\\propto\b/g, '∝'],
  [/\\ll\b/g, '≪'],
  [/\\gg\b/g, '≫'],
  [/\\prec\b/g, '≺'],
  [/\\succ\b/g, '≻'],

  // Binary & arithmetic operators
  [/\\times\b/g, '×'],
  [/\\cdot\b/g, '·'],
  [/\\div\b/g, '÷'],
  [/\\pm\b/g, '±'],
  [/\\mp\b/g, '∓'],
  [/\\ast\b/g, '∗'],
  [/\\star\b/g, '⋆'],
  [/\\bullet\b/g, '•'],
  [/\\oplus\b/g, '⊕'],
  [/\\ominus\b/g, '⊖'],
  [/\\otimes\b/g, '⊗'],
  [/\\odot\b/g, '⊙'],

  // Arrows & equilibrium
  [/\\(?:implies|Longrightarrow|Rightarrow)\b/g, '⇒'],
  [/\\(?:impliedby|Longleftarrow|Leftarrow)\b/g, '⇐'],
  [/\\(?:iff|Longleftrightarrow|Leftrightarrow)\b/g, '⇔'],
  [/\\(?:longmapsto|mapsto)\b/g, '↦'],
  [/\\(?:longrightarrow|rightarrow|to)\b/g, '→'],
  [/\\(?:longleftarrow|leftarrow|gets)\b/g, '←'],
  [/\\(?:longleftrightarrow|leftrightarrow)\b/g, '↔'],
  [/\\rightleftharpoons\b/g, '⇌'],
  [/\\updownarrow\b/g, '↕'],
  [/\\uparrow\b/g, '↑'],
  [/\\downarrow\b/g, '↓'],

  // Sets & Logic
  [/\\notin\b/g, '∉'],
  [/\\in\b/g, '∈'],
  [/\\ni\b/g, '∋'],
  [/\\nsubseteq\b/g, '⊈'],
  [/\\subseteq\b/g, '⊆'],
  [/\\supseteq\b/g, '⊇'],
  [/\\subset\b/g, '⊂'],
  [/\\supset\b/g, '⊃'],
  [/\\bigcup\b/g, '⋃'],
  [/\\bigcap\b/g, '⋂'],
  [/\\cup\b/g, '∪'],
  [/\\cap\b/g, '∩'],
  [/\\setminus\b/g, '∖'],
  [/\\(?:emptyset|varnothing)\b/g, '∅'],
  [/\\nexists\b/g, '∄'],
  [/\\exists\b/g, '∃'],
  [/\\forall\b/g, '∀'],
  [/\\(?:land|wedge)\b/g, '∧'],
  [/\\(?:lor|vee)\b/g, '∨'],
  [/\\(?:lnot|neg)\b/g, '¬'],
  [/\\therefore\b/g, '∴'],
  [/\\because\b/g, '∵'],
  [/\\top\b/g, '⊤'],
  [/\\bot\b/g, '⊥'],

  // Geometry, delimiters, dots & spacing
  [/\\perp\b/g, '⊥'],
  [/\\parallel\b/g, '∥'],
  [/\\measuredangle\b/g, '∡'],
  [/\\angle\b/g, '∠'],
  [/\\triangle\b/g, '△'],
  [/\\square\b/g, '□'],
  [/\^\\circ\b|\\degree\b/g, '°'],
  [/(\d)\s*\\circ\b/g, '$1°'],
  [/\\circ\b/g, '∘'],
  [/\\lfloor\b/g, '⌊'],
  [/\\rfloor\b/g, '⌋'],
  [/\\lceil\b/g, '⌈'],
  [/\\rceil\b/g, '⌉'],
  [/\\langle\b/g, '⟨'],
  [/\\rangle\b/g, '⟩'],
  [/\\Vert\b|\\\|/g, '‖'],
  [/\\(?:mid|vert)\b/g, '|'],
  [/\\(?:cdots|ldots|dots)\b/g, '…'],
  [/\\vdots\b/g, '⋮'],
  [/\\ddots\b/g, '⋱'],
  [/\\(?:left|right|bigg|Bigg|big|Big)\s*/g, ''],
  [/\\(?:qquad|quad)\b/g, ' '],
  [/\\[,;:!]/g, ' '],
]

function convertLatexCommandsToUnicode(input: string): string {
  let s = input

  // Blackboard bold sets (\mathbb{R} -> ℝ, etc.)
  const blackboard: Record<string, string> = {
    R: 'ℝ',
    N: 'ℕ',
    Z: 'ℤ',
    Q: 'ℚ',
    C: 'ℂ',
    H: 'ℍ',
    P: 'ℙ',
    E: '𝔼',
  }
  s = s.replace(/\\mathbb\{([RNZQCHPE])\}/g, (_m, ch: string) => blackboard[ch] || ch)

  // Combining accents on single letters (\vec{v}, \hat{i}, \bar{x}, \dot{x})
  s = s
    .replace(/\\vec\{([A-Za-z])\}/g, '$1\u20D7')
    .replace(/\\(?:hat|widehat)\{([A-Za-z])\}/g, '$1\u0302')
    .replace(/\\(?:bar|overline)\{([A-Za-z0-9])\}/g, '$1\u0304')
    .replace(/\\(?:tilde|widetilde)\{([A-Za-z])\}/g, '$1\u0303')
    .replace(/\\dot\{([A-Za-z])\}/g, '$1\u0307')
    .replace(/\\ddot\{([A-Za-z])\}/g, '$1\u0308')

  // Unwrap style/formatting commands
  for (let i = 0; i < 4; i++) {
    s = s.replace(
      /\\(?:text|textrm|mathrm|mathbf|textbf|mathit|textit|mathsf|mathtt|mathcal|mathfrak|operatorname|boxed|underline|overline|bar|vec|hat|widehat|tilde|widetilde|cancel)\{([^{}]*)\}/g,
      '$1'
    )
  }

  // Binomial coefficients (\binom{n}{k} -> C(n, k))
  for (let i = 0; i < 3; i++) {
    const next = s.replace(
      /\\(?:[dt]?binom)\{([^{}]+)\}\{([^{}]+)\}/g,
      (_m, n: string, k: string) => `C(${n.trim()}, ${k.trim()})`
    )
    if (next === s) break
    s = next
  }

  // Fractions (\frac, \dfrac, \tfrac, \cfrac) — up to 6 passes for nested fractions
  for (let i = 0; i < 6; i++) {
    const next = s.replace(
      /\\(?:[dtc]?frac)\{([^{}]+)\}\{([^{}]+)\}/g,
      (_m, num: string, den: string) => {
        const cleanNum = num.trim()
        const cleanDen = den.trim()
        const wrapNum = /[+-]\s|\s[+-]/.test(cleanNum)
          ? `(${cleanNum})`
          : cleanNum
        const wrapDen = /[+-]\s|\s[+-]/.test(cleanDen)
          ? `(${cleanDen})`
          : cleanDen
        return `${wrapNum} / ${wrapDen}`
      }
    )
    if (next === s) break
    s = next
  }

  // Normalize LaTeX radicals into function form so nested expressions share one formatter
  for (let i = 0; i < 5; i++) {
    const next = s
      .replace(/\\sqrt\[3\]\{([^{}]+)\}/g, (_m, inner: string) => `cbrt(${inner})`)
      .replace(
        /\\sqrt\[([^\]]+)\]\{([^{}]+)\}/g,
        (_m, deg: string, inner: string) => `nthroot(${deg}, ${inner})`
      )
      .replace(/\\sqrt\{([^{}]+)\}/g, (_m, inner: string) => `sqrt(${inner})`)
    if (next === s) break
    s = next
  }
  s = s.replace(/\\sqrt\s+([A-Za-z0-9])/g, 'sqrt($1)')

  for (const [pattern, rep] of LATEX_COMMAND_REPLACEMENTS) {
    s = s.replace(pattern, rep)
  }

  return s
}

function applyMathWordSymbols(input: string): string {
  let s = input
    .replace(/\btheta\b/gi, 'θ')
    .replace(/\binfty\b/g, '∞')
    .replace(/\bpi\b/g, 'π')
    .replace(/(\d+(?:\.\d+)?)\s*deg\b/gi, '$1°')
    .replace(/\bDelta\s*([A-Za-z])\b/g, 'Δ$1')
    .replace(/\bSigma\s+([A-Za-z])\b/g, 'Σ$1')

  // Math-context Greek words (e.g. sin(alpha), alpha + beta, F_s = mu * N, alpha = 30)
  const greekPattern = Object.keys(MATH_GREEK_NAMES).join('|')
  s = s.replace(
    new RegExp(
      `(?<=(?:sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|∠)\\s*\\(\\s*)\\b(${greekPattern})\\b`,
      'g'
    ),
    (_m, name: string) => MATH_GREEK_NAMES[name] || name
  )
  s = s.replace(
    new RegExp(
      `\\b(${greekPattern})\\b(?=\\s*(?:[=<>+\\-*/^_·×÷≈≠≤≥]|\\)|,))|(?<=[=<>+\\-*/·×÷≈≠≤≥(,]\\s*)\\b(${greekPattern})\\b`,
      'g'
    ),
    (_m, g1?: string, g2?: string) => {
      const name = g1 || g2 || ''
      return MATH_GREEK_NAMES[name] || name
    }
  )

  // Math-context "infinity" (e.g. x -> infinity, (-infinity, infinity))
  s = s.replace(
    /(?<=[=±(\[,]|->|→|−|-)\s*\binfinity\b|\binfinity\b(?=\s*[),\]]|\s*(?:->|→))/gi,
    '∞'
  )

  return s
}

export function cleanCanvasMath(input: string): string {
  if (!input) return ''

  let s = input
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/\\\[|\\\]|\\\(|\\\)/g, '')
    .replace(/\\([%&_$#])/g, '$1')

  s = convertLatexCommandsToUnicode(s)
  s = applyMathWordSymbols(s)

  // Superscripts & subscripts before radical formatting so sqrt(x^2 + y_1) becomes √(x² + y₁)
  s = applySuperscriptsAndSubscripts(s, { singleLetterSubscripts: true })

  // Function-call radicals & absolute values: sqrt(...), cbrt(...), nthroot(n, x), abs(...)
  s = formatRadicalCalls(s)

  // ASCII arrows & comparison operators
  s = applyAsciiOperatorsAndArrows(s)

  // Multiplication '*' -> '×' between numbers, '·' around variables/Greek/radicals/scripts
  s = s.replace(/(\d)\s*\*\s*(?=\d)/g, '$1 × ')
  s = s.replace(
    /([A-Za-z0-9)\u2070-\u209F\u0370-\u03FF²³¹⁰√∛∜|])\s*\*\s*(?=[A-Za-z0-9(\u0370-\u03FF√∛∜|])/g,
    '$1 · '
  )

  // Strip leftover short brace wrappers & collapse excess horizontal spaces
  s = s.replace(/\{([^{}]{1,24})\}/g, '$1')

  return s
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim()
}

/**
 * Lightweight symbol formatter for non-LaTeX prose segments in chat/checkpoints.
 * Preserves URLs, Markdown emphasis (*, **, _), and ^/_ tokens for HTML sub/sup rendering.
 */
export function formatProseMathSymbols(input: string): string {
  if (!input) return ''
  const urlChunks = input.split(/(https?:\/\/\S+)/g)
  return urlChunks
    .map((chunk) => {
      if (!chunk || /^https?:\/\//i.test(chunk)) return chunk
      let s = chunk
      if (s.includes('\\')) {
        s = convertLatexCommandsToUnicode(s)
      }
      s = applyMathWordSymbols(s)
      s = s.replace(/\*\*/g, '^')
      s = formatRadicalCalls(s)
      s = applyAsciiOperatorsAndArrows(s)
      s = s.replace(/(\d)\s*\*\s*(?=\d)/g, '$1 × ')
      return s
    })
    .join('')
}

export type ProseMathSegment =
  | { type: 'text'; value: string }
  | { type: 'script'; base: string; sub?: string; sup?: string }

const SUP_PART_SRC =
  '(?:\\{([^{}]{1,20})\\}|\\(([^()]{1,20})\\)|([+-]?\\d+(?:[+-](?![A-Za-z0-9(\\u0370-\\u03FF]))?|[+-]?[A-Za-z](?![A-Za-z0-9_])|[+-](?![A-Za-z0-9(\\u0370-\\u03FF])))'

/**
 * Tokenizes plain-text prose into text runs and native sub/sup tokens (e.g., F_net, v_0^2, 10^-3).
 */
export function parseProseMathSegments(input: string): ProseMathSegment[] {
  const formatted = formatProseMathSymbols(input)
  if (!formatted) return []

  const tokenRegex = new RegExp(
    [
      '(https?:\\/\\/\\S+)',
      `([A-Za-z0-9)\\]\\u0370-\\u03FF])_\\{([^{}]{1,20})\\}(?:\\^${SUP_PART_SRC})?`,
      `([A-Za-z)\\]\\u0370-\\u03FF])_(\\d+)(?:\\^${SUP_PART_SRC})?`,
      `(?<![A-Za-z_])(KE|PE|TE|EMF|log|ln|[A-Za-z\\u0370-\\u03FF])_([A-Za-z0-9]{1,6})(?![A-Za-z0-9_])(?:\\^${SUP_PART_SRC})?`,
      `([A-Za-z0-9)\\]\\u0370-\\u03FF])\\^${SUP_PART_SRC}`,
    ].join('|'),
    'g'
  )

  const segments: ProseMathSegment[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRegex.exec(formatted)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: formatted.slice(lastIndex, match.index) })
    }

    if (match[1]) {
      // URL — preserve verbatim
      segments.push({ type: 'text', value: match[1] })
    } else if (match[2] && match[3]) {
      // Braced subscript + optional superscript
      const sup = match[4] || match[5] || match[6]
      segments.push({
        type: 'script',
        base: match[2],
        sub: match[3],
        ...(sup ? { sup } : {}),
      })
    } else if (match[7] && match[8]) {
      // Numeric subscript + optional superscript
      const sup = match[9] || match[10] || match[11]
      segments.push({
        type: 'script',
        base: match[7],
        sub: match[8],
        ...(sup ? { sup } : {}),
      })
    } else if (match[12] && match[13]) {
      // Identifier/symbol subscript + optional superscript
      const sup = match[14] || match[15] || match[16]
      segments.push({
        type: 'script',
        base: match[12],
        sub: match[13],
        ...(sup ? { sup } : {}),
      })
    } else if (match[17]) {
      // Standalone superscript
      const sup = match[18] || match[19] || match[20]
      segments.push({
        type: 'script',
        base: match[17],
        ...(sup ? { sup } : {}),
      })
    }

    lastIndex = tokenRegex.lastIndex
  }

  if (lastIndex < formatted.length) {
    segments.push({ type: 'text', value: formatted.slice(lastIndex) })
  }

  return segments
}
