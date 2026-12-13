// One fixed, anonymous GET per reader. Never share requests that depend on
// cookies, user input or an order. Release even on malformed JSON or timeout.
export function sharePublicRead(load) {
  let pending;
  return () => {
    if (!pending) {
      pending = Promise.resolve()
        .then(load)
        .finally(() => {
          pending = undefined;
        });
    }
    return pending;
  };
}
