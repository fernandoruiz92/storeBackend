import { randomBytes } from 'node:crypto';
import { buildReference } from '@domain/models/transaction';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SUFFIX_LENGTH = 8;

/** 8 random [A-Z0-9] characters (rejection sampling keeps them uniform). */
export const randomSuffix = (
  bytes: (size: number) => Buffer = randomBytes,
): string => {
  const limit = 256 - (256 % ALPHABET.length);
  let suffix = '';
  while (suffix.length < SUFFIX_LENGTH) {
    for (const byte of bytes(SUFFIX_LENGTH * 2)) {
      if (byte < limit && suffix.length < SUFFIX_LENGTH) {
        suffix += ALPHABET[byte % ALPHABET.length];
      }
    }
  }
  return suffix;
};

/** 'TX-' + yyyyMMdd (UTC) + '-' + 8 random [A-Z0-9]. */
export const generateRandomReference = (now: Date = new Date()): string =>
  buildReference(now, randomSuffix());
