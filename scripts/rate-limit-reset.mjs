// Les clés du limiteur sont hachées (src/lib/rate-limit.ts) : seul le nom de la
// limite reste lisible, sous la forme « rate-limit:<nom>:<HMAC> ». Une adresse IP
// ou un e-mail ne se retrouve donc plus dans la clé. Les contrôles locaux remettent
// à zéro des limites entières, par préfixe, sur leur base locale ou de CI.
export const TEST_RATE_LIMITS = [
  "login-ip",
  "login-account",
  "preflight-ip",
  "preflight-account",
  "availability-check",
  "booking",
  "coupon",
  "register",
  "verify-email",
  "resend-verification",
  "resend-verification-address",
  "resend-verification-ip",
  "forgot-password",
  "reset-password",
];

export function resetRateLimits(db, names = TEST_RATE_LIMITS) {
  return db.query(`DELETE FROM "RateLimitBucket" WHERE split_part(key, ':', 2) = ANY($1)`, [names]);
}
