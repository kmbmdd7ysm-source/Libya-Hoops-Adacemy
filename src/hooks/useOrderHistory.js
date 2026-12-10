import { useCallback, useEffect, useState } from 'react';
import { getMyOrders } from '../services/orders';

const empty = userId => ({ userId, state: userId ? 'loading' : 'idle', orders: [] });

export function useOrderHistory(userId) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(() => empty(userId));
  const retry = useCallback(() => {
    setResult(previous => ({ ...(previous.userId === userId ? previous : empty(userId)), state: 'retrying' }));
    setAttempt(value => value + 1);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getMyOrders(userId).then(next => {
      if (active) setResult({ ...next, userId });
    }).catch(() => {
      if (!active) return;
      setResult(previous => {
        const current = previous.userId === userId ? previous : empty(userId);
        return { ...current, state: current.orders.length ? 'partial' : 'error' };
      });
    });
    return () => { active = false; };
  }, [userId, attempt]);

  return [result.userId === userId ? result : empty(userId), retry];
}
