/** Test-only stand-in for 'expo': no native modules exist in Node. */
export function requireOptionalNativeModule<T>(_name: string): T | null {
  return null;
}
