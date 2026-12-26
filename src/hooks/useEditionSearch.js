import { useMemo } from 'react';
import { useCatalogInventory } from './useCatalogInventory';
import { useTrainingOffers, withTrainingListing } from '../services/trainingOffers';
import { managedPrograms } from '../utils/managedTraining';
import { storeCatalog } from '../utils/storeCatalog';
import { onlineTraining } from '../data/onlineTraining';

export function useEditionSearch(enabled, onPending = undefined) {
  const stock = useCatalogInventory(enabled);
  const offers = useTrainingOffers(enabled, onPending);
  const catalog = useMemo(
    () => ({
      goods: storeCatalog(stock),
      programs: [
        ...onlineTraining.map((p) => withTrainingListing(p, offers)),
        ...managedPrograms(offers),
      ],
    }),
    [stock, offers],
  );
  return { stock, offers, catalog };
}
