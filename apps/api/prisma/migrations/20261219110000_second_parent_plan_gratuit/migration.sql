-- Le plan gratuit permet d'inviter un second parent. Rejouable, et sans effet si la limite a été changée dans l'admin.
UPDATE plans
SET limits = jsonb_set(limits::jsonb, '{maxCoParents}', '1'),
    features = array_replace(features, '1 parent', '2 parents')
WHERE id = 'free' AND (limits::jsonb ->> 'maxCoParents') = '0';
