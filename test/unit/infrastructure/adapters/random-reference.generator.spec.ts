import { REFERENCE_PATTERN } from '@domain/models/transaction';
import {
  generateRandomReference,
  randomSuffix,
} from '@infrastructure/adapters/random-reference.generator';

describe('random reference generator', () => {
  it('generates a reference TX-YYYYMMDD-XXXXXXXX with the UTC date', () => {
    const reference = generateRandomReference(
      new Date('2026-12-16T15:00:00.000Z'),
    );

    expect(reference).toMatch(REFERENCE_PATTERN);
    expect(reference.startsWith('TX-20261216-')).toBe(true);
  });

  it('uses the current date by default', () => {
    expect(generateRandomReference()).toMatch(REFERENCE_PATTERN);
  });

  it('generates different suffixes', () => {
    const suffixes = new Set(Array.from({ length: 50 }, () => randomSuffix()));

    expect(suffixes.size).toBe(50);
  });

  it('discards biased bytes and keeps asking for bytes until it has 8 characters', () => {
    const bytes = jest
      .fn<Buffer, [number]>()
      .mockReturnValueOnce(Buffer.from([255, 254, 0, 1]))
      .mockReturnValueOnce(Buffer.from([2, 3, 4, 5, 35, 36, 252]));

    expect(randomSuffix(bytes)).toBe('ABCDEF9A');
    expect(bytes).toHaveBeenCalledTimes(2);
  });
});
