# Note

Route: `/life/notes/:id` · Domain: `life`

One note of the vault, read and edited in place.

## Note

- **FR-01** — The note shows its filing, its title, its path in the vault and « modifiée il y a {âge} », then its markdown rendered, its boxes `- [ ]` checkable in place, a `[[lien]]` in the LifeOS colour opening its note, dashed when none has that title, a click then creating it in the same folder.
- **FR-02** — « Modifier » turns it into its title and its text in monospace, with a reminder of the markdown it reads, and « Terminer » saves (`life` BR-05, BR-07); « Rangement » moves it (`life` BR-04); « Supprimer » asks a confirmation, the file then deleted and committed (git keeps it).

## Beside it

- **FR-03** — Beside it, « Citée par {n} » lists the notes citing it (`life` BR-07), « Aucune note ne la cite. » when none; « Fichier » offers « Ouvrir dans Obsidian » and « Sauvegardé dans ton dépôt GitHub privé, que Selo commite et pousse tout seul. »
