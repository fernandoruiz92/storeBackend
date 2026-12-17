import type { CardBrand } from './transaction';

export type PaymentCard = {
  /** Digits only, 16. */
  number: string;
  /** 3 digits. */
  cvc: string;
  /** '01'..'12' */
  expMonth: string;
  /** 2 digits, 'YY'. */
  expYear: string;
  cardHolder: string;
  /** 1..36 */
  installments: number;
};

export const MIN_INSTALLMENTS = 1;
export const MAX_INSTALLMENTS = 36;

export const isValidLuhn = (number: string): boolean => {
  if (!/^\d+$/.test(number)) return false;
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    let digit = Number(number[i]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
};

/** VISA starts with 4. MASTERCARD: 51–55 or 2221–2720. */
export const detectCardBrand = (number: string): CardBrand | null => {
  if (!/^\d+$/.test(number)) return null;
  if (number.startsWith('4')) return 'VISA';
  const two = Number(number.slice(0, 2));
  if (two >= 51 && two <= 55) return 'MASTERCARD';
  const four = Number(number.slice(0, 4));
  if (four >= 2221 && four <= 2720) return 'MASTERCARD';
  return null;
};

/** A card is valid until the end of its expiry month (UTC). */
export const isExpired = (
  expMonth: string,
  expYear: string,
  now: Date,
): boolean => {
  const month = Number(expMonth);
  const year = 2000 + Number(expYear);
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  return year < currentYear || (year === currentYear && month < currentMonth);
};

export const lastFour = (number: string): string => number.slice(-4);
