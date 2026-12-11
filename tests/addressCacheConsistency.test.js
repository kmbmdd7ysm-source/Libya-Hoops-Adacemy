import { beforeEach, describe, expect, it, vi } from 'vitest';
const { customerRequest } = vi.hoisted(() => ({ customerRequest: vi.fn() }));
vi.mock('../src/services/customer', () => ({ customerRequest }));
import { listAddresses } from '../src/services/account/addressService';
beforeEach(() => {
  customerRequest.mockReset();
  localStorage.setItem('lha-addresses-v2:u', JSON.stringify([{ id: 'stale' }]));
});
describe('central address authority', () => {
  it('honors an empty central address book', async () => {
    customerRequest.mockResolvedValue([]);
    await expect(listAddresses('u')).resolves.toEqual([]);
  });
  it('surfaces an access failure even when old device data exists', async () => {
    customerRequest.mockRejectedValue(new Error('denied'));
    await expect(listAddresses('u')).rejects.toThrow('denied');
  });
});
