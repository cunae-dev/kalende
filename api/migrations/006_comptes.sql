-- 0.4.0 : service et installation chez soi (#59, #60). Rien n'est supprimé ni désactivé.

-- pending_email : adresse pas encore confirmée (changement ou invitation), sans unicité.
-- signup_pending : inscription publique pas encore validée ; elle seule est remplaçable et purgeable.
ALTER TABLE app_user ADD COLUMN pending_email text;
ALTER TABLE app_user ADD COLUMN signup_pending boolean NOT NULL DEFAULT false;
ALTER TABLE app_user ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

-- Adresse à laquelle le lien a été envoyé : lui seul est prouvé par le clic.
ALTER TABLE email_token ADD COLUMN email text;

-- Inscriptions 0.3 jamais validées : elles gardent le comportement de la 0.3.
UPDATE app_user u SET signup_pending = true
WHERE u.email IS NOT NULL AND u.email_verified_at IS NULL AND u.password_hash IS NOT NULL AND u.role = 'admin'
  AND NOT EXISTS (SELECT 1 FROM app_user o WHERE o.household_id = u.household_id AND o.id <> u.id)
  AND NOT EXISTS (SELECT 1 FROM recurring_entry e WHERE e.household_id = u.household_id);
