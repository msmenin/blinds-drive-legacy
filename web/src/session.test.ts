import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDevice } from './ble/mock';
import type { SavedDevice } from './store';

const pickDevice = vi.fn<(name?: string) => Promise<BluetoothDevice>>();
const knownDevices = vi.fn<() => Promise<BluetoothDevice[]>>();
const promptDialog = vi.fn<() => Promise<string | null>>();

vi.mock('./ble/connection', async (orig) => ({
  ...(await orig<typeof import('./ble/connection')>()),
  pickDevice,
  knownDevices,
}));
vi.mock('./ui/dom', () => ({ promptDialog }));

const KEY = 'blinds.devices.v1';
const saved: SavedDevice = { id: 'demo-device', name: 'Bedroom', label: 'My bedroom', password: 1234, lastSeen: 0 };
const stored = () => JSON.parse(localStorage.getItem(KEY)!) as SavedDevice[];

/** A remembered device whose connection fails the way Bluefy reports it: a bare number. */
function staleDevice(): BluetoothDevice {
  const d = createMockDevice('Bedroom');
  Object.assign(d.gatt!, { connect: () => Promise.reject(2) });
  return d;
}

let session: typeof import('./session');

beforeEach(async () => {
  const data = new Map<string, string>([[KEY, JSON.stringify([saved])]]);
  vi.stubGlobal('location', { search: '' });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  });
  vi.resetModules();
  vi.resetAllMocks();
  knownDevices.mockResolvedValue([]);
  promptDialog.mockResolvedValue(null);
  session = await import('./session');
});

describe('reconnecting to a saved blind', () => {
  it('"Add a blind" reuses the saved PIN and label', async () => {
    pickDevice.mockResolvedValue(createMockDevice('Bedroom'));
    expect(await session.addDevice()).toMatchObject({ label: 'My bedroom', password: 1234 });
    expect(promptDialog).not.toHaveBeenCalled();
  });

  it('still asks for the PIN of a new blind', async () => {
    localStorage.setItem(KEY, '[]');
    pickDevice.mockResolvedValue(createMockDevice('Bedroom'));
    promptDialog.mockResolvedValue('1234');
    expect(await session.addDevice()).toMatchObject({ password: 1234 });
    expect(promptDialog).toHaveBeenCalledTimes(1);
  });

  it('after a failed quick reconnect, the next tap uses the open picker and the saved PIN', async () => {
    knownDevices.mockResolvedValue([staleDevice()]);
    await expect(session.connectSaved(saved)).rejects.toThrow(/tap .* again/i);
    expect(session.getLog().slice(-1)[0]).toMatchObject({ dir: 'error', text: expect.stringContaining('2') });

    pickDevice.mockResolvedValue(createMockDevice('Bedroom'));
    expect(await session.connectSaved(saved)).not.toBeNull();
    expect(pickDevice).toHaveBeenCalledWith(undefined);
    expect(promptDialog).not.toHaveBeenCalled();
  });

  it('does not overwrite the saved blind when a different one is picked', async () => {
    pickDevice.mockRejectedValueOnce(2);
    await expect(session.connectSaved(saved)).rejects.toThrow();
    const other = Object.assign(createMockDevice('Kitchen'), { id: 'other' });
    pickDevice.mockResolvedValue(other);
    promptDialog.mockResolvedValue('1234');
    await session.connectSaved(saved);
    expect(promptDialog).toHaveBeenCalledTimes(1);
    expect(stored().map((d) => d.label).sort()).toEqual(['Kitchen', 'My bedroom']);
  });
});
