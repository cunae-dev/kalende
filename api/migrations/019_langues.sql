-- Élargit les langues acceptées sans modifier les comptes existants.
ALTER TABLE app_user
  DROP CONSTRAINT app_user_locale_check,
  ADD CONSTRAINT app_user_locale_check CHECK (locale IN ('fr', 'en', 'de', 'es', 'nl', 'pt', 'it', 'pl', 'sv', 'cs', 'da'));
