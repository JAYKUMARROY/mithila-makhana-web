-- =============================================================================
-- Loyalty cards migration
--
-- * One row per card cycle. A user has at most one ACTIVE card; when it reaches
--   the goal it becomes COMPLETED, and REDEEMED once its reward is used.
-- * A stamp is earned ONLY when an order of >= 499 is marked DELIVERED. This is
--   done by a trigger on orders so every code path (admin UI, webhooks) is covered.
-- * Redeeming gives 80% off the product subtotal, capped at 300. The redeem
--   function re-validates the whole card server-side before marking it REDEEMED.
-- * Users can only READ their cards (RLS). All writes go through SECURITY
--   DEFINER functions.
--
-- Run this whole file once in the Supabase SQL editor.
-- =============================================================================

CREATE TABLE IF NOT EXISTS loyalty_cards (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),   -- stamp id
  user_id           UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  stamps_goal       INTEGER NOT NULL DEFAULT 8 CHECK (stamps_goal > 0),
  stamps_collected  INTEGER NOT NULL DEFAULT 0 CHECK (stamps_collected >= 0),
  stamps_remaining  INTEGER GENERATED ALWAYS AS (GREATEST(stamps_goal - stamps_collected, 0)) STORED,
  status            TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED', 'REDEEMED')),
  -- Ids of the delivered orders that earned each stamp.
  stamp_order_ids   UUID[] NOT NULL DEFAULT '{}',
  redeemed_order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  redeemed_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT loyalty_count_matches CHECK (stamps_collected = cardinality(stamp_order_ids)),
  CONSTRAINT loyalty_not_over_goal CHECK (stamps_collected <= stamps_goal)
);

-- Only one ACTIVE card per user.
CREATE UNIQUE INDEX IF NOT EXISTS loyalty_one_active_card_per_user
  ON loyalty_cards (user_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS loyalty_cards_user_idx ON loyalty_cards (user_id);
CREATE INDEX IF NOT EXISTS loyalty_cards_stamp_orders_idx ON loyalty_cards USING GIN (stamp_order_ids);

ALTER TABLE loyalty_cards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own loyalty cards" ON loyalty_cards;
CREATE POLICY "Users read own loyalty cards" ON loyalty_cards
  FOR SELECT USING (auth.uid() = user_id);
-- No INSERT/UPDATE/DELETE policies: writes only via the functions below.

-- -----------------------------------------------------------------------------
-- loyalty_award_stamp: internal. Adds a stamp for a DELIVERED order >= 499.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION loyalty_award_stamp(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_card  RECORD;
BEGIN
  SELECT id, user_id, total_amount, status INTO v_order FROM orders WHERE id = p_order_id;
  IF NOT FOUND OR v_order.user_id IS NULL
     OR v_order.status::TEXT <> 'DELIVERED'
     OR v_order.total_amount < 499 THEN
    RETURN;
  END IF;

  -- Serialise per user so two deliveries can't race on the same card.
  PERFORM pg_advisory_xact_lock(hashtext('loyalty:' || v_order.user_id::TEXT));

  -- An order can only ever earn one stamp.
  IF EXISTS (SELECT 1 FROM loyalty_cards WHERE p_order_id = ANY(stamp_order_ids)) THEN
    RETURN;
  END IF;

  SELECT * INTO v_card FROM loyalty_cards
  WHERE user_id = v_order.user_id AND status = 'ACTIVE'
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO loyalty_cards (user_id) VALUES (v_order.user_id) RETURNING * INTO v_card;
  END IF;

  UPDATE loyalty_cards
  SET stamp_order_ids  = array_append(stamp_order_ids, p_order_id),
      stamps_collected = stamps_collected + 1,
      status           = CASE WHEN stamps_collected + 1 >= stamps_goal THEN 'COMPLETED' ELSE 'ACTIVE' END,
      updated_at       = NOW()
  WHERE id = v_card.id;
END;
$$;

-- -----------------------------------------------------------------------------
-- loyalty_release_for_order: internal. If a REDEEMED card was used on this
-- order, put it back to COMPLETED (order cancelled / failed).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION loyalty_release_for_order(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE loyalty_cards
  SET status = 'COMPLETED', redeemed_order_id = NULL, redeemed_at = NULL, updated_at = NOW()
  WHERE redeemed_order_id = p_order_id AND status = 'REDEEMED';
END;
$$;

-- -----------------------------------------------------------------------------
-- redeem_loyalty_card: validates the card and marks it REDEEMED for an order.
-- Reward rule: 80% of the product subtotal, capped at 300.
-- The subtotal is NOT taken from the caller: it is recomputed from the order's
-- own order_items, and the discount must match what was stored on the order.
-- Raises if anything does not check out.
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS redeem_loyalty_card(UUID, NUMERIC, NUMERIC);
DROP FUNCTION IF EXISTS release_loyalty_card(UUID);

CREATE OR REPLACE FUNCTION redeem_loyalty_card(
  p_order_id UUID,
  p_discount NUMERIC
)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_card     RECORD;
  v_order    RECORD;
  v_subtotal NUMERIC;
  v_valid    INTEGER;
  v_expected NUMERIC;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not logged in';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('loyalty:' || v_uid::TEXT));

  SELECT id, user_id, status::TEXT AS status, discount_amount, wallet_used INTO v_order
  FROM orders WHERE id = p_order_id;
  IF NOT FOUND OR v_order.user_id <> v_uid OR v_order.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Invalid order for loyalty reward';
  END IF;
  IF COALESCE(v_order.wallet_used, FALSE) THEN
    RAISE EXCEPTION 'Only one discount can be applied at a time';
  END IF;

  -- One reward per order.
  IF EXISTS (SELECT 1 FROM loyalty_cards WHERE redeemed_order_id = p_order_id) THEN
    RAISE EXCEPTION 'Order already has a loyalty reward';
  END IF;

  SELECT * INTO v_card FROM loyalty_cards
  WHERE user_id = v_uid AND status = 'COMPLETED'
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No completed loyalty card available';
  END IF;

  IF v_card.stamps_collected <> v_card.stamps_goal
     OR cardinality(v_card.stamp_order_ids) <> v_card.stamps_goal THEN
    RAISE EXCEPTION 'Loyalty card is incomplete';
  END IF;

  -- Cross-check every stamp: order exists, is the user's, DELIVERED, >= 499.
  SELECT COUNT(*) INTO v_valid FROM orders
  WHERE id = ANY(v_card.stamp_order_ids)
    AND user_id = v_uid
    AND status::TEXT = 'DELIVERED'
    AND total_amount >= 499;
  IF v_valid <> v_card.stamps_goal THEN
    RAISE EXCEPTION 'Loyalty card contains invalid stamps';
  END IF;

  -- Recompute the discount from the order's real line items.
  SELECT COALESCE(SUM(COALESCE(price_at_time, price) * quantity), 0) INTO v_subtotal
  FROM order_items WHERE order_id = p_order_id;
  IF v_subtotal <= 0 THEN
    RAISE EXCEPTION 'Order has no items';
  END IF;

  v_expected := LEAST(ROUND(v_subtotal * 80 / 100, 2), 300);
  IF p_discount IS NULL
     OR ABS(p_discount - v_expected) >= 0.01
     OR ABS(COALESCE(v_order.discount_amount, 0) - v_expected) >= 0.01 THEN
    RAISE EXCEPTION 'Loyalty discount mismatch';
  END IF;

  UPDATE loyalty_cards
  SET status = 'REDEEMED', redeemed_order_id = p_order_id, redeemed_at = NOW(), updated_at = NOW()
  WHERE id = v_card.id;

  RETURN v_expected;
END;
$$;
-- -----------------------------------------------------------------------------
-- Trigger: stamp on DELIVERED, release reward on CANCELLED.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION loyalty_on_order_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status::TEXT = 'DELIVERED' AND OLD.status::TEXT IS DISTINCT FROM 'DELIVERED' THEN
    PERFORM loyalty_award_stamp(NEW.id);
  ELSIF NEW.status::TEXT = 'CANCELLED' AND OLD.status::TEXT IS DISTINCT FROM 'CANCELLED' THEN
    PERFORM loyalty_release_for_order(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loyalty_order_status ON orders;
CREATE TRIGGER trg_loyalty_order_status
  AFTER UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION loyalty_on_order_status();

-- -----------------------------------------------------------------------------
-- Permissions
-- -----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION loyalty_award_stamp(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION loyalty_release_for_order(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION loyalty_on_order_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION redeem_loyalty_card(UUID, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION redeem_loyalty_card(UUID, NUMERIC) TO authenticated;

-- -----------------------------------------------------------------------------
-- Backfill: replay existing DELIVERED orders (oldest first) into cards.
-- Safe to re-run: an order that already has a stamp is skipped.
-- -----------------------------------------------------------------------------
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT id FROM orders
    WHERE status::TEXT = 'DELIVERED' AND total_amount >= 499 AND user_id IS NOT NULL
    ORDER BY COALESCE(delivered_at, created_at) ASC
  LOOP
    PERFORM loyalty_award_stamp(r.id);
  END LOOP;
END;
$$;
