export interface TokenStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export function createMemoryTokenStore(seed?: Record<string, string>): TokenStore {
  const memory = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    async get(key) {
      return memory.has(key) ? (memory.get(key) as string) : null;
    },
    async set(key, value) {
      memory.set(key, value);
    },
    async remove(key) {
      memory.delete(key);
    },
  };
}

export type SecureStoreAdapter = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

/** Prefers the platform secure store and falls back to memory if it is unavailable (web, tests). */
export function createSecureTokenStore(adapter: SecureStoreAdapter): TokenStore {
  const memory = createMemoryTokenStore();
  return {
    async get(key) {
      try {
        return await adapter.getItemAsync(key);
      } catch {
        return memory.get(key);
      }
    },
    async set(key, value) {
      try {
        await adapter.setItemAsync(key, value);
      } catch {
        await memory.set(key, value);
      }
    },
    async remove(key) {
      try {
        await adapter.deleteItemAsync(key);
      } catch {
        await memory.remove(key);
      }
    },
  };
}
