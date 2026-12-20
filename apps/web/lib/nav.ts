/** Only paths on this site, so a crafted link cannot send someone elsewhere after they sign in. */
export const safeNext = (n?: string | null) => (n && /^\/(?![/\\])/.test(n) ? n : "/app");
