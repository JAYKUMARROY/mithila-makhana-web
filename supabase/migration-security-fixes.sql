-- =============================================================================
-- Security-hardening migration
-- 1. Enforce phone uniqueness at the DB layer (the app-layer check is bypassed
--    by RLS and therefore unreliable).
-- 2. Atomic wallet-credit expiry (replaces the non-atomic read-modify-write
--    loop in the application layer that could corrupt the cached balance).
-- 3. Shared, atomic fixed-window rate limiter that works across serverless
--    instances/cold starts (replaces the per-instance in-memory limiter).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Phone uniqueness
-- Partial unique index so multiple NULL phones are still allowed (e.g. users
-- who signed up with email only). Existing duplicates must be cleaned up before
-- this can be created.
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS profiles_phone_unique
  ON profiles (phone)
  WHERE phone IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. expire_stale_wallet_credits
-- Atomically expires all stale (past expires_at) credits for a user, writing an
-- EXPIRED ledger row per credit, zeroing remaining_amount, and updating the
-- cached profiles.wallet_balance. Locks the profile row FOR UPDATE so it cannot
-- race with spend_wallet_balance.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION expire_stale_wallet_credits(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_balance NUMERIC;
  v_credit RECORD;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  -- Lock the profile so the balance can't change underneath us.
  SELECT wallet_balance INTO v_balance
  FROM profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF v_balance IS NULL THEN
    RETURN;
  END IF;

  FOR v_credit IN
    SELECT id, remaining_amount
    FROM wallet_transactions
    WHERE user_id = p_user_id
      AND type = 'CREDIT'
      AND remaining_amount > 0
      AND expires_at IS NOT NULL
      AND expires_at < NOW()
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    v_balance := v_balance - v_credit.remaining_amount;

    INSERT INTO wallet_transactions (
      user_id, type, amount, balance_after, source, reference_id, description
    ) VALUES (
      p_user_id, 'EXPIRED', v_credit.remaining_amount, v_balance,
      'EXPIRY', v_credit.id::text, 'Wallet credit expired (30 days)'
    );

    UPDATE wallet_transactions
    SET remaining_amount = 0
    WHERE id = v_credit.id;
  END LOOP;

  UPDATE profiles
  SET wallet_balance = v_balance
  WHERE id = p_user_id;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Distributed rate limiter
-- A small table + atomic fixed-window function. INSERT ... ON CONFLICT performs
-- the increment-or-reset in a single statement so concurrent callers cannot
-- race. SECURITY DEFINER lets it write regardless of RLS; callers only ever
-- pass an opaque key, limit, and window.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rate_limits (
  key       TEXT PRIMARY KEY,
  count     INTEGER NOT NULL,
  reset_at  TIMESTAMPTZ NOT NULL
);

-- Lock down the table; only the SECURITY DEFINER function touches it.
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION check_rate_limit(
  p_key TEXT,
  p_limit INTEGER,
  p_window_seconds INTEGER
)
RETURNS TABLE(allowed BOOLEAN, retry_after INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_now    TIMESTAMPTZ := NOW();
  v_count  INTEGER;
  v_reset  TIMESTAMPTZ;
BEGIN
  INSERT INTO rate_limits AS rl (key, count, reset_at)
  VALUES (p_key, 1, v_now + make_interval(secs => p_window_seconds))
  ON CONFLICT (key) DO UPDATE
    SET count = CASE WHEN rl.reset_at <= v_now THEN 1 ELSE rl.count + 1 END,
        reset_at = CASE WHEN rl.reset_at <= v_now
                        THEN v_now + make_interval(secs => p_window_seconds)
                        ELSE rl.reset_at END
  RETURNING rl.count, rl.reset_at INTO v_count, v_reset;

  IF v_count > p_limit THEN
    RETURN QUERY SELECT FALSE, GREATEST(CEIL(EXTRACT(EPOCH FROM (v_reset - v_now)))::INTEGER, 0);
  ELSE
    RETURN QUERY SELECT TRUE, 0;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION check_rate_limit(TEXT, INTEGER, INTEGER) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION expire_stale_wallet_credits(UUID) TO anon, authenticated;

-- Optional housekeeping: periodically remove stale rate-limit rows. Run via a
-- scheduled job (pg_cron) if available:
--   DELETE FROM rate_limits WHERE reset_at < NOW() - INTERVAL '1 hour';
