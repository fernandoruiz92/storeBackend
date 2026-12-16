import type { DataSource } from 'typeorm';
import { TypeOrmHealthCheckAdapter } from '@infrastructure/adapters/typeorm-health-check.adapter';

describe('TypeOrmHealthCheckAdapter', () => {
  const createAdapter = (query: jest.Mock) =>
    new TypeOrmHealthCheckAdapter({ query } as unknown as DataSource);

  it('returns true when SELECT 1 succeeds', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }]);

    await expect(createAdapter(query).checkDatabase()).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('returns false when the query fails', async () => {
    const query = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(createAdapter(query).checkDatabase()).resolves.toBe(false);
  });
});
