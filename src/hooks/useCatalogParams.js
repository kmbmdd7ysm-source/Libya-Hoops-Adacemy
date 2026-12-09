import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

// Keep controlled fields responsive while React Router commits the new URL.
export function useCatalogParams() {
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useState(null);
  const update = useCallback(
    (next, options) => {
      setDraft({ base: params, next });
      setParams(next, options);
    },
    [params, setParams],
  );
  return [draft?.base === params ? draft.next : params, update];
}
