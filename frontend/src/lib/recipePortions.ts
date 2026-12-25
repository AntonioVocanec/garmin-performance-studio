export function massPortions(total: string, serving: string) {
  const units = (s: string) => {
    const value = s.trim().replace(',', '.');
    if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(value)) return null;
    const [whole, fraction=''] = value.split('.');
    return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0'));
  };
  const batch = units(total), single = units(serving);
  if (batch === null || single === null || single <= 0n || batch < single) return null;
  const thousandths = (batch * 2000n + single) / (single * 2n);
  if (thousandths >= 1000000000000n) return null;
  const count = Number(thousandths) / 1000;
  return {count: String(count), whole: Number(batch / single), remainder: Number(batch % single) / 1000, approximate: batch * 1000n % single !== 0n};
}
