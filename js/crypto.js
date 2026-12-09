// Déchiffre data/*.enc.json (format écrit par scripts/chiffre.py : PBKDF2-SHA256 + AES-GCM).
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function dechiffre(env, code) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
  const cle = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: b64(env.sel), iterations: env.iter, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(env.iv) }, cle, b64(env.ct));
  return JSON.parse(new TextDecoder().decode(clair));
}
