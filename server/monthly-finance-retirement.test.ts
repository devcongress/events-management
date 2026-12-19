import { describe, expect, it } from 'vitest';
import app from './app';

describe('monthly finance retirement', () => {
  it('does not register monthly finance endpoints', () => {
    expect(app.routes.filter((route) => route.path.startsWith('/api/events/:eventId/finance'))).toEqual([]);
  });

  it('registers Annual Conference finance endpoints', () => {
    const financeRoutes = app.routes.filter((route) => route.path.startsWith('/api/annual-conference/:year/finance'));

    expect(financeRoutes.length).toBeGreaterThan(0);
  });
});
