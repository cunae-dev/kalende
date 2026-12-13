-- 0.5 (#85) : modes renommés. selfhost devient standalone, service devient multi. Le mode d'une base
-- ne change pas : seul son nom change. Une image 0.4 refuse ensuite de démarrer sur cette base.
ALTER TABLE instance DROP CONSTRAINT IF EXISTS instance_mode_check;
UPDATE instance SET mode = CASE mode WHEN 'selfhost' THEN 'standalone' WHEN 'service' THEN 'multi' ELSE mode END;
ALTER TABLE instance ADD CONSTRAINT instance_mode_check CHECK (mode IN ('standalone', 'multi'));
