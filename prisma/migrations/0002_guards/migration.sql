-- Rules Prisma's schema language cannot express, enforced by the database itself.

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_positive" CHECK ("amountPaise" > 0);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_paid_has_charge" CHECK ("status" <> 'PAID' OR "chargeId" IS NOT NULL);

-- A sheet counts for a candidate exactly while it is ACCEPTED.
ALTER TABLE "Sheet" ADD CONSTRAINT "Sheet_accepted_for" CHECK (("status" = 'ACCEPTED') = ("acceptedFor" IS NOT NULL));

-- At most one admit card per candidate is alive.
CREATE UNIQUE INDEX "AdmitCard_one_live" ON "AdmitCard" ("applicationId") WHERE "status" <> 'INVALID';

-- Keys and calculated marks are history: a correction is a new row, never an edit.
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows cannot be changed or deleted', TG_TABLE_NAME;
END $$;
CREATE TRIGGER keep_history BEFORE UPDATE OR DELETE ON "AnswerKey" FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER keep_history BEFORE UPDATE OR DELETE ON "ScoreRun" FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER keep_history BEFORE UPDATE OR DELETE ON "Score" FOR EACH ROW EXECUTE FUNCTION refuse_change();
