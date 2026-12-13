-- =============================================================================
-- Atomic operations migration
-- Adds Postgres functions (RPCs) that perform money- and stock-sensitive
-- mutations atomically, eliminating the read-modify-write race conditions in
-- the application layer (wallet double-spend, stock oversell).
--
-- All functions are SECURITY DEFINER so they run with the table owner's
-- privileges and bypass RLS in a controlled way. They are intended to be
-- called from trusted server actions only.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- spend_wallet_balance
-- Atomically deducts `p_amount` from a user's wallet using FIFO over
-- wallet_transactions credits, records a DEBIT row, and updates the cached
-- profiles.wallet_balance. Locks the relevant rows FOR UPDATE so concurrent
-- callers cannot double-spend.
--
-- Returns the amount actually deducted. Raises on insufficient funds.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION spend_wallet_balance(
  p_user_id UUID,
  p_amount NUMERIC,
  p_order_id UUID
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_balance NUMERIC;
  v_remaining NUMERIC;
  v_credit RECORD;
  v_deduct NUMERIC;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid amount';
  END IF;

  -- Lock the profile row so the balance can't change underneath us.
  SELECT wallet_balance INTO v_balance
  FROM profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF v_balance IS NULL THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  IF p_amount > v_balance THEN
    RAISE EXCEPTION 'Insufficient wallet balance';
  END IF;

  v_remaining := p_amount;

  -- FIFO deduction over active (non-expired) credits, oldest first.
  FOR v_credit IN
    SELECT id, remaining_amount
    FROM wallet_transactions
    WHERE user_id = p_user_id
      AND type = 'CREDIT'
      AND remaining_amount > 0
      AND (expires_at IS NULL OR expires_at > NOW())
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;
    v_deduct := LEAST(v_credit.remaining_amount, v_remaining);
    v_remaining := v_remaining - v_deduct;

    UPDATE wallet_transactions
    SET remaining_amount = remaining_amount - v_deduct
    WHERE id = v_credit.id;
  END LOOP;

  IF v_remaining > 0 THEN
    -- Not enough credit rows to cover the amount; abort the whole transaction.
    RAISE EXCEPTION 'Insufficient active wallet credits';
  END IF;

  -- Record the DEBIT and update the cached balance.
  INSERT INTO wallet_transactions (
    user_id, type, amount, balance_after, source, reference_id, description
  ) VALUES (
    p_user_id, 'DEBIT', p_amount, v_balance - p_amount,
    'ORDER_DISCOUNT', p_order_id::text, 'Used wallet balance for order'
  );

  UPDATE profiles
  SET wallet_balance = v_balance - p_amount
  WHERE id = p_user_id;

  RETURN p_amount;
END;
$$;

-- -----------------------------------------------------------------------------
-- decrement_variant_stock
-- Atomically decrements product_variants.stock only if enough stock remains.
-- Returns TRUE if the decrement succeeded, FALSE if there was insufficient
-- stock (no rows updated).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION decrement_variant_stock(
  p_product_id UUID,
  p_size VARCHAR,
  p_quantity INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_updated INTEGER;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RETURN FALSE;
  END IF;

  UPDATE product_variants
  SET stock = stock - p_quantity
  WHERE product_id = p_product_id
    AND size = p_size
    AND stock >= p_quantity;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- -----------------------------------------------------------------------------
-- decrement_json_variant_stock
-- For products that still store sizes in the description JSON. Atomically
-- decrements the stock of the matching size element if sufficient, by locking
-- the product row. Returns TRUE on success, FALSE on insufficient stock.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION decrement_json_variant_stock(
  p_product_id UUID,
  p_size TEXT,
  p_quantity INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_desc TEXT;
  v_meta JSONB;
  v_sizes JSONB;
  v_new_sizes JSONB := '[]'::jsonb;
  v_elem JSONB;
  v_found BOOLEAN := FALSE;
  v_stock INTEGER;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RETURN FALSE;
  END IF;

  SELECT description INTO v_desc
  FROM products
  WHERE id = p_product_id
  FOR UPDATE;

  IF v_desc IS NULL THEN
    RETURN FALSE;
  END IF;

  BEGIN
    v_meta := v_desc::jsonb;
  EXCEPTION WHEN others THEN
    RETURN FALSE;
  END;

  v_sizes := v_meta->'sizes';
  IF v_sizes IS NULL OR jsonb_typeof(v_sizes) <> 'array' THEN
    RETURN FALSE;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(v_sizes)
  LOOP
    IF (v_elem->>'size') = p_size THEN
      v_found := TRUE;
      v_stock := COALESCE((v_elem->>'stock')::INTEGER, 0);
      IF v_stock < p_quantity THEN
        RETURN FALSE; -- insufficient; abort without mutating
      END IF;
      v_elem := jsonb_set(v_elem, '{stock}', to_jsonb(v_stock - p_quantity));
    END IF;
    v_new_sizes := v_new_sizes || v_elem;
  END LOOP;

  IF NOT v_found THEN
    RETURN FALSE;
  END IF;

  v_meta := jsonb_set(v_meta, '{sizes}', v_new_sizes);

  UPDATE products
  SET description = v_meta::text
  WHERE id = p_product_id;

  RETURN TRUE;
END;
$$;



-- -----------------------------------------------------------------------------
-- restore_variant_stock / restore_json_variant_stock
-- Compensating actions used to roll back a previously successful stock
-- decrement when a later step in order creation fails.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION restore_variant_stock(
  p_product_id UUID,
  p_size VARCHAR,
  p_quantity INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RETURN;
  END IF;
  UPDATE product_variants
  SET stock = stock + p_quantity
  WHERE product_id = p_product_id AND size = p_size;
END;
$$;

CREATE OR REPLACE FUNCTION restore_json_variant_stock(
  p_product_id UUID,
  p_size TEXT,
  p_quantity INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_desc TEXT;
  v_meta JSONB;
  v_sizes JSONB;
  v_new_sizes JSONB := '[]'::jsonb;
  v_elem JSONB;
  v_stock INTEGER;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RETURN;
  END IF;

  SELECT description INTO v_desc FROM products WHERE id = p_product_id FOR UPDATE;
  IF v_desc IS NULL THEN
    RETURN;
  END IF;

  BEGIN
    v_meta := v_desc::jsonb;
  EXCEPTION WHEN others THEN
    RETURN;
  END;

  v_sizes := v_meta->'sizes';
  IF v_sizes IS NULL OR jsonb_typeof(v_sizes) <> 'array' THEN
    RETURN;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(v_sizes)
  LOOP
    IF (v_elem->>'size') = p_size THEN
      v_stock := COALESCE((v_elem->>'stock')::INTEGER, 0);
      v_elem := jsonb_set(v_elem, '{stock}', to_jsonb(v_stock + p_quantity));
    END IF;
    v_new_sizes := v_new_sizes || v_elem;
  END LOOP;

  v_meta := jsonb_set(v_meta, '{sizes}', v_new_sizes);
  UPDATE products SET description = v_meta::text WHERE id = p_product_id;
END;
$$;



-- -----------------------------------------------------------------------------
-- claim_and_credit_referral
-- Atomically claims a PENDING referral ledger entry for `p_referred_id` and
-- credits the referrer's wallet exactly once. The conditional UPDATE ... WHERE
-- status = 'PENDING' AND reward_credited = false acts as a lock: only one
-- concurrent caller can flip the row, so the reward cannot be double-credited.
--
-- Returns TRUE if a reward was credited, FALSE otherwise.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION claim_and_credit_referral(
  p_referred_id UUID,
  p_order_id UUID,
  p_reward NUMERIC DEFAULT 50,
  p_expiry_days INTEGER DEFAULT 30
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_ledger_id UUID;
  v_referrer_id UUID;
  v_balance NUMERIC;
  v_expires TIMESTAMPTZ := NOW() + (p_expiry_days || ' days')::interval;
BEGIN
  -- Atomically claim the pending ledger row.
  UPDATE referral_ledger
  SET status = 'COMPLETED', reward_credited = TRUE, order_id = p_order_id
  WHERE id = (
    SELECT id FROM referral_ledger
    WHERE referred_id = p_referred_id
      AND status = 'PENDING'
      AND reward_credited = FALSE
    ORDER BY created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING id, referrer_id INTO v_ledger_id, v_referrer_id;

  IF v_ledger_id IS NULL THEN
    RETURN FALSE; -- nothing pending to credit (or already claimed)
  END IF;

  -- Lock and update the referrer's balance.
  SELECT wallet_balance INTO v_balance
  FROM profiles WHERE id = v_referrer_id FOR UPDATE;
  v_balance := COALESCE(v_balance, 0) + p_reward;

  INSERT INTO wallet_transactions (
    user_id, type, amount, balance_after, source, reference_id,
    description, expires_at, remaining_amount
  ) VALUES (
    v_referrer_id, 'CREDIT', p_reward, v_balance, 'REFERRAL_REWARD',
    v_ledger_id::text, 'Referral reward for successful first order',
    v_expires, p_reward
  );

  UPDATE profiles SET wallet_balance = v_balance WHERE id = v_referrer_id;

  RETURN TRUE;
END;
$$;
