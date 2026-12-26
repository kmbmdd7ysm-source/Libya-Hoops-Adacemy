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
import { useShoppingScope } from './useShoppingScope';
import {
  guestDebits,
  readScoped,
  safeRemove,
  writeScoped,
  scopeKey,
  createChannel,
} from '../services/sync/storage';
import { cartRequiresPhysicalShipping } from '../utils/fulfillment';
import { readCheckoutCart } from '../services/checkoutCart';
import {
  cartSku,
  readCartLines,
  validCartLine,
  positiveQuantity,
  quantityLimit,
  quotedPrice,
  trainingPrice,
} from '../utils/cartLines';
import {
  normalizeEventLines,
  isEventRegistrationId,
  isOrderNumber,
} from '../utils/eventRegistration';
import {
  useCatalogInventory,
  inventoryPrice,
  inventoryState,
  stockOf,
} from '../hooks/useCatalogInventory';
import { useTrainingOffers } from '../services/trainingOffers';
import { pendingCustomerEdits, rememberPurchase } from '../services/sync/customerEdits';
import { deductPurchase } from '../services/sync/customerSnapshot';
import { claimGuestAdd, pendingGuestAdds, stageGuestAdd } from '../services/guestAdd';
import { mutationId } from '../services/sync/protocol';
const CartContext = createContext(null);
const validLegacyEntry = (entry) =>
  Array.isArray(entry) &&
  entry.length === 4 &&
  typeof entry[0] === 'string' &&
  entry[0].length > 0 &&
  positiveQuantity(entry[1]) &&
  (entry[2] === null || typeof entry[2] === 'string') &&
  (entry[3] === null || typeof entry[3] === 'string');
// Previous clients kept only a pre-debit snapshot. Compare the purchased
// insertions with both possible states, independently of cart order. A later
// edit that fits neither state cannot prove whether the debit was applied.
function legacyDebitState(prior, previous, lines) {
  const before = prior.map(([key, quantity, updatedAt, cartGeneration]) => ({
    key,
    quantity,
    updatedAt,
    cartGeneration,
  }));
  const snapshot = (cart) =>
    JSON.stringify(
      cart
        .filter(({ key, cartGeneration }) =>
          lines.some(
            (line) =>
              line.key === key && (line.cartGeneration ?? null) === (cartGeneration ?? null),
          ),
        )
        .map(({ key, quantity, updatedAt, cartGeneration }) =>
          JSON.stringify([key, quantity, updatedAt, cartGeneration]),
        )
        .sort(),
    );
  const current = snapshot(previous);
  if (current === snapshot(before)) return 'pending';
  return current === snapshot(deductPurchase(lines, before)) ? 'applied' : 'unknown';
}
// Only explicit shopper actions count. Checkout cleanup and synchronization
// also change the bag, but do not represent manual removals or additions.
const cartEvents = {
  ADD: 'add_to_cart',
  UPDATE_QTY: 'cart_quantity_changed',
  REMOVE: 'remove_from_cart',
  CLEAR: 'cart_cleared',
};
function changedCart(action, previous, next) {
  if (action.type === 'ADD') {
    const item = action.item;
    const prior = previous.find((line) =>
      item.type === 'event' && isEventRegistrationId(item.registrationId)
        ? line.type === 'event' && line.registrationId === item.registrationId
        : line.key === item.key,
    );
    const added = next.find((line) => line.key === item.key);
    return added && added.quantity > (prior?.quantity ?? 0);
  }
  if (action.type === 'UPDATE_QTY') {
    return next.some(
      (line, index) => line.key === action.key && line.quantity !== previous[index].quantity,
    );
  }
  return next.length < previous.length;
}
function reducer(state, action) {
  switch (action.type) {
    case 'ADD': {
      // A generation identifies one insertion, independently of quantity,
      // price refreshes and timestamps. Legacy lines keep their absent ID
      // through increments until the shopper actually removes them.
      const existing = state.find((i) => i.key === action.item.key);
      const item = {
        ...action.item,
        cartGeneration: existing ? existing.cartGeneration : action.generation,
      };
      if (item.type === 'product' && item.maxStock > 99) item.maxStock = 99;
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
      const ceiling = quantityLimit(existing && item.maxStock == null ? existing : item);
      // An ADD is never a request to reduce a previous selection. In particular
      // the local placeholder stock must not overwrite an older verified bag.
      if (existing && item.type === 'product' && existing.quantity >= ceiling) return state;
      if (existing)
        return state.map((i) =>
          i.key !== item.key
            ? i
            : {
                ...i,
                ...item,
                quantity:
                  item.type === 'product' ? Math.min(i.quantity + item.quantity, ceiling) : 1,
                updatedAt: new Date().toISOString(),
              },
        );
      return [
        ...state,
        {
          ...item,
          quantity: item.type === 'product' ? Math.min(item.quantity, ceiling) : 1,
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
              quantity: Math.min(
                action.quantity,
                Math.max(i.quantity, action.limit ?? quantityLimit(i)),
              ),
              updatedAt: new Date().toISOString(),
            },
      );
    case 'REMOVE':
      return state.filter((i) => i.key !== action.key);
    case 'CLEAR':
      return [];
    case 'REMOVE_PURCHASED': {
      return deductPurchase(action.lines, state, Boolean(action.number));
    }
    case 'REPLACE':
      return readCartLines(action.items);
  }
  return state;
}
export function CartProvider({ children }) {
  const auth = useAuth(),
    scope = auth.user?.id || null;
  const [rawItems, setItems] = useState([]),
    [hydratedFor, setHydratedFor] = useState(undefined),
    [drawerOpen, setDrawerOpen] = useState(false);
  const isCurrent = useShoppingScope(scope);
  const current = useRef([]);
  const channel = useRef(null);
  const unsaved = useRef([]);
  const early = useRef([]);
  const purchased = useRef(null);
  const stock = useCatalogInventory(
    rawItems.some((line) => line.type === 'product' && cartSku(line)),
  );
  const needsOffers = rawItems.some((line) => line.type === 'training' && /^ot\d+$/i.test(line.id));
  const [waitingForOffers, setWaitingForOffers] = useState(true);
  const offers = useTrainingOffers(needsOffers, setWaitingForOffers);
  const offersPending = needsOffers && !offers && waitingForOffers;
  const { items, inventoryMismatch } = useMemo(() => {
    let mismatch = false;
    const requested = new Map();
    const display = rawItems.map((item) => {
      const sku = cartSku(item);
      if (item.type === 'training' && /^ot\d+$/i.test(item.id)) {
        return { ...item, price: trainingPrice(item, offers) };
      }
      if (item.type !== 'product' || !sku || inventoryState(stock) === 'unknown') return item;
      const maxStock = Math.min(99, stockOf({ sku }, stock));
      const total = (requested.get(sku) || 0) + item.quantity;
      requested.set(sku, total);
      if (total > maxStock) mismatch = true;
      const price = inventoryPrice({ sku }, stock);
      return { ...item, maxStock, price: price ?? item.price };
    });
    return { items: display, inventoryMismatch: mismatch };
  }, [rawItems, stock, offers]);
  const show = useCallback((next) => {
    current.current = normalizeEventLines(next);
    setItems(current.current);
  }, []);
  useLayoutEffect(() => {
    if (auth.loading) return;
    unsaved.current = [];
    purchased.current = null;
    const actions = early.current.splice(0);
    const next = actions.reduce(reducer, readCheckoutCart(scope));
    if (actions.length) {
      const saved = writeScoped(STORAGE_KEYS.cart, scope, next);
      if (!saved && !scope) unsaved.current = actions;
      if (saved && actions.some((a) => a.openDrawer && next.some((i) => i.key === a.item.key)))
        setDrawerOpen(true);
    }
    show(next);
    setHydratedFor(scope);
  }, [scope, auth.loading, show]);
  useEffect(() => {
    if (scope) return;
    function refresh(fallback = current.current) {
      if (!isCurrent() || auth.loading) return;
      if (unsaved.current.length) {
        const stored = readScoped(STORAGE_KEYS.cart, null, [], null);
        if (!Array.isArray(stored)) return;
        const merged = unsaved.current.reduce(reducer, readCartLines(stored));
        if (writeScoped(STORAGE_KEYS.cart, null, merged)) {
          unsaved.current = [];
          show(merged);
        }
        return;
      }
      const next = readScoped(STORAGE_KEYS.cart, null, fallback, null);
      if (next === null) return;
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
  }, [scope, show, isCurrent, auth.loading]);
  const dispatch = useCallback(
    (action, replay = false) => {
      if (!isCurrent()) return false;
      const report = !replay && captureActivity(cartEvents[action.type]);
      if (auth.loading) {
        // A first gesture belongs to the session being resolved. Never commit
        // it under a provisional guest identity.
        if (action.type !== 'REMOVE_PURCHASED') early.current.push(action);
        return false;
      }
      const locked = !scope && globalThis.navigator?.locks?.request;
      const staged = replay || (locked && action.type === 'ADD' && stageGuestAdd(action));
      function commit() {
        if (!isCurrent()) return false;
        if (staged && !claimGuestAdd(action.generation)) return false;
        const stored = !scope ? readScoped(STORAGE_KEYS.cart, null, [], null) : current.current;
        const previous =
          !stored || stored === current.current
            ? current.current
            : unsaved.current.reduce(reducer, readCartLines(stored));
        const receipt =
          action.type === 'REMOVE_PURCHASED' && isOrderNumber(action.number) ? action.number : null;
        const receipts = receipt ? readScoped('lha-purchased', scope, [], null) : [];
        if (!Array.isArray(receipts)) return false;
        if (receipts.includes(receipt)) return;
        if (
          receipt &&
          scope &&
          pendingCustomerEdits(scope).edits.some((edit) => edit.purchase?.number === receipt)
        )
          return;
        const pending = receipt && !scope ? 'lha-cart-cleanup-' + receipt : null;
        const acknowledge = () => {
          if (!writeScoped('lha-purchased', scope, [...receipts, receipt].slice(-128)))
            return false;
          if (pending) safeRemove(scopeKey(pending, null));
          return true;
        };
        if (pending) {
          if (stored === null) return false;
          const prior = readScoped(pending, null, null, false);
          const debits = guestDebits();
          if (
            !debits ||
            (prior !== null &&
              prior !== true &&
              (!Array.isArray(prior) || !prior.every(validLegacyEntry)))
          )
            return false;
          // A preparation alone is never proof. If the entire bag was
          // removed, any new insertion has a different cartGeneration.
          if (debits.includes(receipt)) return acknowledge();
          if (Array.isArray(prior)) {
            const state = legacyDebitState(prior, previous, action.lines);
            if (state === 'unknown') return false;
            if (state === 'applied') return acknowledge();
          }
          if (!writeScoped(pending, null, true)) return false;
        }
        const next = normalizeEventLines(reducer(previous, action));
        if (next === previous && !receipt) return;
        if (!next.every(validCartLine)) return false;
        if (receipt && scope && !rememberPurchase(scope, receipt, action.lines, previous))
          return false;
        const saved = stored !== null && writeScoped(STORAGE_KEYS.cart, scope, next, receipt);
        if (!scope) {
          if (saved) unsaved.current = [];
          else if (pending) {
            safeRemove(scopeKey(pending, null));
            return false;
          } else unsaved.current.push(action);
        }
        purchased.current = receipt && scope ? next : null;
        const acknowledged = !receipt || acknowledge();
        show(next);
        // Do not acknowledge an edit while the browser lock is pending, on
        // a storage failure or when a navigation replays an earlier gesture.
        if (saved && !replay && action.openDrawer) setDrawerOpen(true);
        if (saved && report && changedCart(action, previous, next)) report();
        if (!scope && saved) channel.current?.post('cart', next, { scope: 'guest' });
        if (pending && !acknowledged) return false;
      }
      if (locked) {
        let entered = false;
        return navigator.locks
          .request('lha-guest-cart', () => {
            entered = true;
            return commit();
          })
          .catch((error) => {
            if (entered) throw error;
            return commit();
          });
      }
      return commit();
    },
    [show, scope, isCurrent, auth.loading],
  );
  useLayoutEffect(() => {
    if (auth.loading) return;
    for (const { generation, item } of pendingGuestAdds(Boolean(scope))) {
      dispatch({ type: 'ADD', generation, item }, true);
    }
  }, [scope, auth.loading, dispatch]);
  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const addItem = useCallback(
      (input, { openDrawer = true } = {}) => {
        if (!isCurrent() || !positiveQuantity(input?.quantity)) return;
        const sku = input.type === 'product' && cartSku(input);
        const item =
          sku && inventoryState(stock) !== 'unknown'
            ? {
                ...input,
                maxStock: stockOf({ sku }, stock),
                price: inventoryPrice({ sku }, stock) ?? input.price,
              }
            : input;
        if (quantityLimit(item) < 1) return;
        const quantity = Math.min(item.quantity, quantityLimit(item));
        if (!validCartLine({ ...item, quantity })) return;
        dispatch({
          type: 'ADD',
          item: { ...item, quantity },
          generation: mutationId(),
          openDrawer,
        });
      },
      [dispatch, isCurrent, stock],
    ),
    updateQuantity = useCallback(
      (key, quantity) => {
        const line = current.current.find((item) => item.key === key);
        const sku = line && cartSku(line);
        const limit =
          sku && inventoryState(stock) !== 'unknown'
            ? Math.min(99, stockOf({ sku }, stock))
            : undefined;
        return dispatch({ type: 'UPDATE_QTY', key, quantity, limit });
      },
      [dispatch, stock],
    ),
    removeItem = useCallback((key) => dispatch({ type: 'REMOVE', key }), [dispatch]),
    clearCart = useCallback(() => dispatch({ type: 'CLEAR' }), [dispatch]),
    removePurchased = useCallback(
      (lines, number) => dispatch({ type: 'REMOVE_PURCHASED', lines, number }),
      [dispatch],
    ),
    replaceItems = useCallback((next) => dispatch({ type: 'REPLACE', items: next }), [dispatch]);
  const subtotal = useMemo(
      () =>
        items.every((i) => quotedPrice(i.price) !== null)
          ? items.reduce((s, i) => s + Number(i.price) * i.quantity, 0)
          : null,
      [items],
    ),
    count = useMemo(() => items.reduce((s, i) => s + i.quantity, 0), [items]),
    hasPhysical = useMemo(() => cartRequiresPhysicalShipping(items), [items]),
    digitalOnly = useMemo(() => items.length > 0 && !cartRequiresPhysicalShipping(items), [items]);
  return (
    <CartContext.Provider
      value={useMemo(
        () => ({
          hydratedFor,
          rawItems,
          purchaseApplied: purchased.current === rawItems,
          offersPending,
          inventoryMismatch,
          inventorySnapshot: stock,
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
          openDrawer,
          closeDrawer,
        }),
        [
          hydratedFor,
          rawItems,
          offersPending,
          inventoryMismatch,
          stock,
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
