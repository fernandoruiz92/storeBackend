import { bigintToNumberTransformer } from '@infrastructure/persistence/product.orm-entity';

describe('bigintToNumberTransformer', () => {
  it('converts the BIGINT string returned by pg into a number', () => {
    expect(bigintToNumberTransformer.from('89900')).toBe(89900);
  });

  it('keeps null values', () => {
    expect(bigintToNumberTransformer.from(null)).toBeNull();
  });

  it('writes the number as is', () => {
    expect(bigintToNumberTransformer.to(89900)).toBe(89900);
  });
});
