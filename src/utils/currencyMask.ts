function groupThousands(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatCurrencyMaskBRL(rawDigitsOrText: string): string {
  const rawDigits = rawDigitsOrText.replace(/\D/g, '') || '0';
  const normalizedDigits = rawDigits.replace(/^0+(?=\d)/, '').padStart(3, '0');
  const integerPart = normalizedDigits.slice(0, -2);
  const cents = normalizedDigits.slice(-2);

  return `R$ ${groupThousands(integerPart)},${cents}`;
}

export function numberToCurrencyMaskBRL(value: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError('O valor monetário precisa ser um número finito.');
  }

  const cents = Math.round(Math.abs(value) * 100);
  const sign = value < 0 ? '-' : '';
  return `${sign}${formatCurrencyMaskBRL(String(cents))}`;
}

export function parseCurrencyMaskBRL(maskedText: string): number {
  const rawDigits = maskedText.replace(/\D/g, '');
  if (!rawDigits) return 0;

  return Number(rawDigits) / 100;
}
