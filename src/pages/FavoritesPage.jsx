import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useWishlist } from '../hooks/useWishlist';
import { useUserData } from '../context/UserDataContext';
import { storeCatalog } from '../utils/storeCatalog';
import { useCatalogInventory } from '../hooks/useCatalogInventory';
import { managedId, managedPrograms } from '../utils/managedTraining';
import { onlineTraining } from '../data/onlineTraining';
import { useTrainingOffers, withTrainingOffer } from '../services/trainingOffers';
import Icon from '../components/icons/Icon';
import Seo from '../components/common/Seo';
import ProductCard from '../components/shop/ProductCard';
import TrainingCard from '../components/training/TrainingCard';

export default function FavoritesPage() {
  const { pick } = useLanguage();
  const { ids } = useWishlist();
  const userData = useUserData();
  const products = storeCatalog(
    useCatalogInventory(ids.some((id) => id.startsWith('p') || id.startsWith('lha-cv-'))),
  );
  const savedProducts = ids.map((id) => products.find((p) => p.id === id)).filter(Boolean);
  const [pending, setPending] = useState(true);
  const offers = useTrainingOffers(
    ids.some((id) => managedId(id) || onlineTraining.some((p) => p.id === id)),
    setPending,
  );
  const programs = [...onlineTraining, ...managedPrograms(offers)];
  const savedTraining = ids.map((id) => programs.find((p) => p.id === id)).filter(Boolean);
  const savedCount = savedProducts.length + savedTraining.length;

  return (
    <>
      <Seo title={pick({ en: 'Favorites', ar: 'المفضلة' })} path="/favorites" />
      <section className="section favorites-page">
        <div className="container">
          <div className="page-title-row">
            <h1>{pick({ en: 'Favorites', ar: 'المفضلة' })}</h1>
            {savedCount > 0 && <span aria-live="polite">{savedCount}</span>}
          </div>
          {(userData?.status === 'error' || userData?.status === 'offline') && (
            <div className="sync-warning" role="status" aria-live="polite">
              <div>
                <strong>
                  {pick(
                    userData.status === 'offline'
                      ? { en: 'Favorites are available offline', ar: 'المفضلة متاحة دون اتصال' }
                      : {
                          en: 'Favorites sync is temporarily unavailable',
                          ar: 'مزامنة المفضلة غير متاحة مؤقتًا',
                        },
                  )}
                </strong>
                <p>
                  {pick({
                    en: 'Your locally saved items are still shown below.',
                    ar: 'لا تزال العناصر المحفوظة محليًا ظاهرة أدناه.',
                  })}
                </p>
              </div>
              <button
                className="btn-secondary"
                type="button"
                onClick={() => userData.retrySync?.()}
              >
                {pick({ en: 'Retry', ar: 'إعادة المحاولة' })}
              </button>
            </div>
          )}
          {userData?.status === 'syncing' && !savedCount ? (
            <div className="empty-state" role="status">
              <h2>{pick({ en: 'Loading saved items…', ar: 'جارٍ تحميل العناصر المحفوظة…' })}</h2>
            </div>
          ) : savedCount ? (
            <>
              {savedProducts.length > 0 && (
                <div className="product-grid">
                  {savedProducts.map((product) => (
                    <ProductCard savedList="favorites" key={product.id} product={product} />
                  ))}
                </div>
              )}
              {savedTraining.length > 0 && (
                <div className="favorites-training-section">
                  <h2 className="section-title">
                    {pick({ en: 'Online training', ar: 'التدريب أونلاين' })}
                  </h2>
                  <div className="card-grid card-grid--3">
                    {savedTraining.map((program) => (
                      <TrainingCard
                        pending={!offers && pending}
                        saved
                        key={program.id}
                        program={withTrainingOffer(program, offers)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : userData?.status === 'error' || userData?.status === 'offline' ? (
            <div className="empty-state">
              <h2>
                {pick({
                  en: 'No local favorites are available',
                  ar: 'لا توجد عناصر محفوظة على هذا الجهاز',
                })}
              </h2>
              <p>
                {pick({
                  en: 'Retry when your connection is available.',
                  ar: 'أعد المحاولة عند توفر الاتصال.',
                })}
              </p>
            </div>
          ) : (
            <div className="empty-state">
              <Icon name="heart" size={24} />
              <h2>{pick({ en: 'No saved items yet', ar: 'لا توجد عناصر محفوظة بعد' })}</h2>
              <p>
                {pick({
                  en: 'Tap the heart on a product or training program to save it here.',
                  ar: 'اضغط على رمز القلب لحفظ منتج أو برنامج تدريبي هنا.',
                })}
              </p>
              <div className="saved-empty-actions">
                <Link className="btn-primary" to="/shop">
                  {pick({ en: 'Browse shop', ar: 'تصفح المتجر' })}
                </Link>
                <Link className="inline-link" to="/online-training">
                  {pick({ en: 'Explore training', ar: 'اكتشف التدريب' })}
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
