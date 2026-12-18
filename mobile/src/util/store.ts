import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

/** Minimal immutable store. State objects are replaced, never mutated, so snapshots stay stable. */
export interface Store<T> {
  get(): T;
  set(patch: Partial<T> | ((s: T) => Partial<T>)): void;
  replace(next: T): void;
  subscribe(l: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  return {
    get: () => state,
    set(patch) {
      const p = typeof patch === "function" ? patch(state) : patch;
      state = { ...state, ...p };
      notify();
    },
    replace(next) {
      state = next;
      notify();
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export function useStore<T extends object>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/**
 * Load saved state into a store on startup and save it (debounced) on every change.
 * Unknown or corrupt saved data is ignored so a bad write can never prevent the app from starting.
 */
export async function persistStore<T extends object>(store: Store<T>, key: string, validate?: (raw: unknown) => Partial<T> | undefined): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      const ok = validate ? validate(parsed) : (parsed as Partial<T>);
      if (ok && typeof ok === "object") store.set(ok);
    }
  } catch {
    // corrupt data: fall back to defaults
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  store.subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      AsyncStorage.setItem(key, JSON.stringify(store.get())).catch(() => undefined);
    }, 400);
  });
}
