import { describe, expect, it } from 'vitest';
import { loadTask } from '../src/services/tasks';

describe('print-task tenant scope', () => {
  it('loads by both task id and store id', async () => {
    const db = { prepare(sql: string) {
      expect(sql).toContain('WHERE id=? AND store_id=?');
      return { bind(...args: unknown[]) {
        expect(args).toEqual(['task-1', 'store-1']);
        return { first: async () => null };
      } };
    } } as any;
    await expect(loadTask(db, 'task-1', 'store-1')).rejects.toMatchObject({ status: 404 });
  });
});
