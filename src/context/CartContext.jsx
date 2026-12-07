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
import { cartQuantity, normalizeCartItems, normalizeCartLine } from '../utils/cartState';
const CartContext = createContext(null);
function updateLines(state, action) {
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
                    ? cartQuantity(i.quantity + item.quantity, item.maxStock ?? i.maxStock)
                    : 1,
                maxStock: item.maxStock ?? i.maxStock,
                updatedAt: new Date().toISOString(),
              },
        );
      return [
        ...state,
        {
          ...item,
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
              quantity: i.type === 'product' ? cartQuantity(action.quantity, i.maxStock, i.quantity) : 1,
              updatedAt: new Date().toISOString(),
            },
      );
    case 'REMOVE':
      return state.filter((i) => i.key !== action.key);
    case 'CLEAR':
      return [];
    case 'REPLACE':
      return Array.isArray(action.items) ? normalizeCartItems(action.items) : state;
    default:
      return state;
  }
}
const EMPTY_BAG = [];
const initialBag = { scope: undefined, items: EMPTY_BAG, source: 'initial' };
function reducer(state, action) {
  if (action.type === 'HYDRATE') {
    return { scope: action.scope, items: normalizeCartItems(action.items), source: 'storage' };
  }
  if (state.scope !== action.scope) return state;
  const items = updateLines(state.items, action);
  return items === state.items ? state : {
    scope: state.scope,
    items,
    source: action.remote ? 'remote' : 'local',
  };
}

export function CartProvider({ children }) {
  const auth = useAuth(),
    scope = auth.user?.id || null;
  const [bag, dispatch] = useReducer(reducer, initialBag);
  const [drawerScope, setDrawerScope] = useState(undefined);
  const channel = useRef(null);
  const hydrated = !auth.loading && bag.scope === scope;
  const items = hydrated ? bag.items : EMPTY_BAG;
  const drawerOpen = hydrated && drawerScope === scope;

  useEffect(() => {
    if (auth.loading) return;
    setDrawerScope(undefined);
    dispatch({ type: 'HYDRATE', scope, items: readScoped(STORAGE_KEYS.cart, scope, []) });
  }, [scope, auth.loading]);
  useEffect(() => {
    if (auth.loading) return;
    const scopedChannel = createChannel('lha-cart', (msg) => {
      if (msg.type === 'cart' && msg.scope === (scope || 'guest'))
        dispatch({ type: 'REPLACE', scope, items: msg.payload, remote: true });
    });
    channel.current = scopedChannel;
    return () => scopedChannel.close();
  }, [scope, auth.loading]);
  useEffect(() => {
    if (!hydrated || bag.source === 'storage') return;
    writeScoped(STORAGE_KEYS.cart, scope, items);
    // A received update is stored for this tab, but not re-broadcast.
    if (bag.source === 'local')
      channel.current?.post('cart', items, { scope: scope || 'guest', version: Date.now() });
  }, [bag, hydrated, items, scope]);
  const openDrawer = useCallback(() => setDrawerScope(scope), [scope]);
  const closeDrawer = useCallback(() => setDrawerScope(undefined), []);
  const addItem = useCallback((item, { openDrawer = true } = {}) => {
      item = normalizeCartLine(item);
      if (!item) return;
      dispatch({ type: 'ADD', scope, item });
      trackEvent('add_to_cart', { item_id: item.id, item_type: item.type, value: item.price });
      if (openDrawer) setDrawerScope(scope);
    }, [scope]),
    updateQuantity = useCallback(
      (key, quantity) => dispatch({ type: 'UPDATE_QTY', scope, key, quantity }),
      [scope],
    ),
    removeItem = useCallback((key) => dispatch({ type: 'REMOVE', scope, key }), [scope]),
    clearCart = useCallback(() => dispatch({ type: 'CLEAR', scope }), [scope]),
    replaceItems = useCallback((next) => dispatch({ type: 'REPLACE', scope, items: next }), [scope]);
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
          items,
          addItem,
          updateQuantity,
          removeItem,
          clearCart,
          replaceItems,
          subtotal,
          count,
          hasPhysical,
          digitalOnly,
          drawerOpen,
          hydrated,
          openDrawer,
          closeDrawer,
        }),
        [
          items,
          addItem,
          updateQuantity,
          removeItem,
          clearCart,
          replaceItems,
          subtotal,
          count,
          hasPhysical,
          digitalOnly,
          drawerOpen,
          hydrated,
          openDrawer,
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
