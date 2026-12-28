/** Adds the slashes while someone types a date as digits: 05111999 becomes 05/11/1999. */
export function maskDate(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

/** 05/11/1999 as 1999-11-05. The result still has to be checked: it may not be a real date. */
export function toIsoDate(text: string): string {
  const [day, month, year] = text.split('/');
  return `${year ?? ''}-${month ?? ''}-${day ?? ''}`;
}
