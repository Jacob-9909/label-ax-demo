import { describe, expect, it } from 'vitest';
import { activeTicketNumbers, sortTickets, statusCounts, type Ticket } from '@/features/tickets/tickets';

const ticket = (id: number, status: Ticket['status'], priority?: Ticket['priority']): Ticket => ({
  id,
  user_id: 1,
  kind: 'improvement',
  priority,
  title: `t${id}`,
  description: 'desc',
  status,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  has_screenshot: false,
  username: 'owner',
});

describe('tickets helpers', () => {
  it('numbers active tickets sequentially from oldest without gaps from deleted ids', () => {
    const numbers = activeTicketNumbers([ticket(10, 'open'), ticket(3, 'planned'), ticket(7, 'deployed')]);
    expect(numbers.get(3)).toBe(1);
    expect(numbers.get(7)).toBe(2);
    expect(numbers.get(10)).toBe(3);
  });

  it('counts tickets per status', () => {
    expect(statusCounts([ticket(1, 'open'), ticket(2, 'open'), ticket(3, 'in_progress'), ticket(4, 'deployed')])).toEqual({
      open: 2,
      in_progress: 1,
      planned: 0,
      deployed: 1,
    });
    expect(statusCounts(null)).toEqual({ open: 0, in_progress: 0, planned: 0, deployed: 0 });
  });

  it('sorts unfinished urgent tickets first and deployed items last', () => {
    const sorted = sortTickets([
      ticket(1, 'open', 'low'),
      ticket(2, 'open', 'normal'),
      ticket(3, 'deployed', 'urgent'),
      ticket(4, 'open', 'urgent'),
      ticket(5, 'in_progress', 'high'),
      ticket(6, 'open', 'urgent'),
    ]);
    expect(sorted.map(t => t.id)).toEqual([6, 4, 5, 2, 1, 3]);
  });
});
