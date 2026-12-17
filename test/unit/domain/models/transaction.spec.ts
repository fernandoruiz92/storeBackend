import {
  REFERENCE_PATTERN,
  buildReference,
  isAmountConsistent,
  isFinalStatus,
} from '@domain/models/transaction';

describe('transaction model', () => {
  it('builds the reference with the UTC date and an 8 character suffix', () => {
    const reference = buildReference(
      new Date('2026-01-05T23:30:00.000-05:00'),
      'AB12CD34XYZ',
    );

    expect(reference).toBe('TX-20260106-AB12CD34');
    expect(reference).toMatch(REFERENCE_PATTERN);
  });

  it('checks that totalAmount is the sum of the other amounts', () => {
    const amounts = {
      productAmount: 89900,
      baseFee: 3000,
      deliveryFee: 12000,
      totalAmount: 104900,
    };

    expect(isAmountConsistent(amounts)).toBe(true);
    expect(isAmountConsistent({ ...amounts, totalAmount: 100000 })).toBe(false);
  });

  it.each([
    ['PENDING', false],
    ['APPROVED', true],
    ['DECLINED', true],
    ['VOIDED', true],
    ['ERROR', true],
  ] as const)('isFinalStatus(%s) is %p', (status, expected) => {
    expect(isFinalStatus(status)).toBe(expected);
  });
});
