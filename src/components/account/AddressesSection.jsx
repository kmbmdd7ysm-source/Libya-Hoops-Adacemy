import { useEffect, useRef, useState } from 'react';
import {
  listAddresses,
  saveAddress,
  deleteAddress,
  setDefaultAddress,
  validateAddress,
} from '../../services/account/addressService';
import { useLanguage } from '../../context/LanguageContext';
import ClearListDialog from '../common/ClearListDialog';
import Icon from '../icons/Icon';
import { errorText } from '../../utils/errors';
import CountrySelect from '../common/CountrySelect';
import { getAddressRequirements, getCountryName, normalizeCountryCode } from '../../data/countries';
const EMPTY = {
  label: 'Home',
  firstName: '',
  lastName: '',
  company: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  region: '',
  postalCode: '',
  country: '',
  phone: '',
  isDefault: false,
};
const fromDb = (a) => ({
  label: a.label || 'Home',
  firstName: a.first_name || '',
  lastName: a.last_name || '',
  company: a.company || '',
  addressLine1: a.address_line_1 || '',
  addressLine2: a.address_line_2 || '',
  city: a.city || '',
  region: a.region || '',
  postalCode: a.postal_code || '',
  country: normalizeCountryCode(a.country, ''),
  phone: a.phone || '',
  isDefault: Boolean(a.is_default),
});
export default function AddressesSection({ userId, pick, language, initialCountry }) {
  const [pendingDelete, setPendingDelete] = useState(null);
  const deleteTrigger = useRef(null);
  const focusAfterDelete = useRef(false);
  const [formOpen, setFormOpen] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const readRequest = useRef(null);
  const original = useRef(null);
  const defaultChosen = useRef(false);
  const precondition = (address) => ({
    expectedUpdatedAt: address?.updated_at,
    expectedDefaultId: list.find((row) => row.is_default)?.id ?? null,
  });
  const formRef = useRef(null),
    openerRef = useRef(null),
    draftId = useRef(null);
  const openForm = (address) => {
    original.current = precondition(address);
    defaultChosen.current = false;
    draftId.current = crypto.randomUUID();
    setEditing(address?.id || null);
    setForm(
      address
        ? fromDb(address)
        : {
            ...EMPTY,
            country: normalizeCountryCode(initialCountry),
            isDefault: !loading && !loadError && !list.length,
            label: language === 'ar' ? 'المنزل' : 'Home',
          },
    );
    setErrors({});
    setMessage('');
    setFormOpen(true);
    requestAnimationFrame(() => formRef.current?.querySelector('input')?.focus());
  };
  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
    setErrors({});
    requestAnimationFrame(() => openerRef.current?.focus());
  };
  const [list, setList] = useState([]),
    [form, setForm] = useState(EMPTY),
    [editing, setEditing] = useState(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [errors, setErrors] = useState({}),
    [message, setMessage] = useState('');
  useEffect(() => {
    if (!busy && !loading && focusAfterDelete.current) {
      focusAfterDelete.current = false;
      openerRef.current?.focus();
    }
  }, [busy, loading]);
  const updateForm = (next) => {
    setForm(next);
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => next[key] === form[key])),
    );
  };
  const load = async () => {
    readRequest.current?.abort();
    const controller = new AbortController();
    readRequest.current = controller;
    setLoading(true);
    setLoadError(false);
    try {
      const rows = await listAddresses(userId, { signal: controller.signal });
      if (controller.signal.aborted) return false;
      setList(rows);
      return true;
    } catch {
      if (!controller.signal.aborted) setLoadError(true);
      return false;
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  useEffect(() => {
    load();
    return () => readRequest.current?.abort();
  }, [userId]);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const v = validateAddress(form);
    setErrors(v.errors);
    if (!v.valid) {
      requestAnimationFrame(() =>
        formRef.current
          ?.querySelector('[aria-invalid=true], button[aria-describedby="address-country-error"]')
          ?.focus(),
      );
      return;
    }
    setBusy(true);
    try {
      // The center decides if this is the first address under the customer lock.
      // A guessed default must never displace another device's selection.
      const implicit = !editing && !defaultChosen.current;
      await saveAddress(
        userId,
        implicit ? { ...form, isDefault: false } : form,
        editing,
        draftId.current,
        implicit ? {} : original.current,
      );
      closeForm();
      await load();
      setMessage(pick({ en: 'Address saved.', ar: 'تم حفظ العنوان.' }));
    } catch (e) {
      if (e.status === 409) await load();
      if (e.savedId) setEditing(e.savedId);
      setMessage(
        e.savedId
          ? pick({
              en: 'Address saved. Try setting it as default again.',
              ar: 'حُفظ العنوان. حاول تعيينه افتراضياً مرة أخرى.',
            })
          : errorText(e, language),
      );
    } finally {
      setBusy(false);
    }
  };
  const remove = async (a) => {
    if (busy || !a) return;
    setPendingDelete(null);
    setBusy(true);
    try {
      await deleteAddress(userId, a.id, precondition(a));
      if (editing === a.id) closeForm();
      await load();
      setMessage(pick({ en: 'Address deleted.', ar: 'تم حذف العنوان.' }));
      focusAfterDelete.current = true;
    } catch (e) {
      if (e.status === 409) await load();
      setMessage(errorText(e, language));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="address-section" data-clarity-mask="true">
      <div className="address-toolbar">
        <button
          ref={openerRef}
          className="btn-secondary"
          type="button"
          aria-expanded={formOpen}
          aria-controls={formOpen ? 'account-address-editor' : undefined}
          disabled={busy}
          onClick={() => openForm(null)}
        >
          <Icon name="plus" size={18} />
          {pick({ en: 'Add address', ar: 'إضافة عنوان' })}
        </button>
      </div>
      <ClearListDialog
        open={Boolean(pendingDelete)}
        triggerRef={deleteTrigger}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => remove(pendingDelete)}
        title={pick({ en: 'Delete this address?', ar: 'حذف هذا العنوان؟' })}
        description={
          <bdi>
            {[pendingDelete?.label, pendingDelete?.address_line_1, pendingDelete?.city]
              .filter(Boolean)
              .join(' · ')}
          </bdi>
        }
        action={pick({ en: 'Delete address', ar: 'حذف العنوان' })}
      />
      {loading ? (
        <p role="status">{pick({ en: 'Loading addresses…', ar: 'جارٍ تحميل العناوين…' })}</p>
      ) : loadError ? (
        <div role="alert">
          {pick({ en: 'Could not load your addresses.', ar: 'تعذّر تحميل عناوينك.' })}{' '}
          <button className="link-btn" onClick={load}>
            {pick({ en: 'Retry', ar: 'إعادة المحاولة' })}
          </button>
        </div>
      ) : list.length === 0 ? (
        !formOpen && (
          <div className="account-empty">
            <h3>{pick({ en: 'No saved addresses', ar: 'لا توجد عناوين محفوظة' })}</h3>
          </div>
        )
      ) : (
        <div className="address-grid">
          {list.map((a) => (
            <article key={a.id} className="address-card">
              <div>
                <strong>
                  <bdi>{a.label}</bdi>
                  {a.is_default ? ` · ${pick({ en: 'Default', ar: 'افتراضي' })}` : ''}
                </strong>
                <p>
                  <bdi>
                    {a.first_name} {a.last_name}
                  </bdi>
                  <br />
                  <bdi>{a.address_line_1}</bdi>
                  {a.address_line_2 ? (
                    <>
                      <br />
                      <bdi>{a.address_line_2}</bdi>
                    </>
                  ) : null}
                  <br />
                  {[a.city, a.region, a.postal_code]
                    .filter(Boolean)
                    .join(language === 'ar' ? '، ' : ', ')}
                  <br />
                  {getCountryName(a.country, language)}
                </p>
              </div>
              <div className="address-actions">
                <button type="button" disabled={busy} onClick={() => openForm(a)}>
                  {pick({ en: 'Edit', ar: 'تعديل' })}
                </button>
                {!a.is_default && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        setList(await setDefaultAddress(userId, a.id, precondition(a)));
                        setMessage(
                          pick({
                            en: 'Default address updated.',
                            ar: 'تم تحديث العنوان الافتراضي.',
                          }),
                        );
                      } catch (e) {
                        if (e.status === 409) await load();
                        setMessage(errorText(e, language));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {pick({ en: 'Set default', ar: 'تعيين افتراضي' })}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  aria-haspopup="dialog"
                  onClick={(event) => {
                    deleteTrigger.current = event.currentTarget;
                    setPendingDelete(a);
                  }}
                >
                  {pick({ en: 'Delete', ar: 'حذف' })}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {formOpen && (
        <form
          id="account-address-editor"
          ref={formRef}
          className="account-form address-form"
          onSubmit={submit}
          noValidate
        >
          <h3 className={editing ? undefined : 'sr-only'}>
            {editing
              ? pick({ en: 'Edit address', ar: 'تعديل العنوان' })
              : pick({ en: 'Add address', ar: 'إضافة عنوان' })}
          </h3>
          <div className="form-grid">
            <Field
              name="label"
              label={pick({ en: 'Label', ar: 'اسم العنوان' })}
              value={form.label}
              set={updateForm}
              form={form}
              auto="off"
            />
            <Field
              name="firstName"
              label={pick({ en: 'First name', ar: 'الاسم الأول' })}
              value={form.firstName}
              set={updateForm}
              form={form}
              error={errors.firstName}
              auto="shipping given-name"
            />
            <Field
              name="lastName"
              label={pick({ en: 'Last name', ar: 'اسم العائلة' })}
              value={form.lastName}
              set={updateForm}
              form={form}
              error={errors.lastName}
              auto="shipping family-name"
            />
            <Field
              name="company"
              label={pick({ en: 'Company (optional)', ar: 'الشركة (اختياري)' })}
              value={form.company}
              set={updateForm}
              form={form}
              auto="shipping organization"
            />
            <div className="address-country-field">
              <label htmlFor="address-country">{pick({ en: 'Country', ar: 'الدولة' })}</label>
              <CountrySelect
                id="address-country"
                value={form.country}
                onChange={(country) => {
                  const requirements = getAddressRequirements(country);
                  updateForm({
                    ...form,
                    country,
                    postalCode: requirements?.postalCodeRequired ? form.postalCode : '',
                  });
                }}
                required
                aria-describedby={errors.country ? 'address-country-error' : undefined}
              />
              {errors.country && (
                <span id="address-country-error" className="field-error" role="alert">
                  {pick({ en: 'Select a valid country.', ar: 'اختر دولة صالحة.' })}
                </span>
              )}
            </div>
            <Field
              name="addressLine1"
              label={pick({ en: 'Address line 1', ar: 'الشارع ورقم المبنى' })}
              value={form.addressLine1}
              set={updateForm}
              form={form}
              error={errors.addressLine1}
              auto="shipping address-line1"
            />
            <Field
              name="addressLine2"
              label={pick({ en: 'Address line 2 (optional)', ar: 'تفاصيل العنوان (اختياري)' })}
              value={form.addressLine2}
              set={updateForm}
              form={form}
              auto="shipping address-line2"
            />
            <Field
              name="city"
              label={pick({ en: 'City', ar: 'المدينة' })}
              value={form.city}
              set={updateForm}
              form={form}
              error={errors.city}
              auto="shipping address-level2"
            />
            {((form.country && form.country !== 'LY') || form.region) && (
              <Field
                name="region"
                label={pick({ en: 'State / region', ar: 'الولاية / المنطقة' })}
                value={form.region}
                set={updateForm}
                form={form}
                error={errors.region}
                auto="shipping address-level1"
              />
            )}
            {((form.country && form.country !== 'LY') || form.postalCode) && (
              <Field
                name="postalCode"
                label={pick({ en: 'Postal code', ar: 'الرمز البريدي' })}
                value={form.postalCode}
                set={updateForm}
                form={form}
                error={errors.postalCode}
                auto="shipping postal-code"
                inputMode="text"
              />
            )}

            <Field
              name="phone"
              label={pick({ en: 'Delivery phone (optional)', ar: 'هاتف التوصيل (اختياري)' })}
              value={form.phone}
              set={updateForm}
              form={form}
              auto="shipping tel"
              inputMode="tel"
            />
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => {
                defaultChosen.current = true;
                if (!editing) original.current = precondition(null);
                setForm({ ...form, isDefault: e.target.checked });
              }}
            />
            {pick({ en: 'Make this my default address', ar: 'اجعل هذا عنواني الافتراضي' })}
          </label>
          <div className="form-actions">
            <button className="btn-primary" disabled={busy}>
              {busy
                ? pick({ en: 'Saving…', ar: 'جارٍ الحفظ…' })
                : pick({ en: 'Save address', ar: 'حفظ العنوان' })}
            </button>
            {formOpen && (
              <button type="button" className="btn-secondary" disabled={busy} onClick={closeForm}>
                {pick({ en: 'Cancel', ar: 'إلغاء' })}
              </button>
            )}
          </div>
        </form>
      )}
      {message && (
        <p role="status" aria-live="polite">
          {message}
        </p>
      )}
    </section>
  );
}

/**
 * @param {{
 *   name: Exclude<keyof typeof EMPTY, 'country' | 'isDefault'>,
 *   label: string,
 *   value: string,
 *   form: typeof EMPTY,
 *   set: (next: typeof EMPTY) => void,
 *   auto: string,
 *   error?: 'required' | 'invalid',
 *   inputMode?: 'text' | 'tel',
 *   maxLength?: number
 * }} props
 */
function Field({ name, label, value, set, form, error, auto, inputMode, maxLength }) {
  const { pick } = useLanguage();
  const id = `address-${name}`;
  return (
    <label htmlFor={id}>
      {label}
      <input
        id={id}
        name={name}
        value={value}
        onChange={(e) => set({ ...form, [name]: e.target.value })}
        autoComplete={auto}
        dir={name === 'phone' || name === 'postalCode' ? 'ltr' : 'auto'}
        inputMode={inputMode}
        maxLength={maxLength || 180}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <span id={`${id}-error`} className="field-error" role="alert">
          {error === 'required'
            ? pick({ en: 'Required', ar: 'هذا الحقل مطلوب' })
            : pick({ en: 'Check this value.', ar: 'راجع القيمة المدخلة.' })}
        </span>
      )}
    </label>
  );
}
