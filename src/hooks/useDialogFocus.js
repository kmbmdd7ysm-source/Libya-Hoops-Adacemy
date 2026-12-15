import { useLayoutEffect, useRef } from 'react';

/** @typedef {HTMLElement | SVGElement} DialogTarget */
const dialogs = [];
let previousOverflow = '';
const tabbable = 'a[href], button, input, select, textarea, summary, [tabindex]';

/**
 * @param {boolean} open
 * @param {{current: HTMLElement | null}} panelRef
 * @param {() => void} onClose
 * @param {{initial?: string, trigger?: {current: HTMLElement | null} | null}} [options]
 */
export function useDialogFocus(open, panelRef, onClose, { initial, trigger } = {}) {
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const opener = trigger?.current || /** @type {DialogTarget | null} */ (document.activeElement);
    const openedAt = window.location.href;
    if (!dialogs.length) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    dialogs.push(panel);
    /** @type {DialogTarget} */ (panel.querySelector(initial || tabbable) || panel).focus({
      preventScroll: true,
    });

    function onKey(event) {
      if (dialogs.at(-1) !== panel || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const targets = [
        .../** @type {NodeListOf<DialogTarget>} */ (panel.querySelectorAll(tabbable)),
      ].filter(
        (node) =>
          node.tabIndex >= 0 &&
          !node.matches(':disabled') &&
          !node.closest('[hidden], [inert]') &&
          node.getClientRects().length &&
          getComputedStyle(node).visibility === 'visible',
      );
      const first = targets[0];
      const last = targets.at(-1);
      const active = document.activeElement;
      if (
        !first ||
        !(/** @type {readonly Element[]} */ (targets).includes(active)) ||
        (event.shiftKey ? active === first : active === last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last || panel : first || panel).focus();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const wasTop = dialogs.at(-1) === panel;
      dialogs.splice(dialogs.indexOf(panel), 1);
      if (!dialogs.length) document.body.style.overflow = previousOverflow;
      if (
        wasTop &&
        openedAt === window.location.href &&
        opener?.isConnected &&
        !opener.closest('[inert]')
      ) {
        opener.focus?.({ preventScroll: true });
      }
    };
  }, [open, panelRef, initial, trigger]);
}
