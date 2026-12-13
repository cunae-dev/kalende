-- Langue du compte (#83) : mails et listes préremplies. NULL : jamais choisie, français par défaut.
ALTER TABLE app_user ADD COLUMN locale text CHECK (locale IN ('fr', 'en'));
