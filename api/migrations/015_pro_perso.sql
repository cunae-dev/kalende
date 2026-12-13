-- #105 : séparation des dépenses et revenus pro / perso, par foyer.
-- Additif : les foyers existants restent en perso et l'option est désactivée.
ALTER TABLE household ADD COLUMN pro_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE recurring_entry ADD COLUMN professional boolean NOT NULL DEFAULT false;
