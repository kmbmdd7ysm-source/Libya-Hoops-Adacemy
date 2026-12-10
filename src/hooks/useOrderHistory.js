import { useCallback, useEffect, useState } from 'react';
import { getMyOrders } from '../services/orders';

export function useOrderHistory(userId) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ state: userId ? 'loading' : 'idle', orders: [] });
  const retry = useCallback(() => {
    setResult(previous => ({ ...previous, state: 'retrying' }));
    setAttempt(value => value + 1);
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getMyOrders(userId).then(next => {
      if (active) setResult(next);
    }).catch(() => {
      if (active) setResult(previous => ({
        ...previous, state: previous.orders.length ? 'partial' : 'error',
      }));
    });
    return () => { active = false; };
  }, [userId, attempt]);

  return [result, retry];
}
