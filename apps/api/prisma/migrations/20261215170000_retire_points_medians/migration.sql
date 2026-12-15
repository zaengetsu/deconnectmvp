-- Plus de point médian (·) dans les textes de l'app : les notifications déjà envoyées suivent la
-- nouvelle formulation (« « Titre », +10 points »). Rejouable : un second passage ne change rien.

-- Le déclencheur rk_notifications_gate n'accepte de réécrire titre et corps que de la part de l'API.
SELECT set_config('rekonect.notifications', 'api', false);

UPDATE notifications SET body = replace(body, ' · ', ', ') WHERE body LIKE '% · %';
UPDATE notifications SET title = replace(title, ' · ', ', ') WHERE title LIKE '% · %';
SELECT set_config('rekonect.notifications', '', false);
