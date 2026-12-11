import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  useCallback,
  useRef,
} from 'react';
import { STORAGE_KEYS } from '../config';
import { trackEvent } from '../utils/analytics';
import { useAuth } from './AuthContext';
import { readScoped, writeScoped, createChannel } from '../services/sync/storage';
import { cartRequiresPhysicalShipping } from '../utils/fulfillment';
import { readCheckoutCart } from '../services/checkoutSession';
const CartContext = createContext(null);
function reducer(state, action) {
  switch (action.type) {
    case 'ADD': {
      const item = action.item;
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
                quantity:
                  i.type === 'product'
                    ? Math.min(i.quantity + item.quantity, i.maxStock ?? Infinity)
                    : 1,
                updatedAt: new Date().toISOString(),
              },
        );
      return [
        ...state,
        {
          ...item,
          quantity:
            item.type === 'product' ? Math.min(item.quantity, item.maxStock ?? Infinity) : 1,
          updatedAt: new Date().toISOString(),
        },
      ];
    }
    case 'UPDATE_QTY':
      return state.map((i) =>
        i.key !== action.key
          ? i
          : {
              ...i,
              quantity: Math.max(1, Math.min(action.quantity, i.maxStock ?? Infinity)),
              updatedAt: new Date().toISOString(),
            },
      );
    case 'REMOVE':
      return state.filter((i) => i.key !== action.key);
    case 'CLEAR':
      return [];
    case 'REMOVE_PURCHASED': {
      const purchased = new Map(action.lines.map(line => [line.key, line.quantity]));
      return state.flatMap(line => {
        if (!purchased.has(line.key)) return [line];
        const remaining = line.quantity - purchased.get(line.key);
        return remaining > 0 ? [{ ...line, quantity: remaining }] : [];
      });
    }
    case 'REPLACE':
      return Array.isArray(action.items) ? action.items : state;
    default:
      return state;
  }
}
export function CartProvider({ children }) {
  const auth = useAuth(),
    scope = auth.user?.id || null;
  const [items, dispatch] = useReducer(reducer, []),
    [hydratedFor,setHydratedFor] = useState(undefined),
    [drawerOpen, setDrawerOpen] = useState(false);
  const activeScope = useRef(scope);
  const received = useRef(null);
  const skipPersist = useRef(false),
    channel = useRef(null),
    ready = useRef(false);
  useEffect(() => {
    activeScope.current = scope;
    if (auth.loading) return;
    ready.current = false;
    received.current = readCheckoutCart(scope);
    dispatch({ type: 'REPLACE', items: received.current });
    setHydratedFor(scope);
    skipPersist.current = true;
    ready.current = true;
  }, [scope, auth.loading]);
  useEffect(() => {
    channel.current?.close();
    channel.current = createChannel('lha-cart', (msg) => {
      if (scope || msg.type !== 'cart' || msg.scope !== 'guest') return;
      const next = readScoped(STORAGE_KEYS.cart, scope, msg.payload);
      if (!Array.isArray(next)) return;
      received.current = next;
      dispatch({ type: 'REPLACE', items: next });
    });
    return () => channel.current?.close();
  }, [scope]);
  useEffect(() => {
    if (!ready.current) return;
    if (skipPersist.current) { skipPersist.current = false; return; }
    if (received.current === items) return;
    writeScoped(STORAGE_KEYS.cart, scope, items);
    if (!scope) channel.current?.post('cart', items, { scope: 'guest', version: Date.now() });
  }, [items, scope]);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const addItem = useCallback((item, { openDrawer = true } = {}) => {
      dispatch({ type: 'ADD', item });
      trackEvent('add_to_cart', { item_id: item.id, item_type: item.type, value: item.price });
      if (openDrawer) setDrawerOpen(true);
    }, []),
    updateQuantity = useCallback(
      (key, quantity) => dispatch({ type: 'UPDATE_QTY', key, quantity }),
      [],
    ),
    removeItem = useCallback((key) => dispatch({ type: 'REMOVE', key }), []),
    clearCart = useCallback(() => dispatch({ type: 'CLEAR' }), []),
    removePurchased = useCallback(lines => {
      if (activeScope.current === scope) dispatch({ type: 'REMOVE_PURCHASED', lines });
    }, [scope]),
    replaceItems = useCallback((next) => dispatch({ type: 'REPLACE', items: next }), []);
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
