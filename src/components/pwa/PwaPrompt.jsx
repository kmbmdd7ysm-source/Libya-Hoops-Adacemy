import Icon from '../icons/Icon';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { onPwaEvent, promptInstall, applyPwaUpdate, isStandalone } from '../../utils/registerPwa';
export default function PwaPrompt() {
  const { pick } = useLanguage();
  const userApprovedRefresh = useRef(false);
  const [install, setInstall] = useState(false),
    [update, setUpdate] = useState(false),
    [online, setOnline] = useState(navigator.onLine);
  useEffect(
    () =>
      onPwaEvent((e) => {
        if (e.type === 'install-available') setInstall(true);
        if (e.type === 'installed') setInstall(false);
        if (e.type === 'update-ready') setUpdate(true);
        // A first-time service worker takeover must never interrupt keyboard
        // navigation, an active bag, or a form. Reload only when the visitor
        // explicitly accepted an available update.
        if (e.type === 'controller-changed' && userApprovedRefresh.current) {
          userApprovedRefresh.current = false;
          location.reload();
        }
      }),
    [],
  );
  useEffect(() => {
    const on = () => setOnline(true),
      off = () => setOnline(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  }, []);
  if (isStandalone() && online && !update) return null;
  return (
    <div className="pwa-stack" aria-live="polite" aria-atomic="true">
      {!online && (
        <div className="pwa-banner">
          {pick({
            en: 'You are offline. Shopping changes stay on this device until you reconnect.',
            ar: 'أنت غير متصل. ستبقى تغييرات التسوق على هذا الجهاز حتى عودة الاتصال.',
          })}
        </div>
      )}
      {online && install && !update && !isStandalone() && (
        <div className="pwa-banner">
          <span>
            {pick({ en: 'Install LHA on this device.', ar: 'ثبّت تطبيق LHA على هذا الجهاز.' })}
          </span>
          <button
            onClick={async () => {
              await promptInstall();
              setInstall(false);
            }}
          >
            {pick({ en: 'Install', ar: 'تثبيت' })}
          </button>
          <button
            onClick={() => setInstall(false)}
            aria-label={pick({ en: 'Dismiss', ar: 'إغلاق' })}
          >
            <Icon name="close" size={20} />
          </button>
        </div>
      )}
      {online && update && (
        <div className="pwa-banner">
          <span>
            {pick({
              en: 'Update ready. Updating reloads this page.',
              ar: 'يتوفر تحديث. سيُعاد تحميل الصفحة عند التحديث.',
            })}
          </span>
          <button
            onClick={() => {
              if (document.querySelector('form :focus')) return;
              userApprovedRefresh.current = true;
              applyPwaUpdate();
            }}
          >
            {pick({ en: 'Update', ar: 'تحديث' })}
          </button>
          <button onClick={() => setUpdate(false)}>{pick({ en: 'Later', ar: 'لاحقًا' })}</button>
        </div>
      )}
    </div>
  );
}
