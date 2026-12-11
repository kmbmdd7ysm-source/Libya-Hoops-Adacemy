import { beforeEach, describe, expect, it, vi } from 'vitest';

const { customerRequest } = vi.hoisted(() => ({ customerRequest: vi.fn() }));
vi.mock('../src/services/customer', () => ({ customerRequest }));
import {
  deleteAddress,
  listAddresses,
  normalizeAddress,
  saveAddress,
  setDefaultAddress,
  validateAddress,
} from '../src/services/account/addressService';

const validAddress = {
  firstName: ' A ',
  lastName: 'B',
  addressLine1: '1 Main St',
  city: 'New York',
  region: 'NY',
  postalCode: '10001',
  country: 'us',
};

describe('address service', () => {
  beforeEach(() => {
    customerRequest.mockReset();
  });

  it('normalizes whitespace, Unicode, unsafe brackets, optional fields and lengths', () => {
    const value = normalizeAddress({
      label: '  منزل <رئيسي>  ',
      firstName: ` أحمد ${'x'.repeat(90)} `,
      lastName: ' التركي ',
      company: '   ',
      addressLine1: ' شارع   النصر ',
      addressLine2: '',
      city: ' طرابلس ',
      region: '',
      postalCode: '',
      country: 'ly',
      phone: '',
      isDefault: 1,
    });
    expect(value.label).toBe('منزل رئيسي');
    expect(value.first_name.length).toBe(80);
    expect(value.address_line_1).toBe('شارع النصر');
    expect(value.company).toBeNull();
    expect(value.address_line_2).toBeNull();
    expect(value.phone).toBeNull();
    expect(value.country).toBe('LY');
    expect(value.is_default).toBe(true);
  });

  it('validates required, country, region, postal and country-specific postal formats', () => {
    const empty = validateAddress({});
    expect(empty.valid).toBe(false);
    expect(empty.errors).toMatchObject({
      firstName: 'required',
      lastName: 'required',
      addressLine1: 'required',
      city: 'required',
    });
    expect(validateAddress({ ...validAddress, region: '' }).errors.region).toBe('required');
    expect(validateAddress({ ...validAddress, postalCode: '' }).errors.postalCode).toBe('required');
    expect(validateAddress({ ...validAddress, postalCode: 'bad' }).errors.postalCode).toBe(
      'invalid',
    );
    expect(
      validateAddress({ ...validAddress, country: 'CA', region: 'ON', postalCode: 'bad' }).errors
        .postalCode,
    ).toBe('invalid');
    expect(
      validateAddress({ ...validAddress, country: 'CA', region: 'ON', postalCode: 'K1A 0B1' })
        .valid,
    ).toBe(true);
    expect(
      validateAddress({ ...validAddress, country: 'LY', region: '', postalCode: '' }).valid,
    ).toBe(true);
  });

  it('uses the signed-in scope and supports abortable reads', async () => {
    const signal = new AbortController().signal;
    customerRequest.mockResolvedValue([
      { id: 'a', is_default: false },
      { id: 'b', is_default: true },
    ]);
    expect((await listAddresses('u', { signal }))[0].id).toBe('b');
    expect(customerRequest).toHaveBeenCalledWith('addresses', { userId: 'u', signal });
    await expect(listAddresses(null)).resolves.toEqual([]);
  });
  it('validates before submitting and keeps the draft identity across retries', async () => {
    await expect(saveAddress('u', {})).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(customerRequest).not.toHaveBeenCalled();
    customerRequest.mockResolvedValue({ id: 'one', ...normalizeAddress(validAddress) });
    await saveAddress('u', validAddress, null, 'one');
    expect(customerRequest).toHaveBeenLastCalledWith('addresses', {
      userId: 'u',
      body: { op: 'save', id: 'one', create: true, value: normalizeAddress(validAddress) },
    });
    await saveAddress('u', validAddress, 'one');
    expect(customerRequest.mock.lastCall[1].body.create).toBe(false);
  });
  it('sends default and delete as scoped single operations', async () => {
    customerRequest
      .mockResolvedValueOnce([{ id: 'a', is_default: true }])
      .mockResolvedValueOnce([]);
    await setDefaultAddress('u', 'a');
    expect(customerRequest.mock.lastCall[1]).toEqual({
      userId: 'u',
      body: { op: 'default', id: 'a' },
    });
    await deleteAddress('u', 'a');
    expect(customerRequest.mock.lastCall[1]).toEqual({
      userId: 'u',
      body: { op: 'delete', id: 'a' },
    });
  });
  it('propagates denial, abort and network failures across reads and writes', async () => {
    for (const error of [
      new Error('denied'),
      new TypeError('network'),
      new DOMException('Aborted', 'AbortError'),
    ]) {
      customerRequest.mockRejectedValue(error);
      for (const pending of [
        () => listAddresses('u'),
        () => saveAddress('u', validAddress),
        () => deleteAddress('u', 'a'),
        () => setDefaultAddress('u', 'a'),
      ])
        await expect(pending()).rejects.toBe(error);
    }
  });
});
