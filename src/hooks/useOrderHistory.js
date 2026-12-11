import { useCallback, useEffect, useState } from 'react';
import { getMyOrders } from '../services/orders';

const empty = (userId) => ({ userId, state: userId ? 'loading' : 'idle', orders: [] });

export function useOrderHistory(userId) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(() => empty(userId));
  const retry = useCallback(() => {
    setResult((previous) => ({
      ...(previous.userId === userId ? previous : empty(userId)),
      state: 'retrying',
    }));
    setAttempt((value) => value + 1);
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setResult(empty(userId));
      return;
    }
    let active = true;
    let pending = false;
    let refreshQueued = false;
    async function refresh() {
      if (pending) {
        refreshQueued = true;
        return;
      }
      pending = true;
      try {
        const next = await getMyOrders(userId);
        if (active) setResult({ ...next, userId });
      } catch (error) {
        if (active)
          setResult((previous) => {
            const authorized = ![401, 403, 409].includes(error?.status);
            const current = authorized && previous.userId === userId ? previous : empty(userId);
            return { ...current, state: current.orders.length ? 'partial' : 'error' };
          });
      } finally {
        pending = false;
        if (active && refreshQueued) {
          refreshQueued = false;
          void refresh();
        }
      }
    }
    const whenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    void refresh();
    window.addEventListener('online', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      active = false;
      window.removeEventListener('online', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [userId, attempt]);

  return [result.userId === userId ? result : empty(userId), retry];
}
