import { useEffect, useMemo, useState } from 'react';
import { StreamMagicClient, type ConnectionStatus, type DeviceState } from '@streamsorcerer/smoip-client';
import { makeTransport } from './transport';

export function useDevice(host: string | null) {
  const client = useMemo(
    () => (host ? new StreamMagicClient({ transportFactory: () => makeTransport(host) }) : null),
    [host],
  );
  const [state, setState] = useState<DeviceState>({ sources: [] });
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    const off = client.subscribe((s, st) => { setState(s); setStatus(st); });
    setError(null);
    client.connect().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { off(); client.disconnect(); };
  }, [client]);

  return { client, state, status, error };
}

/** Re-render once a second while playing, for the progress bar. */
export function useTick(active: boolean) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => set((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
}

/** Wrap a command so failures show as a toast instead of an unhandled rejection. */
export function useRunner() {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);
  const run = (p: Promise<unknown> | undefined) => { p?.catch((e) => setToast(e instanceof Error ? e.message : String(e))); };
  return { run, toast };
}
