import { useCallback, useRef, useSyncExternalStore, type SetStateAction } from 'react';

/**
 * Key-value state owned by the workspace provider. It survives switching between the
 * workspace steps (상품 준비 / 라벨 인쇄 / 템플릿 관리), which unmount each other's components,
 * and is discarded when the user leaves the workspace, as a page reload did before.
 */
export class PersistentStore {
  private values = new Map<string, unknown>();
  private listeners = new Map<string, Set<() => void>>();

  has(key: string) { return this.values.has(key); }
  get<T>(key: string): T { return this.values.get(key) as T; }

  set<T>(key: string, value: T) {
    if (Object.is(this.values.get(key), value)) return;
    this.values.set(key, value);
    this.listeners.get(key)?.forEach(listener => listener());
  }

  subscribe(key: string, listener: () => void) {
    let set = this.listeners.get(key);
    if (!set) this.listeners.set(key, set = new Set());
    set.add(listener);
    return () => { set.delete(listener); };
  }
}

/** Like useState, but the value lives in `store` under `key`. */
export function usePersistentStoreState<T>(store: PersistentStore, key: string, initial: T | (() => T)) {
  const initialRef = useRef(initial);
  if (!store.has(key)) {
    const value = initialRef.current;
    store.set(key, typeof value === 'function' ? (value as () => T)() : value);
  }
  const value = useSyncExternalStore(
    useCallback(listener => store.subscribe(key, listener), [store, key]),
    () => store.get<T>(key),
  );
  const setValue = useCallback((next: SetStateAction<T>) => {
    const previous = store.get<T>(key);
    store.set(key, typeof next === 'function' ? (next as (value: T) => T)(previous) : next);
  }, [store, key]);
  return [value, setValue] as const;
}
