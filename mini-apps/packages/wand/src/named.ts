export function named<Key extends string, T>(key: Key, value: T) {
  return { [key]: value } as Record<Key, T>;
}

// Leave room for "open_" in a 64-character profile key.
export const featureKey = /^[a-z][a-z0-9_-]{0,58}$/;

/** Shared by the schema, server bindings and built-in views. */
export function toolNames<Name extends string>(name: Name) {
  return {
    open: `open_${name}`,
    read: `read_${name}`,
    load: `load_${name}`,
    select: `select_${name}`,
    save: `save_${name}`,
  } as const;
}
