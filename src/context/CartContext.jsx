import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import { STORAGE_KEYS } from '../config';
import { captureActivity } from '../utils/analytics';
import { useAuth } from './AuthContext';
import { readScoped, writeScoped, scopeKey, createChannel } from '../services/sync/storage';
import { cartRequiresPhysicalShipping } from '../utils/fulfillment';
import { readCheckoutCart } from '../services/checkoutSession';
import { readCartLines, validCartLine } from '../utils/cartLines';
import { normalizeEventLines, isEventRegistrationId } from '../utils/eventRegistration';
const CartContext = createContext(null);
const quantityLimit = (line) =>
  line.type === 'training' || line.type === 'event' ? 1 : Math.min(line.maxStock ?? 99, 99);
const positiveQuantity = (value) => Number.isSafeInteger(value) && value > 0;
function reducer(state, action) {
  switch (action.type) {
    case 'ADD': {
      const item =
        action.item.type === 'product' && action.item.maxStock > 99
          ? { ...action.item, maxStock: 99 }
          : action.item;
      if (item.type === 'event' && isEventRegistrationId(item.registrationId)) {
        return normalizeEventLines([...state, { ...item, updatedAt: new Date().toISOString() }]);
      }
      if (item.type === 'training') {
        const isSamePlan = (line) => line.type === 'training' && line.id === item.id;
        const next = { ...item, quantity: 1, updatedAt: new Date().toISOString() };
        const priorIndex = state.findIndex(isSamePlan);
        if (priorIndex !== -1) {
          return state.flatMap((line, index) =>
            index === priorIndex ? [next] : isSamePlan(line) ? [] : [line],
          );
        }
        return [...state, next];
      }
      const existing = state.find((i) => i.key === item.key);
      if (existing)
        return state.map((i) =>
          i.key !== item.key
            ? i
            : {
                ...i,
                ...item,
                quantity:
                  item.type === 'product'
                    ? Math.min(i.quantity + item.quantity, quantityLimit(item))
                    : 1,
                updatedAt: new Date().toISOString(),
              },
        );
      return [
        ...state,
        {
          ...item,
          quantity: item.type === 'product' ? Math.min(item.quantity, quantityLimit(item)) : 1,
          updatedAt: new Date().toISOString(),
        },
      ];
    }
    case 'UPDATE_QTY':
      if (!positiveQuantity(action.quantity)) break;
      return state.map((i) =>
        i.key !== action.key
          ? i
          : {
              ...i,
              quantity: Math.max(1, Math.min(action.quantity, quantityLimit(i))),
              updatedAt: new Date().toISOString(),
            },
      );
    case 'REMOVE':
      return state.filter((i) => i.key !== action.key);
    case 'CLEAR':
      return [];
    case 'REMOVE_PURCHASED': {
      const purchased = new Map();
      for (const line of action.lines) {
        if (positiveQuantity(line?.quantity))
          purchased.set(line.key, (purchased.get(line.key) || 0) + line.quantity);
      }
      return state.flatMap((line) => {
        if (!purchased.has(line.key)) return [line];
        const remaining = line.quantity - purchased.get(line.key);
        return remaining > 0 ? [{ ...line, quantity: remaining }] : [];
      });
    }
    case 'REPLACE':
      return readCartLines(action.items);
  }
  return state;
}
export function CartProvider({ children }) {
  const auth = useAuth(),
    scope = auth.user?.id || null;
  const [items, setItems] = useState([]),
    [hydratedFor, setHydratedFor] = useState(undefined),
    [drawerOpen, setDrawerOpen] = useState(false);
  const activeScope = useRef(scope);
  const generation = useRef(0);
  // A queued Web Lock can outlive a guest → member → guest transition.
  useLayoutEffect(
    () => () => {
      generation.current++;
    },
    [scope],
  );
  const current = useRef([]);
  const channel = useRef(null);
  const unsaved = useRef(false);
  const show = useCallback((next) => {
    current.current = normalizeEventLines(next);
    setItems(current.current);
  }, []);
  useLayoutEffect(() => {
    activeScope.current = scope;
    if (auth.loading) return;
    unsaved.current = false;
    show(readCheckoutCart(scope));
    setHydratedFor(scope);
  }, [scope, auth.loading, show]);
  useEffect(() => {
    if (scope) return;
    function refresh(fallback = current.current) {
      if (activeScope.current || unsaved.current) return;
      const next = readScoped(STORAGE_KEYS.cart, null, fallback);
      show(readCartLines(next));
    }
    function onStorage(event) {
      if (event.storageArea && event.storageArea !== globalThis.localStorage) return;
      if (event.key === null || event.key === scopeKey(STORAGE_KEYS.cart, null)) refresh([]);
    }
    function onVisible() {
      if (document.visibilityState === 'visible') refresh();
    }
    const guestChannel = createChannel('lha-cart', (message) => {
      if (message.type === 'cart' && message.scope === 'guest') refresh(message.payload);
    });
    channel.current = guestChannel;
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      guestChannel.close();
      channel.current = null;
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [scope, show]);
  const dispatch = useCallback(
    (action) => {
      const owner = activeScope.current;
      const started = generation.current;
      const reportAddition = action.type === 'ADD' ? captureActivity('add_to_cart') : null;
      function commit() {
        if (generation.current !== started || activeScope.current !== owner) return;
        const stored =
          !owner && !unsaved.current
            ? readScoped(STORAGE_KEYS.cart, null, current.current)
            : current.current;
        const previous = stored === current.current ? current.current : readCartLines(stored);
        const next = normalizeEventLines(reducer(previous, action));
        if (next === previous) return;
        if (!next.every(validCartLine)) return;
        unsaved.current = !writeScoped(STORAGE_KEYS.cart, owner, next);
        show(next);
        if (reportAddition) {
          const item = action.item;
          const prior = previous.find((line) =>
            item.type === 'event' && isEventRegistrationId(item.registrationId)
              ? line.type === 'event' && line.registrationId === item.registrationId
              : line.key === item.key,
          );
          const added = next.find((line) => line.key === item.key);
          if (added && added.quantity > (prior?.quantity ?? 0)) reportAddition();
        }
        if (!owner) channel.current?.post('cart', next, { scope: 'guest' });
      }
      if (!owner && globalThis.navigator?.locks?.request) {
        let entered = false;
        return navigator.locks
          .request('lha-guest-cart', () => {
            entered = true;
            commit();
          })
          .catch((error) => {
            if (entered) throw error;
            commit();
          });
      }
      commit();
    },
    [show],
  );
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const addItem = useCallback(
      (item, { openDrawer = true } = {}) => {
        if (!positiveQuantity(item?.quantity) || quantityLimit(item) < 1) return;
        const quantity = Math.min(item.quantity, quantityLimit(item));
        if (!validCartLine({ ...item, quantity })) return;
        dispatch({ type: 'ADD', item: { ...item, quantity } });
        if (openDrawer) setDrawerOpen(true);
      },
      [dispatch],
    ),
    updateQuantity = useCallback(
      (key, quantity) => dispatch({ type: 'UPDATE_QTY', key, quantity }),
      [dispatch],
    ),
    removeItem = useCallback((key) => dispatch({ type: 'REMOVE', key }), [dispatch]),
    clearCart = useCallback(() => dispatch({ type: 'CLEAR' }), [dispatch]),
    removePurchased = useCallback(
      (lines) => {
        if (activeScope.current === scope) return dispatch({ type: 'REMOVE_PURCHASED', lines });
      },
      [scope, dispatch],
    ),
    replaceItems = useCallback((next) => dispatch({ type: 'REPLACE', items: next }), [dispatch]);
  const subtotal = useMemo(
      () => items.reduce((s, i) => s + Number(i.price || 0) * Number(i.quantity || 0), 0),
      [items],
    ),
    count = useMemo(() => items.reduce((s, i) => s + Number(i.quantity || 0), 0), [items]),
    hasPhysical = useMemo(() => cartRequiresPhysicalShipping(items), [items]),
    digitalOnly = useMemo(() => items.length > 0 && !cartRequiresPhysicalShipping(items), [items]);
  return (
    <CartContext.Provider
      value={useMemo(
        () => ({
          hydratedFor,
          items,
          addItem,
          updateQuantity,
          removeItem,
          clearCart,
          removePurchased,
          replaceItems,
          subtotal,
          count,
          hasPhysical,
          digitalOnly,
          drawerOpen,
          openDrawer: () => setDrawerOpen(true),
          closeDrawer,
        }),
        [
          hydratedFor,
          items,
          addItem,
          updateQuantity,
          removeItem,
          clearCart,
          removePurchased,
          replaceItems,
          subtotal,
          count,
          hasPhysical,
          digitalOnly,
          drawerOpen,
          closeDrawer,
        ],
      )}
    >
      {children}
    </CartContext.Provider>
  );
}
export const useCart = () => useContext(CartContext);
export const cartKey = (type, id, variant = '') => `${type}:${id}:${variant}`;
