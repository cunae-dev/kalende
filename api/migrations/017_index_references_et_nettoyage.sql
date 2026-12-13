-- Les contrôles de références et la suppression d'un compte cherchent dans un seul foyer.
CREATE INDEX recurring_entry_household_category_idx ON recurring_entry (household_id, category_id) WHERE category_id IS NOT NULL;
CREATE INDEX recurring_entry_household_payment_method_idx ON recurring_entry (household_id, payment_method_id) WHERE payment_method_id IS NOT NULL;
CREATE INDEX recurring_entry_household_income_type_idx ON recurring_entry (household_id, income_type_id) WHERE income_type_id IS NOT NULL;
CREATE INDEX recurring_entry_household_user_idx ON recurring_entry (household_id, user_id) WHERE user_id IS NOT NULL;

-- Le nettoyage horaire sélectionne les lignes anciennes sans balayer les lignes actives.
CREATE INDEX session_expires_at_idx ON session (expires_at);
CREATE INDEX email_token_expires_at_idx ON email_token (expires_at);
CREATE INDEX api_token_expires_at_idx ON api_token (expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX mail_log_created_at_idx ON mail_log (created_at);
CREATE INDEX login_failure_first_at_idx ON login_failure (first_at);
CREATE INDEX app_user_pending_signup_created_at_idx ON app_user (created_at) WHERE signup_pending;
