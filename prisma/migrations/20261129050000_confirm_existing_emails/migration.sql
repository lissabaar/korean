-- E-mail confirmation is now required for password sign-in. Accounts that
-- existed before could never have been asked to confirm, so mark them all as
-- confirmed (including the owner's and test accounts). Anonymous visitors are
-- left alone: they never sign in by password.
UPDATE "user" SET "emailVerified" = true WHERE COALESCE("isAnonymous", false) = false;
