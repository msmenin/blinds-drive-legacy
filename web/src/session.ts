import { DeviceConnection, knownDevices, LogEntry, pickDevice, WrongPasswordError } from './ble/connection';
import { findDevice, removeDevice, SavedDevice, upsertDevice } from './store';
import { promptDialog } from './ui/dom';

/** The one live connection (the app controls one blind at a time). */
let current: DeviceConnection | null = null;
let currentSavedId: string | null = null;
const logBuffer: LogEntry[] = [];
const logListeners = new Set<(e: LogEntry) => void>();

export function getConnection(savedId?: string): DeviceConnection | null {
  if (!current || !current.connected) return null;
  if (savedId && savedId !== currentSavedId) return null;
  return current;
}

export function getLog(): LogEntry[] {
  return logBuffer;
}

export function onLog(fn: (e: LogEntry) => void): () => void {
  logListeners.add(fn);
  return () => logListeners.delete(fn);
}

function pushLog(e: LogEntry) {
  logBuffer.push(e);
  if (logBuffer.length > 300) logBuffer.shift();
  logListeners.forEach((fn) => fn(e));
}

async function askPassword(message?: string): Promise<number | null> {
  const v = await promptDialog({
    title: 'Blind password',
    message: message ?? 'Enter the numeric password set on this blind (up to 4 digits).',
    label: 'Password',
    inputmode: 'numeric',
    pattern: '[0-9]{1,4}',
    maxlength: 4,
    confirm: 'Connect',
  });
  return v === null ? null : Number(v);
}

async function openConnection(device: BluetoothDevice): Promise<DeviceConnection> {
  let conn = current;
  if (!conn || conn.device !== device) {
    current?.dispose();
    conn = new DeviceConnection(device);
    conn.on('log', pushLog);
    current = conn;
  }
  if (!conn.connected) await conn.connect();
  return conn;
}

/** Log in, asking for the password until it works or the user cancels. */
async function loginLoop(conn: DeviceConnection, initial: number | null): Promise<number | null> {
  let pw = initial ?? (await askPassword());
  let message: string | undefined;
  while (pw !== null) {
    try {
      await conn.login(pw);
      return pw;
    } catch (e) {
      if (!(e instanceof WrongPasswordError)) throw e;
      message = 'That password was not accepted. Try again.';
      pw = await askPassword(message);
    }
  }
  return null;
}

/** Log in and store the blind. A known blind keeps its label, and its saved password is tried first. */
async function loginAndSave(device: BluetoothDevice, existing?: SavedDevice): Promise<SavedDevice | null> {
  const conn = await openConnection(device);
  const pw = await loginLoop(conn, existing?.password ?? null);
  if (pw === null) {
    conn.disconnect();
    return null;
  }
  const name = existing?.name || device.name || 'Blind';
  const saved: SavedDevice = {
    // device.id can differ across browsers; keep the record keyed to what this browser reports.
    id: device.id,
    name,
    label: existing?.label ?? name,
    password: pw,
    lastSeen: Date.now(),
    settings: conn.state.settings,
  };
  if (existing && existing.id !== saved.id) removeDevice(existing.id);
  upsertDevice(saved);
  currentSavedId = saved.id;
  return saved;
}

/** "Add a blind": open the picker for any blind, log in, save it. */
export async function addDevice(): Promise<SavedDevice | null> {
  const device = await pickDevice();
  return loginAndSave(device, findDevice(device.id, device.name));
}

/** Blinds whose last reconnect failed: their next tap opens the same unfiltered picker as "Add a blind". */
const needsPicker = new Set<string>();

/** Reconnect to a saved blind. Must be called from a tap (the picker needs a user gesture). */
export async function connectSaved(saved: SavedDevice): Promise<DeviceConnection | null> {
  const live = getConnection(saved.id);
  if (live) return live;

  const viaPicker = needsPicker.has(saved.id);
  let step = 'finding the blind';
  try {
    let device = viaPicker ? undefined : (await knownDevices()).find((d) => d.id === saved.id);
    if (!device) {
      step = 'opening the picker';
      device = await pickDevice(viaPicker ? undefined : saved.name || undefined);
    }
    step = 'connecting';
    // The open picker can return a different blind: never apply this one's record to it.
    const same = device.id === saved.id || (!!saved.name && device.name === saved.name);
    const result = await loginAndSave(device, same ? saved : findDevice(device.id, device.name));
    needsPicker.delete(saved.id);
    return result && current;
  } catch (e) {
    const detail = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    pushLog({ at: new Date(), dir: 'error', text: `Reconnect failed while ${step}: ${detail}` });
    if (viaPicker) throw e;
    needsPicker.add(saved.id);
    // No automatic retry: the picker needs a fresh tap, and the user may simply have cancelled.
    throw new Error(`Couldn’t reconnect. Tap ${saved.label} again and choose it from the list.`);
  }
}

export function currentSavedDeviceId(): string | null {
  return current?.connected ? currentSavedId : null;
}

export function disconnectCurrent(): void {
  current?.disconnect();
}
