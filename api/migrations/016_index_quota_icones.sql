-- Calcul du quota par foyer sans parcourir les icônes des autres foyers ni lire leur contenu.
CREATE INDEX commitment_icon_household_entry_bytes_idx
  ON commitment_icon (household_id, entry_id) INCLUDE (byte_size);
