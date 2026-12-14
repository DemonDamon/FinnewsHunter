// Discovered formulas use function notation; /evaluate runs tokens in stack order.
// Preserve the postfix input produced by clicking features and operators.
export function toEvaluationFormula(input: string): string | null {
  const tokens = input.match(/\w+|[^\s]/g) ?? []
  const output: string[] = []
  const calls: string[] = []
  let expectingArgument = false
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token === ')') {
      const name = calls.pop()
      if (!name || expectingArgument) return null
      output.push(name)
    } else if (token === ',') {
      if (expectingArgument || !calls.length) return null
      expectingArgument = true
    } else if (!/^\w+$/.test(token)) {
      return null
    } else if (tokens[i + 1] === '(') {
      calls.push(token)
      expectingArgument = true
      i++
    } else {
      output.push(token)
      expectingArgument = false
    }
  }
  return calls.length || !output.length ? null : output.join(' ')
}
