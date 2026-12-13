-- Mode démo (#65) : une base de démonstration est marquée une fois pour toutes. KALENDE_DEMO=on est
-- refusé sur une base qui a des comptes sans cette marque, et la remise à zéro ne touche qu'elle.
ALTER TABLE instance ADD COLUMN demo boolean NOT NULL DEFAULT false;
