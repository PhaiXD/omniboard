type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
}

const FUNCTIONS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
}

function tokenize(raw: string, extraParams?: Set<string>): Token[] {
  const s = raw
    .replace(/^y\s*=\s*/i, '')
    .replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, '')
    .replace(/π/g, 'pi')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/·|×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')

  const tokens: Token[] = []
  let i = 0

  while (i < s.length) {
    const ch = s[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = ''
      while (i < s.length && /[0-9.]/.test(s[i])) {
        numStr += s[i++]
      }
      const value = Number(numStr)
      if (!Number.isFinite(value)) throw new Error('Invalid number')
      tokens.push({ type: 'num', value })
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      let ident = ''
      while (i < s.length && /[A-Za-z0-9_]/.test(s[i])) {
        ident += s[i++]
      }
      const lower = ident.toLowerCase()
      if (
        lower.length > 1 &&
        !(lower in FUNCTIONS) &&
        !(lower in CONSTANTS) &&
        !extraParams?.has(lower) &&
        [...lower].every((c) => c === 'x' || Boolean(extraParams?.has(c)))
      ) {
        for (const c of lower) {
          tokens.push({ type: 'ident', value: c })
        }
      } else {
        tokens.push({ type: 'ident', value: lower })
      }
      continue
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch })
      i++
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' })
      i++
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' })
      i++
      continue
    }
    throw new Error(`Unexpected character: ${ch}`)
  }

  // Insert implicit multiplication (e.g. 2x, 3sin(x), (x-1)(x+2), x(x+1))
  const withImplicit: Token[] = []
  for (let idx = 0; idx < tokens.length; idx++) {
    const prev = withImplicit[withImplicit.length - 1]
    const curr = tokens[idx]
    if (prev) {
      const prevCanMul =
        prev.type === 'num' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && !(prev.value in FUNCTIONS))
      const currStartsTerm =
        curr.type === 'ident' || curr.type === 'lparen' || curr.type === 'num'
      if (prevCanMul && currStartsTerm) {
        withImplicit.push({ type: 'op', value: '*' })
      }
    }
    withImplicit.push(curr)
  }

  return withImplicit
}

type ExprNode = (vars: Record<string, number>) => number

function buildAst(tokens: Token[], extraParams?: Set<string>): ExprNode {
  let pos = 0

  const peek = () => tokens[pos]
  const consume = () => tokens[pos++]

  function parseAddSub(): ExprNode {
    let left = parseMulDiv()
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { value: string }).value
      const right = parseMulDiv()
      const prev = left
      left = op === '+' ? (v) => prev(v) + right(v) : (v) => prev(v) - right(v)
    }
    return left
  }

  function parseMulDiv(): ExprNode {
    let left = parseUnary()
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[*/]$/)) {
      const op = (consume() as { value: string }).value
      const right = parseUnary()
      const prev = left
      left = op === '*' ? (v) => prev(v) * right(v) : (v) => prev(v) / right(v)
    }
    return left
  }

  function parseUnary(): ExprNode {
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
      consume()
      const inner = parseUnary()
      return (v) => -inner(v)
    }
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '+') {
      consume()
      return parseUnary()
    }
    return parsePower()
  }

  function parsePower(): ExprNode {
    const base = parsePrimary()
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      consume()
      const exp = parseUnary() // right-associative
      return (v) => Math.pow(base(v), exp(v))
    }
    return base
  }

  function parsePrimary(): ExprNode {
    const tok = peek()
    if (!tok) throw new Error('Unexpected end of expression')

    if (tok.type === 'num') {
      consume()
      const val = tok.value
      return () => val
    }

    if (tok.type === 'lparen') {
      consume()
      const inner = parseAddSub()
      if (peek()?.type !== 'rparen') {
        throw new Error('Missing closing parenthesis')
      }
      consume()
      return inner
    }

    if (tok.type === 'ident') {
      consume()
      if (tok.value === 'x' || extraParams?.has(tok.value)) {
        const key = tok.value
        return (v) => v[key] ?? 0
      }
      if (tok.value in CONSTANTS) {
        const val = CONSTANTS[tok.value]
        return () => val
      }
      if (tok.value in FUNCTIONS) {
        const fn = FUNCTIONS[tok.value]
        if (peek()?.type === 'lparen') {
          consume()
          const arg = parseAddSub()
          if (peek()?.type !== 'rparen') {
            throw new Error('Missing closing parenthesis')
          }
          consume()
          return (v) => fn(arg(v))
        }
        const arg = parsePrimary()
        return (v) => fn(arg(v))
      }
      throw new Error(`Unknown identifier: ${tok.value}`)
    }

    throw new Error('Invalid syntax')
  }

  const root = parseAddSub()
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens')
  }
  return root
}

export function compileMathExpr(expr: string): ((x: number) => number) | null {
  if (!expr || !expr.trim()) return null
  try {
    const tokens = tokenize(expr)
    if (tokens.length === 0) return null
    const ast = buildAst(tokens)
    return (x: number) => ast({ x })
  } catch {
    return null
  }
}

export function compileParametricExpr(
  expr: string,
  paramNames: string[] = []
): ((vars: Record<string, number>) => number) | null {
  if (!expr || !expr.trim()) return null
  try {
    const paramSet = new Set(paramNames.map((p) => p.toLowerCase()))
    const tokens = tokenize(expr, paramSet)
    if (tokens.length === 0) return null
    const ast = buildAst(tokens, paramSet)
    return (vars: Record<string, number>) => {
      const normalized: Record<string, number> = {}
      for (const [k, v] of Object.entries(vars)) {
        normalized[k.toLowerCase()] = v
      }
      return ast(normalized)
    }
  } catch {
    return null
  }
}
