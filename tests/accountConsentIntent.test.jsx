import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../src/context/LanguageContext';
import AccountPage from '../src/pages/AccountPage';
import { upsertProfile } from '../src/services/sync/cloudState';

const { auth, data, image } = vi.hoisted(() => ({
  auth: {
    user: { id: 'owner', email: 'demo@example.test', user_metadata: {} },
    applyProfileReceipt: vi.fn(),
    updateMetadata: vi.fn(),
  },
  data: { profile: {}, saveProfile: vi.fn(), retrySync: vi.fn() },
  image: 'data:image/png;base64,AAAA',
}));
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../src/context/UserDataContext', () => ({ useUserData: () => data }));
vi.mock('../src/context/CartContext', () => ({ useCart: () => ({}) }));
vi.mock('../src/context/CompareContext', () => ({ useCompare: () => ({}) }));
vi.mock('../src/context/CommerceContext', () => ({ useCommerce: () => ({}) }));
vi.mock('../src/components/common/CurrencySelector', () => ({ default: () => null }));
vi.mock('../src/components/common/Seo', () => ({ default: () => null }));
vi.mock('../src/hooks/useOrderHistory', () => ({ useOrderHistory: () => [{}] }));
vi.mock('../src/utils/profileImage', async (load) => ({
  ...(await load()),
  validateProfileImage: async () => ({ valid: true }),
  createProfileImageDataUrl: async () => image,
}));
function account(section = 'profile') {
  return render(
    <MemoryRouter initialEntries={['/account?section=' + section]}>
      <LanguageProvider>
        <AccountPage />
      </LanguageProvider>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  localStorage.clear();
  data.profile = {
    first_name: 'Original',
    marketing_consent: true,
    marketing_version: 'b'.repeat(64),
    avatar_url: image,
  };
  data.retrySync.mockResolvedValue(undefined);
  data.saveProfile.mockImplementation((patch) => upsertProfile('owner', patch));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_path, options) => Response.json(JSON.parse(options.body))),
  );
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it.each(['add', 'remove', 'name'])(
  'submits only the requested field once on %s while marketing changed elsewhere',
  async (operation) => {
    const ui = account();
    if (operation === 'add') {
      fireEvent.change(ui.container.querySelector('input[type=file]'), {
        target: { files: [new File(['avatar'], 'profile.png', { type: 'image/png' })] },
      });
    } else if (operation === 'remove') {
      fireEvent.click(ui.getByRole('button', { name: 'Remove profile photo' }));
    } else {
      fireEvent.change(ui.getByLabelText('First name'), { target: { value: 'Revised' } });
      fireEvent.submit(ui.container.querySelector('.account-form'));
    }
    await waitFor(() => expect(auth.applyProfileReceipt).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledOnce();
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual(
      operation === 'name'
        ? { first_name: 'Revised' }
        : { avatar_url: operation === 'add' ? image : null },
    );
    expect(auth.updateMetadata).not.toHaveBeenCalled();
  },
);
it('binds a deliberate choice to the originally visible version and re-reads on a conflict', async () => {
  const ui = account('preferences');
  const checkbox = ui.container.querySelector('.account-form input[type=checkbox]');
  const initial = data.profile.marketing_version;
  fireEvent.click(checkbox);
  data.profile = { ...data.profile, marketing_version: 'c'.repeat(64) };
  fetch.mockResolvedValueOnce(Response.json({ error: 'Record changed' }, { status: 409 }));
  await act(async () => fireEvent.submit(ui.container.querySelector('.account-form')));
  expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual({
    marketing_consent: false,
    marketing_version: initial,
  });
  expect(data.retrySync).toHaveBeenCalledOnce();
  expect(auth.applyProfileReceipt).not.toHaveBeenCalled();
});
it('does not send an unversioned opt-in when the initial profile has not loaded', async () => {
  data.profile = {};
  const ui = account('preferences');
  fireEvent.click(ui.container.querySelector('.account-form input[type=checkbox]'));
  await act(async () => fireEvent.submit(ui.container.querySelector('.account-form')));
  expect(fetch).not.toHaveBeenCalled();
  expect(data.retrySync).toHaveBeenCalledOnce();
});
it.each(['saved', 'conflict'])(
  'preserves the visible newsletter version when an unrelated size save finishes with %s',
  async (outcome) => {
    data.profile.marketing_consent = false;
    const ui = account('preferences');
    const form = ui.container.querySelector('.account-form');
    const original = data.profile.marketing_version;
    const gate = Promise.withResolvers();
    data.saveProfile.mockReturnValueOnce(gate.promise);
    fireEvent.change(ui.getByLabelText('Preferred size'), { target: { value: 'M' } });
    fireEvent.submit(form);
    expect(data.saveProfile).toHaveBeenCalledWith({ preferredSize: 'M' });
    fireEvent.click(form.querySelector('input[type=checkbox]'));
    const other = {
      preferred_size: 'M',
      marketing_consent: false,
      marketing_version: 'c'.repeat(64),
    };
    await act(async () => {
      if (outcome === 'saved') gate.resolve(other);
      else gate.reject(Object.assign(new Error('Changed'), { status: 409 }));
    });
    await act(async () => fireEvent.submit(form));
    expect(data.saveProfile.mock.lastCall[0]).toMatchObject({
      marketingConsent: true,
      marketing_version: original,
    });
  },
);
