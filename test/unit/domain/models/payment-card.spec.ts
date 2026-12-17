import {
  detectCardBrand,
  isExpired,
  isValidLuhn,
  lastFour,
} from '@domain/models/payment-card';

describe('isValidLuhn', () => {
  it.each(['4242424242424242', '5555555555554444', '2223003122003222'])(
    'accepts the test card %s',
    (number) => {
      expect(isValidLuhn(number)).toBe(true);
    },
  );

  it('accepts a valid AMEX number (Luhn only)', () => {
    expect(isValidLuhn('378282246310005')).toBe(true);
  });

  it.each(['4242424242424241', '1234567812345678', '42424242a2424242', ''])(
    'rejects %p',
    (number) => {
      expect(isValidLuhn(number)).toBe(false);
    },
  );
});

describe('detectCardBrand', () => {
  it.each([
    ['4242424242424242', 'VISA'],
    ['5555555555554444', 'MASTERCARD'],
    ['5105105105105100', 'MASTERCARD'],
    ['2223003122003222', 'MASTERCARD'],
    ['2221000000000009', 'MASTERCARD'],
    ['2720990000000000', 'MASTERCARD'],
    ['378282246310005', null],
    ['6011111111111117', null],
    ['2220990000000000', null],
    ['2721000000000000', null],
    ['5600000000000000', null],
    ['abcd', null],
  ])('detects %s as %p', (number, brand) => {
    expect(detectCardBrand(number)).toBe(brand);
  });
});

describe('isExpired', () => {
  const now = new Date('2026-12-16T15:00:00.000Z');

  it('is not expired during the expiry month', () => {
    expect(isExpired('12', '26', now)).toBe(false);
  });

  it('is expired after the expiry month', () => {
    expect(isExpired('11', '26', now)).toBe(true);
  });

  it('is expired in a previous year', () => {
    expect(isExpired('12', '25', now)).toBe(true);
  });

  it('is not expired in a future year', () => {
    expect(isExpired('01', '28', now)).toBe(false);
  });
});

describe('lastFour', () => {
  it('returns the last four digits', () => {
    expect(lastFour('4242424242424242')).toBe('4242');
  });
});
