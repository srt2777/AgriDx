import type { MemoryDevice, MemoryOverview, MemorySession, SessionDetail } from '../../../shared/memory';
import { isRecord } from '../../lib/is-record';

function validDevice(value: unknown): value is MemoryDevice {
  return isRecord(value) && typeof value.id === 'string' && !!value.id &&
    ['name', 'machineType', 'brand', 'model', 'notes', 'updatedAt'].every(key => typeof value[key] === 'string') &&
    (value.hours === null || (typeof value.hours === 'number' && Number.isFinite(value.hours)));
}

function validSession(value: unknown): value is MemorySession {
  return isRecord(value) && typeof value.id === 'string' && !!value.id &&
    ['deviceId', 'title', 'summary', 'progress', 'updatedAt'].every(key => typeof value[key] === 'string') &&
    typeof value.revision === 'number' && Number.isSafeInteger(value.revision) && value.revision >= 0;
}

// A successful proxy response may contain an unrelated JSON payload. Reject
// it before touching the UI, the saved session ID or an unsynced draft.
export function readMemoryOverview(value: unknown): MemoryOverview {
  if (!isRecord(value) || !Array.isArray(value.devices) || !value.devices.every(validDevice) ||
      !Array.isArray(value.sessions) || !value.sessions.every(validSession)) throw new Error('Invalid memory overview');
  const devices = new Set(value.devices.map(item => item.id));
  if (devices.size !== value.devices.length || new Set(value.sessions.map(item => item.id)).size !== value.sessions.length ||
      value.sessions.some(session => !devices.has(session.deviceId))) throw new Error('Inconsistent memory overview');
  return { devices: value.devices, sessions: value.sessions };
}

export function readSessionDetail(value: unknown, id: string, deviceId?: string): SessionDetail {
  if (!isRecord(value) || !validSession(value) || value.id !== id ||
      !validDevice(value.device) || value.device.id !== value.deviceId || (deviceId && value.deviceId !== deviceId) ||
      !Array.isArray(value.messages) || !value.messages.every(item =>
        isRecord(item) && (item.role === 'user' || item.role === 'assistant') &&
        typeof item.id === 'string' && typeof item.content === 'string' && typeof item.createdAt === 'string')) {
    throw new Error('Invalid diagnostic session');
  }
  return { ...value, device: value.device, messages: value.messages };
}
