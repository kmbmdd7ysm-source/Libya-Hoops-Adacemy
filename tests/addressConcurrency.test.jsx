import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../src/context/LanguageContext';
import AddressesSection from '../src/components/account/AddressesSection';
import { customerRequest } from '../src/services/customer';

vi.mock('../src/services/customer', () => ({ customerRequest: vi.fn() }));
vi.mock('../src/components/common/CountrySelect', () => ({ default: () => null }));
const row = {
  label: 'Home',
  id: 'first',
  is_default: true,
  first_name: 'One',
  last_name: 'Buyer',
  city: 'Tripoli',
  country: 'LY',
  address_line_1: 'Street',
  updated_at: '2026-12-10T10:00:00.000Z',
};
const view = () =>
  render(
    <LanguageProvider>
      <AddressesSection initialCountry="LY" userId="buyer" language="en" pick={(v) => v.en} />
    </LanguageProvider>,
  );
beforeEach(() => {
  customerRequest.mockReset();
});
afterEach(() => vi.restoreAllMocks());
it('does not displace an existing default when creating before the first load finishes', async () => {
  const gate = Promise.withResolvers();
  customerRequest
    .mockReturnValueOnce(gate.promise)
    .mockImplementation(async (_key, { body }) => (body ? { ...body.value, id: body.id } : [row]));
  const ui = view();
  fireEvent.click(ui.getByText('Add address'));
  expect(ui.container.querySelector('.address-form input[type=checkbox]')).not.toBeChecked();
  for (const name of ['firstName', 'lastName', 'addressLine1', 'city'])
    fireEvent.change(ui.container.querySelector('#address-' + name), {
      target: { value: 'Sample' },
    });
  fireEvent.submit(ui.container.querySelector('.address-form'));
  await ui.findByText('Address saved.');
  expect(customerRequest.mock.calls[1][1].body.value.is_default).toBe(false);
  const original = customerRequest.mock.calls[0][1].signal;
  expect(original.aborted).toBe(true);
  await act(async () => gate.resolve([]));
  expect(ui.container.querySelector('.address-card')).toHaveTextContent('Street');
});
it('binds edits to the displayed revision and reloads after a conflict', async () => {
  customerRequest
    .mockResolvedValueOnce([row])
    .mockRejectedValueOnce(Object.assign(Error('stale'), { status: 409 }))
    .mockResolvedValueOnce([{ ...row, city: 'Benghazi' }]);
  const ui = view();
  fireEvent.click(await ui.findByText('Edit'));
  fireEvent.change(ui.container.querySelector('#address-city'), { target: { value: 'Other' } });
  fireEvent.submit(ui.container.querySelector('.address-form'));
  await waitFor(() =>
    expect(ui.container.querySelector('.address-card')).toHaveTextContent('Benghazi'),
  );
  expect(customerRequest.mock.calls[1][1].body).toMatchObject({
    expectedUpdatedAt: row.updated_at,
    expectedDefaultId: row.id,
    create: false,
    value: { city: 'Other' },
  });
  expect(ui.container.querySelector('#address-city')).toHaveValue('Other');
});
