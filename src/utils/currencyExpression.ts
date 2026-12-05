export function evaluateAmountExpression(value: string): number | null {
  const withoutCurrency = value.replace(/R\$\s*/g, '').replace(/\s/g, '');
  const withoutThousands = withoutCurrency.replace(/(\d)\.(?=\d{3}(?:[.,]|$))/g, '$1');
  const normalized = withoutThousands.replace(/,/g, '.');
  if (!normalized || !/^[\d.+\-*/()]+$/.test(normalized)) return null;

  const matchedTokens = normalized.match(/\d+(?:\.\d+)?|[()+\-*/]/g);
  if (!matchedTokens || matchedTokens.join('') !== normalized) return null;
  const tokens: string[] = matchedTokens;

  let position = 0;

  function parsePrimary(): number | null {
    const token = tokens[position];
    if (token === '+' || token === '-') {
      position += 1;
      const value = parsePrimary();
      if (value === null) return null;
      return token === '-' ? -value : value;
    }
    if (token === '(') {
      position += 1;
      const value = parseExpression();
      if (value === null || tokens[position] !== ')') return null;
      position += 1;
      return value;
    }
    if (!token || !/^\d+(?:\.\d+)?$/.test(token)) return null;
    position += 1;
    return Number(token);
  }

  function parseTerm(): number | null {
    let value = parsePrimary();
    if (value === null) return null;
    while (tokens[position] === '*' || tokens[position] === '/') {
      const operator = tokens[position];
      position += 1;
      const right = parsePrimary();
      if (right === null || (operator === '/' && right === 0)) return null;
      value = operator === '*' ? value * right : value / right;
    }
    return value;
  }

  function parseExpression(): number | null {
    let value = parseTerm();
    if (value === null) return null;
    while (tokens[position] === '+' || tokens[position] === '-') {
      const operator = tokens[position];
      position += 1;
      const right = parseTerm();
      if (right === null) return null;
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  }

  const result = parseExpression();
  if (result === null || position !== tokens.length || !Number.isFinite(result)) return null;
  return Math.round(result * 100) / 100;
}
