// Content hashing for duplicate detection. Uses the Web Crypto API, which is available in
// every supported browser and in Node 20+, so no dependency is needed.

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
