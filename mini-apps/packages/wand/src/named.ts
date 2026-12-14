export function named<Key extends string, T>(key: Key, value: T) {
  return { [key]: value } as Record<Key, T>;
}
