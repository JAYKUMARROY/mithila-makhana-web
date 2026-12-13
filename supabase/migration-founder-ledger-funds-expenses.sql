-- =============================================================================
-- Founder ledger: funds + business expenses
-- Run this AFTER migration-founder-ledger.sql if that file was already applied.
-- (Fresh installs already get the new type from the base migration; this file
-- is idempotent and also adds the type/direction rule.)
--
--  * Adds the BUSINESS_EXPENSE type (money paid out of business funds).
--  * Fixes the direction by type so a row can never be recorded the wrong way
--    round (e.g. a capital contribution marked OUT):
--      IN  : CAPITAL_INVESTED, LOAN_GIVEN, EXPENSE_PAID
--      OUT : REIMBURSEMENT, WITHDRAWAL, LOAN_REPAID, BUSINESS_EXPENSE
--      any : OTHER
-- =============================================================================

ALTER TABLE personal_entries DROP CONSTRAINT IF EXISTS personal_entries_type_check;
ALTER TABLE personal_entries ADD CONSTRAINT personal_entries_type_check CHECK (type IN
  ('CAPITAL_INVESTED','EXPENSE_PAID','REIMBURSEMENT','WITHDRAWAL','LOAN_GIVEN','LOAN_REPAID','BUSINESS_EXPENSE','OTHER'));

-- Business expenses do not need a payee (UPI / account number).
ALTER TABLE business_ledger DROP CONSTRAINT IF EXISTS business_ledger_payee_present;
ALTER TABLE business_ledger ADD CONSTRAINT business_ledger_payee_present
  CHECK (type = 'BUSINESS_EXPENSE' OR upi_id IS NOT NULL OR account_no IS NOT NULL);

-- NOT VALID: enforced for new/updated rows without failing on any old row.
ALTER TABLE personal_entries DROP CONSTRAINT IF EXISTS personal_entries_type_direction;
ALTER TABLE personal_entries ADD CONSTRAINT personal_entries_type_direction CHECK (
  type = 'OTHER'
  OR (type IN ('CAPITAL_INVESTED','LOAN_GIVEN','EXPENSE_PAID') AND direction = 'IN')
  OR (type IN ('REIMBURSEMENT','WITHDRAWAL','LOAN_REPAID','BUSINESS_EXPENSE') AND direction = 'OUT')
) NOT VALID;
