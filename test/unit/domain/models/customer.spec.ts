import { isValidLegalId } from '@domain/models/customer';

describe('isValidLegalId', () => {
  it.each([
    ['CC', '12345', false],
    ['CC', '123456', true],
    ['CC', '1234567890', true],
    ['CC', '12345678901', false],
    ['CC', '12345A', false],
    ['CC', '', false],
    ['CE', '12345', false],
    ['CE', '123456', true],
    ['CE', '1234567890', true],
    ['CE', '12345678901', false],
    ['NIT', '12345678', false],
    ['NIT', '123456789', true],
    ['NIT', '1234567890', true],
    ['NIT', '12345678901', false],
    ['NIT', '900123456-7', false],
    ['PP', 'AB12', false],
    ['PP', 'AB123', true],
    ['PP', 'A'.repeat(20), true],
    ['PP', 'A'.repeat(21), false],
    ['PP', 'AB 123', false],
  ] as const)('%s %p is %p', (type, value, expected) => {
    expect(isValidLegalId(type, value)).toBe(expected);
  });
});
