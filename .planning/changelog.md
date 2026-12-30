# Changelog

What changed in the application, for someone who reads no spec. One entry per piece of work that reaches the base branch, written by the work's last commit; never edited afterwards (all entries translated to French in November 2026). One heading per version, newest first: `## {MAJOR.MINOR} — {YYYY-MM-DD}`, the version a landing gives (CLAUDE.md, « Versioning »), its entries under it, newest first; a work in a worktree keeps its entry in its own fragment, `.planning/changelog.d/{worktree}.md` (entry lines only), until its landing folds it here. Format: `- {Ajouté|Modifié|Corrigé} — {one or two sentences in French from the user's side: what they can now see or do}.`, then ` ([blueprint](blueprints/{file}))` for a blueprint's work.

## 0.195 — 2026-12-30

- Ajouté — Dans le Dashboard Projet, « Push » pousse la branche de base du projet vers son dépôt distant : le bouton compte les commits à pousser, puis tu relis leur liste et tu confirmes. Rien n'est jamais forcé, et un refus (dépôt distant en avance, identifiants, branche protégée…) est expliqué sur place. ([blueprint](blueprints/2026-12-30-push-button.md))

## 0.194 — 2026-12-29

- Corrigé — Les parts de quota affichées à côté de la taille d'un ticket ou d'un à-faire viennent de la consommation mesurée sur 121 tickets livrés : la part du quota 5 h, jusqu’à dix fois trop haute, baisse nettement (S 4 %, M 6 %, L 10 %, XL 30 %), celle du quota hebdo change peu, sauf XL (4 %). Changer la taille à la main change aussi les parts, et les tickets déjà estimés sont corrigés.

## 0.193 — 2026-12-28

- Ajouté — Dans les réglages d'un projet, « Archivage des sessions mergées » range tout seul la session d'un merge réussi et celles dont il a mergé le travail, sans que tu aies à les ouvrir, sauf si tu leur as écrit depuis le merge ; désactivé par défaut. « Archiver les sessions mergées » s'affiche enfin dans la « File de merge » du Dashboard Projet et n'oublie plus celles dont la session de merge était déjà archivée.
- Corrigé — Un merge vérifié dans un worktree recréé ne réinstalle plus les paquets npm quand les dépendances n'ont pas changé : il reprend ceux du checkout principal, sans jamais y toucher. Dans un monorepo Nx, il trouve maintenant ces paquets au lieu d'échouer.

## 0.192 — 2026-12-27

- Corrigé — Un merge ne laisse plus la branche de base avec un code qui ne compile pas : chaque travail est d'abord compilé avec ceux mergés avant lui. S'il ne compile plus, il est corrigé dans son worktree, ou passe en « Échec » avec l'erreur, et les autres continuent.

## 0.191 — 2026-12-27

- Corrigé — L'interface se met de nouveau à jour avec le reste de l'application : elle restait en 0.189 alors que la 0.190 était installée, sans l'attente de l'instance ni le temps écoulé d'une session.

## 0.190 — 2026-12-25

- Ajouté — « Ajouter un projet » te guide jusqu'au bout : un nom, un dossier choisi avec « Parcourir… », puis une fenêtre qui suit chaque étape (confiance, setup, commit, projet listé) et propose « Reprendre » si le setup s'arrête. Une fois le projet listé, tu y démarres son agent dev et son application. ([blueprint](blueprints/2026-12-24-add-project-guide.md))
- Ajouté — Sur un projet qui ne lance qu'une instance de son app à la fois, le test navigateur d'une session attend son tour au lieu d'échouer, et reprend tout seul quand l'instance se libère. La session et la « File de test » te disent qui la tient, et « Tu peux prendre la main » la prête aussitôt : l'app en place s'arrête, puis redémarre une fois le test fini. ([blueprint](blueprints/2026-12-24-instance-queue.md))
- Corrigé — « Signaler un problème », dans « File de test », prend maintenant des images et des PDF : colle-les, dépose-les ou choisis-les, sur l'ordinateur comme sur le téléphone. L'agent qui corrige les reçoit avec ton texte.
- Modifié — Dans Sessions live, chaque ligne et chaque carte montre le temps écoulé depuis le lancement de la session (« <1m », « 12m », « 1h05 », « 2j »), figé une fois la session terminée ou arrêtée, à la place du temps de travail de Claude, qui se lit au survol et dans le détail.
- Corrigé — Une session reste dans la liste de Sessions live, en « Job done », tant que son travail n'est ni testé ni mergé, même quand sa session Claude est arrêtée et son worktree libéré pour le test ; elle n'en sort qu'une fois mergée ou archivée.

## 0.189 — 2026-12-24

- Modifié — Sur téléphone, et dans la liste étroite à côté d'une session ouverte sur ordinateur, l'en-tête de chaque projet de Sessions live tient sur deux lignes serrées : le projet, sa branche quand il reste de la place et ce qui attend, puis toutes les actions côte à côte ; le nombre de sessions et « rien à commiter » n'y sont plus.

## 0.188 — 2026-12-24

- Ajouté — Quand Claude Code ne fait pas encore confiance à un dossier, Selo Ops te montre ce que ce dossier déclare et te propose « Faire confiance » : l'ajout du projet ou le lancement reprend aussitôt, sans passer par un terminal. Un lancement refusé ailleurs pour cette raison s'affiche en haut de chaque page, avec « Voir » et « Masquer ». ([blueprint](blueprints/2026-12-24-folder-trust.md))
- Ajouté — « Ajouter un projet » te dit ce qui manque avant l'ajout : Claude Code, « Lancer les sessions en CLI », les plugins selo-flow et selo-feed, ton nom et ton email git. « Activer » et « Installer » règlent sur place ce qui peut l'être, et rien ne s'installe avant que tu aies vu la source et les commandes. ([blueprint](blueprints/2026-12-24-selo-prerequisites.md))

## 0.187 — 2026-12-24

- Corrigé — L'agent dev n'est plus remplacé en pleine conversation : il ne l'est qu'au-delà de 300 000 tokens de contexte et après 30 minutes sans activité. Son remplaçant reçoit vos derniers échanges, reprend ce qui restait à faire et ne perd plus un message envoyé pendant le changement, même après « Réinitialiser l'agent ».

## 0.186 — 2026-12-24

- Modifié — Un travail en attente démarre dès que celui qui le bloquait est « Prêt », sans attendre son merge, et c’est Selo Ops qui le lance. Deux travaux sur des parties différentes d’une même page avancent côte à côte. ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Ajouté — L’app de bureau empêche Windows de se mettre en veille tant qu’une session travaille ; l’écran peut s’éteindre, et la veille que tu demandes toi-même marche toujours. ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Ajouté — Une session arrêtée par la limite d’utilisation repart seule après la réinitialisation. Sa ligne affiche « Quota atteint · reprise vers {heure} », et « Ne pas reprendre » annule cette reprise. ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Corrigé — Un merge en « Échec » se relance depuis « File de merge » avec « Lancer le merge », et une session de merge démarre toujours dans le dossier principal du projet, là où elle peut finir. ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Corrigé — « Mergé » ne s’affiche plus pour un travail qui attend encore son merge, une session qui ne fait que citer un ticket ne s’y rattache plus d’elle-même, et « Nettoyer » retrouve les worktrees mergés qu’il laissait. ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Modifié — Les pages « Live », « Projets » et le Dashboard Projet répondent plus vite et chargent bien moins de données ; le détail d’un blueprint se lit quand tu l’ouvres. ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Modifié — L’agent dev prend tout de suite le travail que tu lui confies, et n’est plus réveillé pour répéter la question d’une session, que la liste et la notification te montrent déjà. ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Modifié — Sur le téléphone, Selo Ops s’ouvre bien plus vite, à la même adresse : il reçoit l’interface construite, compressée (0,8 Mo au lieu de 18,6). ([blueprint](blueprints/2026-12-23-fluid-process.md))
- Corrigé — Une mise à jour qui change des paquets s’installe seule après le merge. Une page ouverte pendant ce temps se recharge, ou dit en français qu’une nouvelle version est là. ([blueprint](blueprints/2026-12-23-fluid-process.md))

## 0.185 — 2026-12-23

- Ajouté — Sessions live : un clic droit sur une session (ou son menu « ⋯ ») propose « Ajouter une note », un rappel pour toi de 280 caractères au plus, bien visible sur sa ligne et sa carte dans la liste, et en entier dans la session ouverte. Tu peux la modifier ou la supprimer ; l’agent ne la voit pas et elle ne bloque aucun merge.

## 0.184 — 2026-12-22

- Modifié — Dashboard Projet : la « File de merge » et la « File de test » se déplient dans la page, au-dessus du tableau qui descend, au lieu de s’ouvrir par-dessus ; repliées, elles tiennent sur une ligne avec leur compte, et chaque branche a ses boutons alignés, « Relire » compris.
- Corrigé — Le bandeau « Mise à jour des plugins selo en échec » ne s’affiche plus à tort après un merge quand un worktree lit les plugins directement dans le dossier de Selo Ops ; une vraie mise à jour en échec s’affiche toujours.
- Ajouté — Dans la conversation d’une session et dans « Répondre », un ticket (« #304 ») et une session (« @identifiant ») s’affichent en pastilles, avec leur statut ou leur état. Dans « Répondre », « # » et « @ » ouvrent une liste pour choisir le ticket ou la session à citer, et « Copier l’identifiant » copie l’identifiant avec son « @ », prêt à coller. ([blueprint](blueprints/2026-12-22-reference-pills.md))

## 0.183 — 2026-12-22

- Corrigé — Une session ouverte après une mise à jour des plugins selo affiche la version qu’elle a vraiment chargée et n’est plus marquée « En retard » à tort. Après un merge, les plugins installés pour un projet sont mis à jour comme les tiens.

## 0.182 — 2026-12-22

- Ajouté — Dashboard Projet : un projet peut passer ses branches finies par une « File de test » (réglage « File de test : Oui » du projet), où tu les testes une à une dans le checkout principal avant le merge, avec « Tester », « Validé », « Signaler un problème » et « Abandonner », et un rappel quand une branche apporte une migration. ([blueprint](blueprints/2026-12-22-test-queue.md))

## 0.181 — 2026-12-22

- Modifié — L’onglet « Écran » du panneau d’une session et « Voir l’écran » de son menu disparaissent, et la barre d’onglets du panneau n’affiche plus de barre de défilement verticale.

## 0.180 — 2026-12-22

- Ajouté — « Lancer une relecture guidée », dans l’onglet « Fichiers » et les menus d’une session, ouvre la relecture fichier par fichier de tout travail terminé, mergé ou non. Tes retours partent à la session, ou à une nouvelle session dans un nouveau worktree quand le travail est déjà mergé, et rien n’est mergé pendant la relecture. ([blueprint](blueprints/2026-12-22-launch-guided-review.md))

## 0.179 — 2026-12-22

- Ajouté — L’agent dev retrouve et lit toutes les sessions de son projet, même celles qu’il n’a pas lancées, sans que tu lui donnes leur identifiant ; celui de Selo Ops consulte aussi les sessions de tous les autres projets, en lecture seule.
- Corrigé — Pendant un merge groupé (« Tout merger »), la session a pour consigne de rester dans le dossier principal, pour ne plus s'arrêter après le premier travail ; si elle en sort quand même, elle dit quels travaux restent, pourquoi, et donne le prompt pour les merger.

## 0.178 — 2026-12-22

- Modifié — Dans la conversation d'un agent dev ou d'un orchestrateur, le message de lancement tient sur une ligne (« Agent dev lancé », « Agent dev relancé » ou « Orchestrateur lancé ») au lieu des longues instructions de Selo Ops, qu'un clic déplie. Ta demande reste affichée en entier.

## 0.177 — 2026-12-22

- Ajouté — En haut de Live, une barre d'onglets montre un projet à la fois : « Tous », puis un onglet par projet coché dans « Projets », avec le nombre de ses sessions à traiter.

## 0.176 — 2026-12-22

- Ajouté — Dans Sessions live, chaque session montre sur sa ligne, sa carte et son détail le temps total pendant lequel Claude a travaillé, sans tes temps de réponse ni les pauses ; il avance en direct pendant un tour.

## 0.175 — 2026-12-22

- Ajouté — Un clic droit sur un agent dev, dans Sessions live, propose « Ajouter une sous-session » : « Nouvelle session » s’ouvre avec le projet et l’agent déjà choisis, et l’agent suit la session comme l’une des siennes.
- Ajouté — Les réglages d’un lancement (la flèche de « Lancer un dev » et des autres boutons qui lancent un dev) ont un menu « Effort » sous « Modèle », de « Faible » à « Maximal » : il vaut pour toute la session de ce lancement, et « Recréer » le reprend ; « Selon Claude Code », par défaut, garde tes réglages.

## 0.174 — 2026-12-22

- Ajouté — Dans « Sessions live », un bouton « Interrompre le tour » à côté du champ de réponse coupe le tour en cours sans arrêter la session, qui attend ton prochain message ; « Envoyer maintenant » est proposé dès que tu écris, à côté de « Mettre en attente », et part en un clic.

## 0.173 — 2026-12-22

- Modifié — L’en-tête d’une session tient sur trois lignes : l’état, le titre et les actions utiles maintenant, puis le projet, la branche et le contexte, puis le type de travail, le modèle et l’étape du ticket, un clic dessus ouvrant le ticket ; le reste se déplie avec « Plus d’infos » ou passe dans « ⋯ ».

## 0.172 — 2026-12-22

- Ajouté — « Message de commit » dans « Réglages du projet » et dans Réglages : les agents écrivent le sujet seul, une ou deux lignes (« Court ») ou tout le détail comme aujourd'hui (« Détaillé », par défaut). La ligne `Spec:` reste là où le projet la porte, et les décisions laissées hors du commit restent dans le rapport de la session.

## 0.171 — 2026-12-22

- Ajouté — Dans Réglages, « Modèles des agents » a un second menu par rôle, l'effort, de « Faible » à « Maximal » (« Selon Claude Code » par défaut) : tu fais réfléchir davantage l'agent qui planifie, par exemple, et moins celui qui exécute. Pour les relectures d'un seul travail, `--effort {niveau}` demande un autre effort, comme `--model` un autre modèle. ([blueprint](blueprints/2026-12-22-effort-per-task.md))
- Ajouté — « Mettre à jour » lance la mise à jour selo d'un projet « En retard » depuis sa carte ou ses réglages, et « Tout mettre à jour » celle de tous dans Réglages ; chaque session attend ton oui avant son commit. Les plugins selo installés se mettent à jour tout seuls après chaque merge, et un échec s'affiche sous l'en-tête. ([blueprint](blueprints/2026-12-22-plugin-publication.md))

## 0.170 — 2026-12-22

- Ajouté — « Verbosité des agents » dans Réglages : tu choisis des réponses concises, normales ou avec explications pour toutes tes sessions, et chaque projet peut garder ce choix (« Hérité ») ou prendre le sien.
- Modifié — « Relecture guidée » remplace « Dev pas à pas » : la session développe et teste seule, puis s’arrête avant le commit pour que tu relises le code fichier par fichier dans Selo Ops. Tu valides, modifies ou commentes chaque fichier dans l’ordre que tu veux, tes retours partent tous ensemble et seuls les fichiers changés depuis ta lecture sont à relire. ([blueprint](blueprints/2026-12-22-guided-final-review.md))
- Modifié — Un ticket lancé qui attend qu'une autre session libère les mêmes specs affiche « En attente », avec le ticket ou la session derrière lequel il attend, au lieu de « Bloqué » ; il n'apparaît plus dans « Écarts à régler » et sa relance n'est plus proposée. Remis en arrière, archivé ou marqué livré, il ne démarre plus ensuite tout seul.

## 0.169 — 2026-12-22

- Ajouté — Dans Sessions live, l'en-tête de chaque projet a un bouton « Bloc-notes » qui ouvre, au-dessus de la page, un texte libre propre à ce projet, enregistré tout seul et retrouvé à la prochaine ouverture.

## 0.168 — 2026-12-21

- Ajouté — Un projet détaché peut garder ses specs, blueprints, mockups et changelog dans son propre dépôt, pour une équipe qui les versionne elle-même : `/selo-flow:setup detached --planning project` n'en sort que les fichiers de selo, et Selo Ops lit ce dossier dans le projet. ([blueprint](blueprints/2026-12-21-partial-detach.md))

## 0.167 — 2026-12-21

- Corrigé — Une session enfant qui travaille directement sur la branche de base reste listée en « Job done » jusqu'à « Archiver », et son ticket passe en « Mergé » dès que son travail est sur la branche de base, même commité dans un tour précédent.

## 0.166 — 2026-12-21

- Corrigé — Une recherche de bug complète désormais, à la demande, le ticket qu'elle a créé (ou un ticket nommé « #N ») : titre et fiche remplacés, une entrée « édité » dans son historique, au lieu de refuser.
- Corrigé — Une session qui sort de son worktree ne disparaît plus un moment de Sessions live : elle reste listée pendant que Claude Code déplace sa conversation.

## 0.165 — 2026-12-21

- Ajouté — Selo Ops compare les versions des plugins selo de chaque session et de chaque projet avec celles développées dans selo-ops : un badge « En retard » sur les sessions à relancer, l'état de la version selo de chaque projet avec `/selo-flow:setup update` à copier, et une section « Plugins selo » dans Réglages. ([blueprint](blueprints/2026-12-21-plugin-versions.md))

## 0.164 — 2026-12-21

- Modifié — « Lancer un dev » se trouve aussi sur la recherche elle-même : dans son détail, son menu « ⋯ » et son clic droit ; le travail confié à l'agent dev emporte maintenant tes relances dans la recherche et sa dernière réponse.

## 0.163 — 2026-12-21

- Ajouté — Quand Selo Ops a un coffre, un projet détaché range ses fichiers selo dans son dossier `Artefacts/{dossier}` du coffre, lisible dans Obsidian ; la synchro de LifeOS les pousse sans jamais les committer ni les mêler à ses notes.
- Ajouté — « Réglages » dans l'en-tête de chaque projet de Sessions live ouvre « Réglages du projet », refait : une section « Où c'est stocké » dit quel fichier garde chaque réglage, un sommaire suit la lecture, chaque réglage a une ligne d'aide, et la branche de base s'y change (le Dashboard Projet perd son « Réglages »). ([blueprint](blueprints/2026-12-21-project-settings-redesign.md))

## 0.162 — 2026-12-21

- Ajouté — Dans « Recherches », « Lancer un dev » confie toute une recherche répondue (sa question, sa réponse et ses propositions de développement en attente, alors notées envoyées) à l'agent dev du projet et archive la recherche.

## 0.161 — 2026-12-21

- Modifié — Le coffre se choisit dans Réglages, section « Coffre » : un seul dépôt GitHub pour LifeOS, rangé dans son dossier LifeOS, et pour les artefacts des projets ; un coffre déjà réglé y voit ses notes déplacées une fois, un nouveau dossier n'est jamais réorganisé. ([blueprint](blueprints/2026-12-21-vault-settings.md))

## 0.160 — 2026-12-21

- Ajouté — Chaque projet LifeOS a son bloc-notes sur sa page : un texte libre, enregistré tout seul pendant que tu écris et retrouvé à chaque visite.
- Ajouté — La roue d'un projet, sur sa carte ou dans sa vue, ouvre « Réglages du projet » : sa configuration selo, son mode attaché ou détaché avec son compagnon, ses réglages selo et, pour un projet détaché, les fichiers que son compagnon garde. ([blueprint](blueprints/2026-12-21-project-settings-dialog.md))

## 0.159 — 2026-12-21

- Ajouté — Ajouter un projet depuis la page Projets, dans un nouveau dossier ou un dossier existant, attaché ou détaché, son setup selo lancé pour toi ; la roue de chaque carte ouvre ses réglages selo. ([blueprint](blueprints/2026-12-21-project-management.md))
- Ajouté — Tous tes projets détachés partagent un seul dépôt compagnon privé, un dossier par projet : `/selo-flow:setup detached` demande l'URL de ce dépôt et le dossier du projet (refusé s'il est déjà pris), et Selo Ops lit les specs, le Journal et les merges du projet dans son dossier. ([blueprint](blueprints/2026-12-21-shared-companion.md))

## 0.158 — 2026-12-21

- Ajouté — `/selo-flow:setup detached` convertit un projet selo existant en projet détaché : ses fichiers selo passent dans le dépôt compagnon privé et un seul commit les retire du projet, refusé tant qu'un worktree est ouvert ou qu'une entrée attend dans « File de merge ».

## 0.157 — 2026-12-21

- Ajouté — Un projet d'équipe peut désormais être « détaché » : les fichiers de selo (specs, blueprints, changelog, instructions) vivent dans un dépôt privé `.selo/` à part, l'équipe ne voit rien de selo dans son historique, et Selo Ops lit ses specs, son Journal et ses merges comme pour un autre projet. ([blueprint](blueprints/2026-12-19-detached-project.md))
- Corrigé — Une session parente (orchestrateur ou agent dev) qui relayait la question d'une session enfant n'attend plus une seconde réponse : dès que tu réponds dans l'enfant, Selo Ops lève sa question et lui transmet la réponse quand il la connaît.

## 0.156 — 2026-12-19

- Ajouté — « Dev pas à pas » dans « Nouvelle session » : la session présente son plan de fichiers, puis écrit un fichier à la fois, que tu lis, modifies ou commentes dans un éditeur façon VS Code avant de le valider ; ses réglages sont dans Réglages › Éditeur de code. ([blueprint](blueprints/2026-12-19-advanced-dev-mode.md))

## 0.155 — 2026-12-19

- Modifié — Les plugins selo (selo-flow, selo-feed et le serveur MCP selo-ops) vivent désormais dans le dépôt de Selo Ops : un bug de selo part à l'agent dev de selo-ops, et non plus à celui de webapp-factory.

## 0.154 — 2026-12-19

- Modifié — Le statut d'un ticket suit désormais sa session : une session qui cite « #n » ou reprend son worktree s'y rattache, chaque développement lancé a son ticket, déplacer une carte agit sur la session, et « Écarts à régler » liste tout ce qui n'est plus aligné, réglable en un clic.
- Modifié — Un ticket et sa session suivent les mêmes quatre étapes, « Cadrage », « Construction », « Review » et « Mergé », affichées sur la carte, dans son détail et dans Sessions live ; « Prêt à merger » disparaît, et glisser un ticket de « Review » vers « Construction » envoie une correction à sa session (« 2e passage »).
- Ajouté — Une review attendue se lit dans l'étape « Review » : le ticket passe en ambre avec « Relire », Sessions live montre les points à changer (avec « Plutôt… »), le code à commenter ligne par ligne et « Demander des corrections » ; le merge reste « Retenu » tant que la review n'est pas validée, et un travail retiré de la file n'est plus lu « Mergé ».
- Ajouté — Chaque projet a son réglage « Revue » : « Fonctionnel » (seule la review fonctionnelle t'arrête, un travail qui touche la base, les droits ou les données attend toujours ta review, sans code montré) ou « Fonctionnel + dev » ; « Avancé » regroupe les neuf réglages du flux, dont « Merge : Seul quand rien n'attend », où Selo Ops merge lui-même les travaux prêts.

## 0.153 — 2026-12-18

- Corrigé — « Ouvrir ici » affiche désormais en plein écran tes apps locales lancées par Selo Ops, même quand elles refusent d'habitude de s'afficher dans une autre page ; le message de refus ne reste que pour les autres apps.

## 0.152 — 2026-12-18

- Corrigé — Dans « Apps », « Ouvrir ici » sur une app qui refuse d'être affichée dans une autre page dit pourquoi et propose « Ouvrir dans le navigateur », au lieu d'un cadre vide « localhost a refusé de se connecter ».

## 0.151 — 2026-12-17

- Ajouté — Dans « Apps », « Ouvrir ici » affiche une app lancée en plein écran dans Selo Ops, « Fermer » ramène aux apps ; « Ouvrir dans le navigateur » l'ouvre toujours dans le navigateur par défaut.

## 0.150 — 2026-12-17

- Corrigé — Dans l'application de bureau, « Ouvrir » sur une app de l'espace « Apps » (et l'adresse d'un serveur) ouvre enfin l'app dans le navigateur par défaut, comme les liens d'artefacts.

## 0.149 — 2026-12-17

- Ajouté — Un nouvel espace « Apps », avant Code et LifeOS, lance tes apps sur le checkout principal de leur projet : chaque carte démarre l'app avec ce dont elle a besoin, l'ouvre et l'arrête, et « Gérer les apps » choisit celles à afficher, leur nom et leur description. ([blueprint](blueprints/2026-12-17-app-launcher.md))

## 0.148 — 2026-12-16

- Modifié — La dictée n'occupe plus que la moitié des cœurs du processeur : la machine reste fluide pendant la transcription, à la même vitesse avec un whisper.cpp sur carte graphique, un peu plus lente avec un whisper.cpp sur processeur seul.

## 0.147 — 2026-12-16

- Ajouté — « Archiver les livrés », dans l'en-tête de la colonne « Livré » du Dashboard Projet, range d'un coup tous les tickets livrés dans « Archivé » ; les tickets archivés ne sont plus relus avec le tableau ni réouverts tout seuls, on les retrouve en dépliant « Archivé ».

## 0.146 — 2026-12-14

- Corrigé — L'agent dev d'un projet lit une recherche ou toute autre session de son projet : donnez-lui son identifiant en demandant de la développer, il crée les tickets et lance le développement sans que vous recopiiez sa conclusion.

## 0.145 — 2026-12-14

- Modifié — Les fichiers d'une session comptent aussi ceux de ses commits, et plus seulement ceux écrits par Write ou Edit : l'onglet « Fichiers », son compteur, la liste des sessions et les diffs montrent le même ensemble.

## 0.144 — 2026-12-13

- Corrigé — Selo Ops consomme nettement moins de processeur quand l'application est ouverte, et l'envoi d'une image n'attend plus plusieurs secondes derrière les rafraîchissements de la page.
- Corrigé — L'agent de dev lit la « File de merge » en quelques secondes au lieu de bloquer tout Selo Ops plusieurs minutes, et une session reprise après un arrêt du PC ne reste plus « Attend ta réponse » sur une question que plus personne n'attend.

## 0.143 — 2026-12-13

- Corrigé — Une session enfant terminée est archivée automatiquement une fois son travail mergé et la session consultée, même si Selo Ops a redémarré entre-temps ; celles restées bloquées dans « Job done » le sont aussi.

## 0.142 — 2026-12-11

- Ajouté — La page Stats affiche l'espace disque occupé par Selo Ops, au total et par poste : pièces jointes, base de données, worktrees des projets, builds, installateurs et journaux.
- Ajouté — Dans « Où lancer ? » d’une action suivante, on peut la confier à l’agent dev du projet ou la lancer dans un orchestrateur ; une sous-session de l’agent dev ou d’un orchestrateur y retourne par défaut.
- Ajouté — Selo LifeOS : un sélecteur « Code · LifeOS » dans l'en-tête ouvre ton espace personnel, avec Aujourd'hui, tes to-do (échéances, répétitions et rappels sur tous tes appareils), tes Areas et projets, tes liens favoris et tes notes Markdown, rangées dans ton coffre GitHub privé et lisibles dans Obsidian. ([blueprint](blueprints/2026-12-11-lifeos.md))
- Ajouté — L'agent dev gère entièrement les tickets (statut, taille, échéance, suppression, approfondissement) et merge depuis sa conversation, ou seul les PR « Prêt » quand « Merge automatique » est activé dans « Réglages du projet » ; ses appels à Selo Ops s'affichent en français dans le fil. ([blueprint](blueprints/2026-12-11-mcp-tools.md))
- Corrigé — Une « Autre réponse » à une question en attente se valide avec Entrée, comme un choix : elle part seule pour une question unique ou une série complète, sinon la question suivante sans réponse s'affiche.
- Modifié — Le menu d’une session d’un plugin périmé propose « Recréer · Réexécuter » ou « Recréer · Continuer dans une nouvelle session » : la session écrit d’abord sa passation, et la nouvelle reprend le travail là où l’ancienne s’était arrêtée.
- Modifié — L'agent dev crée désormais un ticket (dev ou bug) puis le lance avant de développer ou de corriger ce que la personne lui demande ; une revue, une analyse, une question ou une recherche n'en crée pas.
- Ajouté — Un ticket se lance aussi en mode « Orchestrateur » : une session le découpe et lance chaque partie en sous-session, que la carte et le détail du ticket suivent jusqu'au merge, même sans agent dev. ([blueprint](blueprints/2026-12-11-ticket-orchestrator.md))

## 0.141 — 2026-12-11

- Ajouté — Une session écrite par une ancienne version du plugin se recrée d'un clic droit, « Recréer avec le plugin à jour » : l'ancienne est archivée et la nouvelle reprend sa demande, son nom, son épingle et sa place sous le même orchestrateur ou agent dev.

## 0.140 — 2026-12-11

- Corrigé — Un ticket confié à l'agent dev ne reste plus sans issue : quand sa session ne démarre pas, la carte dit pourquoi (l'agent attend ta réponse, est en pause, ou n'a rien lancé) et propose d'ouvrir l'agent ou de relancer, même remise en « Accepté » ; elle repasse « En cours » dès que sa session démarre.

## 0.139 — 2026-12-11

- Ajouté — Un clic sur la miniature d'une image jointe (réponse, fil de la conversation, ticket) l'ouvre en grand par-dessus la page ; Échap, « Fermer » ou un clic à côté la referme.
- Modifié — L'agent dev et les orchestrateurs ne forcent plus la fastlane : pilot choisit la voie, et le réglage « Forcer pilot en fastlane » disparaît. Deux travaux sur la même fiche de spec s'enchaînent au lieu de tourner en parallèle, et chaque projet donne sa propre branche de base à ses lancements.
- Ajouté — Un clic droit sur un ticket du tableau propose « Copier l'id », qui copie « #123 » ; dans le fil d'une session, chaque « #123 » qui désigne un ticket du projet devient un lien qui ouvre ce ticket.

## 0.138 — 2026-12-10

- Ajouté — L’agent dev d’un projet gère lui-même les tickets de son projet sur ta demande : il les liste, en crée, modifie leur titre, leur fiche ou leur statut (« À trier », « Accepté », « Archivé ») et lance leur travail. ([blueprint](blueprints/2026-12-10-ticket-tools.md))

## 0.137 — 2026-12-10

- Ajouté — Les orchestrateurs et les agents dev pilotent leurs sessions enfants par des outils Selo Ops dédiés (lister, lancer, répondre, enchaîner, confier, rechercher), limités à leurs propres enfants ; sans le plugin selo à jour, ils le signalent en une ligne et ne lancent rien. ([blueprint](blueprints/2026-12-10-orchestrator-tools.md))

## 0.136 — 2026-12-10

- Corrigé — Dans Sessions live, le menu « ⋯ » d’un agent, sa confirmation « Réinitialiser » ou « Désactiver » et l’éditeur de logo d’un projet s’affichent au-dessus de tout, entiers dans la fenêtre, et restent cliquables même quand la souris quitte la ligne.

## 0.135 — 2026-12-10

- Modifié — Chaque session porte un titre stable partout où Selo Ops la nomme (Sessions live, Projets, Stats, notifications, tickets) : son nom, numéro de ticket en tête, sinon son ticket, son blueprint ou sa première demande sans commande ni options ; une nouvelle demande ou réponse ne la renomme plus. ([blueprint](blueprints/2026-12-10-session-title.md))

## 0.134 — 2026-12-10

- Ajouté — Sur Sessions live, l'en-tête de chaque projet passe sur deux lignes, avec à droite les accès rapides « Dashboard » et « Serveur » : ce dernier montre l'état des serveurs du projet par un point de couleur et ouvre ses seuls serveurs dans une fenêtre, à la place du Dashboard Projet.

## 0.133 — 2026-12-10

- Modifié — Les agents dev et orchestrateurs ne sont plus réveillés pour une fin d'enfant sans suite : Selo Ops l'affiche lui-même sous la carte (récap, commit, « en file de merge ») et dans les notifications ; un agent dev dont le contexte dépasse 120k passe la main à un successeur qui reprend ses enfants et ses travaux enchaînés.
- Ajouté — Quand une session attend la réponse à une question, le champ « Répondre » reste utilisable : le texte envoyé répond aux questions encore sans réponse, les choix déjà cochés gardés.

## 0.132 — 2026-12-10

- Corrigé — Le moniteur de bugs n'analyse plus les sessions de Selo Ops lui-même (agent dev, orchestrateurs, recherches, recettes, merges) et reçoit des événements plus courts ; « Forcer pilot en fastlane » ne touche plus un merge, et une version publiée après minuit porte la date du jour.

## 0.131 — 2026-12-08

- Corrigé — Les sessions lancées par un orchestrateur ou un agent dev portent un nom court en français, numéro de ticket en tête, au lieu de leur demande technique tronquée ; les sous-agents affichent leur vrai type.
- Corrigé — Une PR marquée « Merging… » alors qu'aucun merge ne tourne affiche aussitôt « Merge interrompu » et revient dans « File de merge », où « Lancer le merge » la relance, au lieu de rester bloquée dix minutes hors de la file.

## 0.130 — 2026-12-08

- Corrigé — Les questions posées en parallèle par une session forment une seule série d'onglets, envoyée d'un coup, et une question dont le délai de Selo Ops est passé reste lisible au lieu d'un bloc vide.
- Ajouté — La cloche du header règle directement « Ne pas déranger » et le volume des sons, enregistrés aussitôt ; une petite lune sur la cloche signale que les sons sont coupés.
- Modifié — L’agent dev lance une revue, une analyse ou une question sans pilot ni fastlane forcé (une recherche part dans « Recherches »), attend la fin d’un travail ouvert qui touche la même fiche de spec ou la même version de plugin avant d’en lancer un autre, et ne reçoit plus que ses règles essentielles à chaque événement ; un merge passe par le merge de selo, la nouvelle version suivant dans un commit à part, et la commande de « Nouvelle session » écrit ses options sous la forme --option.
- Modifié — Dans la fiche de questions, chaque point porte la marque de son type (décision en indigo avec une balance, question en cyan avec un point d’interrogation), et le point en cours se détache en carte relevée de sa couleur, titre en gras.
- Modifié — En mode téléphone, une question ou une permission attend désormais votre réponse dans Selo Ops jusqu'à près de 24 h au lieu de 9 min 30 avant de revenir à Claude Code (avec selo-feed 3.8 ou plus récent).
- Corrigé — Une session de merge, un train surtout, affiche chacun des commits qu'elle a mergés et son commit de version, chaque worktree avec son commit ; la démo lit les PR validées de chaque projet au lieu d'un message d'erreur.

## 0.129 — 2026-12-08

- Ajouté — Les worktrees mergés sont nettoyés automatiquement toutes les 10 minutes et quelques secondes après chaque merge ; le Dashboard Projet affiche discrètement combien ont été supprimés et la place libérée, et un réglage permet de couper ce nettoyage.
- Corrigé — Sessions live : replier la ligne « Recherche » ou « Recette » d’un projet cache désormais toutes ses sessions, épinglées comprises ; son compte et ses badges restent affichés.
- Ajouté — Une recette terminée propose « Générer les tickets » : chaque contrôle KO ou bloqué devient un bug (ou un dev) à cocher, renommer puis créer d'un coup dans « À trier », sans doublon avec les tickets déjà créés.
- Modifié — La page « Serveurs » se lit d'un coup d'œil : une ligne compacte par checkout avec l'état et le port de chaque composant, le checkout principal et ceux qui tournent en tête, les checkouts au repos repliés et les projets sans rien à lancer regroupés sur une ligne en bas.
- Ajouté — Un ticket peut porter une échéance, posée dans « Nouveau ticket » ou dans son détail : sa carte l’affiche (« aujourd’hui », « demain », « 12 déc. »), « En retard » en rouge une fois passée, et le filtre « En retard » du tableau montre d’un coup les tickets en retard.

## 0.128 — 2026-12-07

- Modifié — Dans Sessions live, le « + » d'un bloc projet ouvre la fenêtre « Nouveau ticket » de ce projet, comme dans son Dashboard Projet ; son lien « Session libre… » ouvre « Nouvelle session » avec le texte déjà tapé.
- Ajouté — Dans Sessions live, un chevron au début de l'en-tête d'un projet replie son bloc à son seul bandeau, sans le retirer du filtre ; le pli de chaque projet est retenu dans le navigateur.
- Ajouté — Dans la fenêtre des fichiers d'une session, un clic molette sur un onglet le referme, comme son « × ».
- Modifié — La recette se reconnaît à une fiole au lieu d’une coche, partout où elle se montre : sur le lanceur du Dashboard Projet, l’agent recette, les sessions de recette et l’onglet « Recette ».
- Ajouté — La page « Serveurs » filtre ses projets avec la même liste « Projets » que Sessions live (décocher un projet le masque sur les deux pages) et chaque projet se replie sur son en-tête d'un clic sur son chevron.
- Modifié — Dans la liste et les cartes de Sessions live, l'étiquette « worktree présent · {nom} » laisse place au seul sapin : normal quand le worktree est présent, grisé et barré quand il est supprimé ; son infobulle donne l'état, le nom, la branche et le dossier.

## 0.127 — 2026-12-07

- Ajouté — Un agent dev confie à l'agent dev d'un autre projet le travail dont le code vit là-bas, et « Lancer la correction » envoie un bug de selo à l'agent dev de webapp-factory : le ticket garde son numéro et suit le travail jusqu'à sa File de merge.

## 0.126 — 2026-12-07

- Corrigé — En vue Cartes, « {N} archivées » sous un agent ou une recherche affiche bien les sous-sessions archivées, grisées et en dernier, comme en vue Liste.
- Corrigé — Dans l'app de bureau, la dictée obtient le micro sans demande de la fenêtre ; quand Windows bloque le micro, le message dit d'ouvrir Paramètres › Confidentialité et sécurité › Microphone, et sans micro branché, il dit « Aucun micro détecté. Branche un micro puis réessaie. » partout.

## 0.125 — 2026-12-03

- Modifié — Dans « Ce qui est attendu », la question et le sujet du commit se lisent toujours en entier, les onglets et les boutons restent en vue pendant que les options défilent, et le bord haut du dock se tire pour régler sa hauteur, sur PC comme sur téléphone.
- Ajouté — Dans « Réglages du lancement », « Me griller avant » te fait poser les questions métier avant de coder, pour ce lancement seulement : elles arrivent dans la session du dev, qui attend ta réponse dans Sessions live.
- Modifié — Dans Sessions live, pendant un merge, les sessions dont il merge le travail n'apparaissent plus en double : seule leur ligne sous le merge reste. Celles qui attendent ta réponse ou qui retravaillent gardent leur propre ligne.
- Ajouté — Dans Sessions live, « Questions à plat » demande à une session ses décisions et ses questions ouvertes sous forme de fiche : tu valides ou réponds point par point, tu en discutes dans des sous-sessions qui proposent une conclusion, puis tu renvoies tes réponses à la session en un seul message.
- Modifié — Dans Sessions live, un clic droit (ou un appui long au téléphone) sur une session ouvre un menu avec ses actions, dont « Copier l'identifiant » et « Archiver ». Les boutons qui apparaissaient au survol d'une ligne étroite disparaissent : l'âge reste visible.

## 0.124 — 2026-12-03

- Modifié — Dans une session, la zone de réponse tient en une bande fine : la question n'est plus répétée et le champ grandit avec ton texte, ce qui laisse la place à la conversation. Le mode zen garde sa marge en haut et s'ouvre aussi avec Ctrl+F11, même depuis un champ de texte.
- Ajouté — Un onglet « Serveurs » montre les serveurs de dev et les services de chaque projet, checkout par checkout : leur état, qui les a lancés et leur journal ; on les démarre, relance ou arrête d'un clic, on reprend ceux lancés depuis un terminal, et « Garder lancé » les relance seuls s'ils plantent. L'onglet compte les serveurs plantés. ([blueprint](blueprints/2026-12-03-servers.md))
- Modifié — Dans la conversation d'une session, ce que tu n'as pas tapé (rapport d'un sous-agent, message d'une autre session, événements de Selo Ops) n'est plus une carte « Toi » : c'est une ligne discrète, repliée, regroupée quand il y en a plusieurs d'affilée, qui signale un échec et se déplie d'un clic ou au clavier.

## 0.123 — 2026-12-03

- Modifié — Dans Sessions live, les recherches s’affichent imbriquées sous leur ligne « Recherche », avec le retrait et le trait de liaison des sous-sessions de l’agent dev, en Liste, en Cartes et sur téléphone.
- Modifié — Sessions live met la conversation au centre : ce qui est attendu, l'action suivante et la réponse restent en bas, dans un bloc repliable, sous un en-tête compact ; le panneau de droite se replie en une barre d'icônes, la note ne s'écrit plus (seul « Effacer » reste) et « Renommer » est à portée sur chaque ligne et chaque carte.
- Modifié — La taille d'un ticket se voit à sa couleur dans le Dashboard Projet, du plus léger (S) au plus lourd (XL), et ses parts de quota se teintent selon leur poids. Les nouvelles estimations suivent le temps réel des agents : S moins de 15 min, M 15 à 30 min, L jusqu'à 1 h, XL au-delà, avec une part hebdomadaire bien plus basse ; les estimations déjà écrites ne changent pas.

## 0.122 — 2026-12-03

- Corrigé — Un lien d'artefact claude.ai s'ouvre enfin d'un clic : dans une grande fenêtre du navigateur (un nouvel onglet sur téléphone), et dans l'app de bureau dans ton navigateur par défaut, déjà connecté à claude.ai.

## 0.121 — 2026-12-02

- Corrigé — Les orchestrateurs, l'agent dev et le moniteur de bugs répondent de nouveau en français après une longue session : chaque message que Selo Ops leur envoie le leur rappelle.
- Corrigé — Dans la fenêtre de l'app de bureau, « Par projet » n'affiche plus « Notifications bloquées par le navigateur » : les notifications y sont celles de Windows, selon les mêmes choix par projet.
- Modifié — L'onglet « Bugs » disparaît de l'en-tête avec sa page : son adresse ouvre Sessions live, et les bugs du moniteur restent visibles dans son fil, sur sa pastille et dans les tickets.
- Corrigé — Quand un message ou un événement relance une session (agent dev, orchestrateur ou autre), elle reste à sa place dans la liste, « En cours », avec ses sous-sessions sous elle ; elle ne disparaît plus le temps de la reprise.
- Modifié — Dans Sessions live, une recherche ou une recette épinglée reste en tête de son groupe « Recherche » ou « Recette », même replié, et les sessions du groupe s'affichent sur une carte neutre avec seulement un liseré coloré.
- Ajouté — Dans la conversation d'une session, une autre session citée par son identifiant (complet ou court) s'affiche en pastille avec le début de son titre ; un clic l'ouvre.
- Corrigé — Un ticket ne reste plus sur « Merging… » quand aucun merge ne tourne : il affiche « Merge interrompu » et se relance depuis « File de merge », ou « Déjà mergé » si son travail est déjà sur la branche de base. Il suit aussi le travail de son worktree quand une autre session l'a enregistré à nouveau, au lieu de passer « Bloqué ».

## 0.120 — 2026-12-01

- Modifié — Une seule règle pour tout ce qui attend ta réponse : question, permission, commit ou propositions à valider ont le même « J'ai lu », le même son et disparaissent d'eux-mêmes une fois répondus ailleurs ; les notifications correspondantes passent en lues de la même façon.
- Ajouté — Une nouvelle page « Livraisons » liste ce qui a été livré chaque jour, projet par projet : les versions, chaque entrée du changelog avec son commit, son ticket et sa session, sur les 30 derniers jours et plus à la demande.
- Ajouté — « Nettoyer » sur le Dashboard Projet supprime d'un clic les worktrees dont le travail est déjà mergé, avec leur branche, et dit la place libérée ; un merge supprime aussi lui-même ses worktrees et signale ceux qu'il n'a pas pu retirer.
- Corrigé — Les sessions mortes sans clôture depuis plus de 7 jours ne restent plus ouvertes dans Selo Ops : elles passent en terminées au démarrage puis chaque jour, et les fichiers des worktrees supprimés depuis plus de 24 heures sont nettoyés, ce qui allège la lecture.
- Ajouté — Près de la limite du quota de 5 heures ou hebdomadaire (seuil réglable dans « Réglages », 90 % par défaut), Selo Ops ne lance plus de session de lui-même et l'en-tête l'annonce ; un lancement fait à la main demande confirmation.

## 0.119 — 2026-11-30

- Corrigé — Un build de l'interface, de l'API ou de l'app de bureau en échec s'affiche en rouge sous l'en-tête (« Build {cible} en échec, l'ancien build est servi »), avec un clic pour voir l'heure, le code et les dernières lignes d'erreur ; un merge qui casserait le typage ne s'applique plus tant qu'il n'est pas corrigé dans son worktree.
- Corrigé — Les états des sessions ne restent plus figés : une question répondue ou une session arrêtée ne garde plus sa question ni son attente, une session terminée sans pouvoir se fermer repasse en « Tour terminé », et une réponse envoyée juste avant un redémarrage de Selo Ops n'est plus perdue ni bloquée.

## 0.118 — 2026-11-30

- Corrigé — Les sessions livrées avant la correction des arrêts de livraison n'affichent plus « Arrêtée » : elles gardent leur état (« Job done », « Tour terminé »).
- Corrigé — Les anciennes sessions terminées sans être closes (sessions de test, workers) ne reviennent plus parmi les sessions ouvertes : seule une session lancée par Selo Ops en CLI, active dans les 7 derniers jours, reste ouverte quand son process s'arrête avant la fin de son travail.

## 0.117 — 2026-11-30

- Corrigé — Dans Sessions live, l'agent dev et le moniteur de bugs ne s'affichent plus « Fermé » entre deux tours ni pendant qu'une réponse les relance : leur ligne garde l'état de leur session (« En attente », « Job done », « En cours »), « Fermé » restant pour une session archivée ou disparue.
- Modifié — Dans Sessions live, le chevron sous une session replie aussi les worktrees d'un merge (« 7 worktrees »), en liste comme en cartes, et le repli de chaque session est mémorisé dans le navigateur, même après un rechargement.
- Corrigé — Une session terminée côté Claude Code sans avoir fini son travail (pas de JOB DONE, par exemple une session CLI dont le processus s'arrête en plein travail) reste parmi les sessions ouvertes au lieu de passer dans « Fermées », et les événements de ses sessions filles lui parviennent à sa reprise au lieu d'être perdus.
- Corrigé — Une session arrêtée automatiquement par son merge garde son état (« Job done », « Tour terminé ») avec son badge « worktree supprimé », au lieu de s'afficher en rouge « Arrêtée depuis Selo Ops ».
- Ajouté — La cloche ouvre un centre de notifications : les 50 dernières, un clic ouvre la session, et le choix de ce qui notifie se fait projet par projet.
- Ajouté — Dans Sessions live, tu fixes l'ordre des projets en glissant les projets dans « Projets affichés » (ou Alt+↑ / Alt+↓ au clavier), il s'applique aux groupes « Par projet » et revient par défaut avec « Tout remettre par défaut ».
- Corrigé — Sessions live ne recharge plus 4,6 Mo toutes les 5 s : la liste ne garde que les sessions ouvertes et celles archivées depuis moins de 3 jours (réglable dans « Réglages »), le détail d'une session et les archives plus anciennes se chargent quand tu les ouvres.

## 0.116 — 2026-11-30

- Ajouté — Le Dashboard Projet a des « Réglages » où choisir la branche de base du projet parmi ses branches locales : elle est écrite dans son selo.yaml, signalée « modifié, à commiter », et les merges, PR et le journal la suivent aussitôt.
- Corrigé — Une session de merge, simple ou train de release, s'affiche désormais sous l'agent dev du projet dans Sessions live, avec ses worktrees en sous-lignes, au lieu d'apparaître à la racine du bloc du projet.
- Modifié — Le réglage « Délai avant Claude Code » disparaît : une question ou une permission attend ta réponse dans Selo Ops ou sur le téléphone aussi longtemps que le plugin le permet (9 min 30 aujourd’hui), sans compte à rebours ; « Répondre dans Claude Code » rend toujours la main au dialogue.
- Corrigé — Un orchestrateur qui relaie la question d'une session petite-enfant ne reste plus « Attend ta réponse » une fois cette question répondue ; et une question posée dans le texte seul d'une session peut maintenant être marquée « J'ai lu ».
- Modifié — « Approfondir (recherche) » sur une idée qui a déjà eu sa recherche poursuit cette même session, avec tout son contexte ; si elle n'existe plus, la nouvelle recherche s'affiche sous la première, marquée « Suite de », et la première pointe vers sa suite.
- Modifié — Les sessions de recherche portent un titre qui dit leur sujet dans la liste et leur détail : « Recherche · #n titre » pour un ticket, « Recherche · … » pour une question, « Retour de bug · … » pour un signalement.
- Ajouté — Selo Ops joue un son quand une session attend ta réponse, finit son travail ou s'arrête sans toi : chaque son se choisit, se teste et se coupe dans « Réglages » › « Sons », avec un volume et un « Ne pas déranger » partagés par tous tes appareils.

## 0.115 — 2026-11-30

- Modifié — Une idée devient un ticket dev dès qu'elle est lancée en dev ou acceptée depuis « À trier », son historique disant pourquoi ; un bug, un dev ou une idée déplacée ailleurs gardent leur type.

## 0.114 — 2026-11-30

- Corrigé — Lancer un merge arrête les sessions terminées de ses worktrees, pour que le merge puisse supprimer le worktree ; chaque session dans un worktree affiche son nom avec « worktree présent » ou « worktree supprimé ».

## 0.113 — 2026-11-30

- Ajouté — Une session de merge (un merge seul ou un train) se range à la racine de la liste, avec une ligne par travail mergé (titre, ticket, étape) et son avancement « 1/3 » ; son détail montre l’avancement et la chronologie du merge.

## 0.112 — 2026-11-27

- Ajouté — Le lancement d'un ticket propose « Sur le checkout (main) » pour une mise à jour rapide sans worktree, signalé par un avertissement ; une session qui travaille directement sur la branche de base porte un badge à son nom dans la liste et le détail.
- Ajouté — Un message en attente sous la conversation d'une session au travail a désormais « Envoyer maintenant » : il interrompt le tour en cours et envoie tout de suite les messages en attente, dans l'ordre, avec leurs fichiers.

## 0.111 — 2026-11-24

- Ajouté — « J'ai lu » sous les propositions d'une recherche « À valider » : la session sort des sessions à traiter et repasse au calme, ses propositions restent à accepter ou refuser ; une nouvelle proposition la remet « À valider ».
- Corrigé — Une session dont la reprise s'est perdue, comme un agent dev ou le moniteur de bugs « Arrêté », accepte de nouveau une réponse ou sa réactivation au bout de deux minutes au plus, sans redémarrer Selo Ops.

## 0.110 — 2026-11-24

- Ajouté — Dans la conversation d'une recherche de bug, un bouton « Voir le bug #{n} » sous le message qui qualifie le bug ouvre son ticket dans le Dashboard Projet, un bouton par bug signalé.
- Modifié — Le bouton qui ouvre le Dashboard Projet d'un projet, dans la liste des sessions, affiche « Dashboard » à côté de son icône : plus grand, plus facile à cliquer (l'icône seule sur téléphone).
- Modifié — Désactiver ou réinitialiser l’agent dev d’un projet demande maintenant une confirmation, « Annuler » par défaut, et l’interrupteur des lignes d’agents est plus petit : un clic de travers ne coupe plus l’agent.
- Ajouté — « J'ai lu » à côté d'une question en attente : la session ne s'affiche plus en orange ni ne compte parmi celles à traiter pour cette question, tout en restant possible d'y répondre ; une nouvelle question la remet en orange.
- Modifié — Dans Sessions live, la zone « Répondre » du détail redevient une simple zone de texte pour toutes les sessions, agent dev et orchestrateurs compris : on écrit et on envoie (fichiers joints, dictée et message en attente gardés), sans choix « Dev maintenant », « Idée », « Bug », « À faire » ni « Recette » ; et la liste n'affiche plus « Rien d'attendu » quand une session n'attend rien.
- Ajouté — Une recherche peut mettre à jour un ticket existant (dev, idée ou bug) quand tu le lui demandes, par exemple pour compléter une idée après l'avoir approfondie ; son historique indique « Modifié · par la recherche » avec un lien vers la session.
- Ajouté — « Analyser le prompt » du « Nouveau ticket » lit aussi les captures et images jointes à ta saisie, et s'en sert pour proposer le type, le titre et la fiche (les étapes d'un bug).

## 0.109 — 2026-11-24

- Corrigé — L'agent dev et le moniteur de bugs ne perdent plus Selo Ops quand il change de port : chaque message de Selo Ops leur donne son adresse actuelle, et un agent au repos est prévenu tout seul du changement.

## 0.108 — 2026-11-24

- Corrigé — Un retour de bug fait depuis une session crée désormais son ticket dans le Tableau de Selo Ops, quel que soit le projet de la session, qui reste nommé sur le ticket avec un lien vers elle.
- Corrigé — Une session dont la question a reçu sa réponse par un prompt tapé dans Claude Code, plutôt que par la boîte de dialogue, ne reste plus « Attend ta réponse » : elle passe à son état réel (« Job done », « Tour terminé »…) et accepte de nouveau une réponse ; de même pour une permission.

## 0.107 — 2026-11-24

- Ajouté — Tu peux écrire à une session pendant qu'elle travaille : ton message s'affiche « En attente » sous la conversation, annulable, et part comme sa réponse dès la fin de son tour, plusieurs messages ensemble et dans l'ordre.
- Corrigé — Un retour de bug n'est plus clos avant que sa recherche ait répondu : son ticket porte enfin la fiche du bug qualifié. Une session dont le process est mort sans finir (un agent dev figé) repasse « Tour terminé » après 10 minutes et reçoit de nouveau ses travaux.

## 0.106 — 2026-11-24

- Ajouté — Sur le Dashboard Projet, les colonnes « À trier » et « Livré » se replient chacune en une bande étroite avec leur nombre de cartes ; ce choix est gardé dans ce navigateur.
- Ajouté — Ctrl + D rouvre, depuis n'importe quelle page, le dernier Dashboard Projet ouvert ; la combinaison se règle dans Réglages › Raccourcis, comme celle de la bascule.
- Ajouté — Dans le Dashboard Projet, une poignée entre le tableau et le détail d'un ticket règle sa largeur en la glissant ; la largeur choisie est gardée dans ce navigateur.
- Ajouté — Une session de recherche qui a noté un bug affiche en haut de son détail un lien vers ce bug, qui l'ouvre dans « Bugs ».

## 0.105 — 2026-11-24

- Corrigé — Un agent dev ou un orchestrateur à qui tu as répondu après une question reçoit de nouveau ses événements et les tickets lancés : il ne reste plus bloqué « déjà répondu » jusqu'au redémarrage de l'API.

## 0.104 — 2026-11-24

- Corrigé — Un ticket « En cours » dont rien ne s'occupe (aucune session lancée, session terminée sans rien à merger ou introuvable) s'affiche « Bloqué » avec sa raison et se relance ou s'archive ; une session passée dans un worktree n'est plus perdue, ni son travail livré détaché de son ticket.

## 0.103 — 2026-11-23

- Corrigé — Après un lancement depuis l'entrée « Nouveau ticket » du Dashboard Projet, son champ revient à une ligne, même s'il avait été agrandi à la main.

## 0.102 — 2026-11-23

- Modifié — En mode « Auto », l'entrée « Nouveau ticket » du Dashboard Projet propose un seul bouton « Analyser le prompt » ; la proposition de Claude (type, raison, titre, fiche, boutons) s'affiche ensuite dans sa propre carte sous le texte envoyé, figé, avec « Modifier et relancer ».

## 0.101 — 2026-11-23

- Corrigé — Un lien d'artifact claude.ai dans une conversation s'ouvre directement dans un nouvel onglet, sans la fenêtre « claude.ai ne peut pas être affiché dans Selo Ops ».
- Modifié — Dans l'entrée « Nouveau ticket » du Dashboard Projet, l'analyse Auto affiche son coût en tokens à côté de sa proposition, dès son retour.
- Ajouté — Un ticket du Dashboard Projet prend des pièces jointes : images collées (Ctrl+V), fichiers de tout type glissés ou choisis, affichés en vignettes ou en liens, retirables, et transmis à la session que son lancement démarre.

## 0.100 — 2026-11-23

- Modifié — En haut du Dashboard Projet, une seule entrée « Nouveau ticket » : tu écris le ticket, puis tu le crées (« Créer le ticket ») ou tu le confies tout de suite à l’agent dev avec « Lancer un dev » et ses réglages (lane, modèle, options) ; l’analyse Auto se relit dans l’entrée, et « Session libre… » ouvre la fenêtre « Nouvelle session ».

## 0.99 — 2026-11-23

- Ajouté — Le chevron des réglages de lancement (modèle, un seul commit, sans test navigateur…) s’ouvre désormais sur chaque bouton qui lance un dev : « Action suivante » d’une session, « Oui » d’une proposition de recherche, « Créer et lancer » d’un nouveau ticket, « Confier la correction » d’une recette, et « Dev maintenant » ou « Bug » du champ de l’agent dev ; une idée se lance directement avec « Lancer un dev ». ([blueprint](blueprints/2026-11-23-launch-menu-everywhere.md))

## 0.98 — 2026-11-23

- Ajouté — Un ticket, quel que soit son type, se supprime depuis sa carte du tableau ou son détail dans le Dashboard Projet, après confirmation ; une session lancée pour lui continue, sans lien vers le ticket.

## 0.97 — 2026-11-23

- Corrigé — Les menus déroulants (statut d’un ticket, choix de lancement) affichent de nouveau chaque option en entier sur une ligne, au lieu de libellés tronqués lettre par lettre quand l’option n’a pas d’icône.

## 0.96 — 2026-11-23

- Ajouté — Dans une conversation, un lien vers un artifact claude.ai propose de l’ouvrir dans une grande fenêtre de Selo Ops, avec « Ouvrir dans un nouvel onglet » ; quand claude.ai refuse l’affichage intégré, la fenêtre le dit et propose le nouvel onglet.
- Modifié — « Faire un retour de bug » sur une session lance une recherche qui lit la session, qualifie le bug et le crée en ticket « Bug · Accepté » dans le Tableau du projet, prêt pour « Lancer la correction » ; « Copier l'identifiant » rejoint la barre d'actions et l'ancien « Autre » devient « Faire un autre retour » dans « Plus d'actions ». ([blueprint](blueprints/2026-11-23-bug-from-session.md))
- Ajouté — Chaque bouton qui lance un dev (lanceur du Dashboard Projet, tickets, Bugs, fil du moniteur) a un chevron qui ouvre les réglages de ce lancement : lane, maquette d’abord, modèle, un seul commit, sans test navigateur.

## 0.95 — 2026-11-23

- Modifié — Le moniteur de bugs ne fait plus que surveiller les sessions terminées et noter leurs bugs, et seulement quand « Moniteur de bugs : écoute des sessions » est activé ; « Faire un retour » « Bug » confie désormais la session à l'agent dev de Selo Ops, qui cherche le bug et lance sa correction, et « Noter le bug » et « Analyser avec bug-monitor » disparaissent du Dashboard Projet. ([blueprint](blueprints/2026-11-23-bug-monitor-monitoring-only.md))

## 0.94 — 2026-11-23

- Ajouté — Un réglage « Forcer pilot en fastlane » dans « Réglages » fait passer par la fastlane chaque session pilot que Selo Ops lance ; éteint par défaut.
- Ajouté — « Réglages » propose « Un seul commit par travail » : selo commite tout le travail une seule fois, à la fin, au lieu d'un commit par étape ou par composant.
- Ajouté — Le détail d'une session lancée depuis un ticket affiche « Ticket #{n} », qui ouvre ce ticket dans le Dashboard Projet, et le détail d'un ticket liste ses sessions (dev, recherche, lancements précédents), chacune ouvrant la session dans Sessions live. ([blueprint](blueprints/2026-11-23-ticket-session-link.md))

## 0.93 — 2026-11-23

- Corrigé — Dans la « File de merge » du Dashboard Projet, « Lancer le merge » s'aligne au bout de chaque ligne et les entrées sont séparées d'un trait, au lieu de flotter au milieu du texte.

## 0.92 — 2026-11-23

- Modifié — Les agents lancés par Selo Ops (agent dev, Recherche, Recette, moniteur de bugs) répondent beaucoup plus court : la réponse d'abord, en quelques lignes, sans récit des étapes.
- Ajouté — Une fois un merge terminé, « Archiver le merge » dans le détail de la session de merge et « Archiver les sessions mergées » dans « File de merge » du Dashboard Projet archivent d'un clic les sessions mergées et terminées, épinglées et arrêtées mises à part. ([blueprint](blueprints/2026-11-23-archive-landed-sessions.md))
- Modifié — Toute session « Arrêtée », orchestrateurs et agent dev compris, se reprend d'un clic sur « Reprendre », et un message envoyé à une session arrêtée la relance avec ce message ; un bouton « Revue de code » lance la revue de code d'une session sans passer par Claude Code.

## 0.91 — 2026-11-23

- Corrigé — « Tout merger » ne s'arrête plus sur une branche en conflit qu'il a su résoudre : il la merge et poursuit avec les suivantes dans la même session, sans qu'il faille relancer le merge.

## 0.90 — 2026-11-23

- Ajouté — « Nouvelle session » propose « Claude Code brut » : ta demande part telle quelle à Claude Code seul, sans workflow selo et sans aucune demande de permission.

## 0.89 — 2026-11-23

- Modifié — Le moniteur de bugs ne travaille plus que sur demande : « Noter le bug », « Faire un retour » « Bug » ou un clic sur sa ligne dans Sessions live le démarrent s'il ne tourne pas. L'analyse de chaque session « Job done » devient un réglage à part, « Moniteur de bugs : écoute des sessions », et l'agent s'allume et s'éteint depuis sa ligne. ([blueprint](blueprints/2026-11-23-bug-monitor-listening.md))

## 0.88 — 2026-11-23

- Ajouté — Le détail d'un ticket saisi en Auto se termine par le nombre de tokens qu'a coûté son analyse automatique, le détail par type au survol ; un ticket sans analyse automatique n'affiche rien.

## 0.87 — 2026-11-23

- Ajouté — Un train de merge lancé par « Tout merger » se range sous l'agent de dev du projet, qui suit sa fin, et apparaît aussi sous chaque session qu'il merge, pour voir quel train a mergé chaque travail. ([blueprint](blueprints/2026-11-23-train-landing-session.md))

## 0.86 — 2026-11-23

- Modifié — Les PR prêtes s'accumulent dans « File de merge » du Dashboard Projet et ne sont plus mergées toutes seules ni par l'agent dev, quel que soit le mode : « Tout merger » les merge ensemble en une seule version (dès une PR), « Lancer le merge » reste pour une PR urgente ; « Merger » et « Relancer l'agent dev » disparaissent.

## 0.85 — 2026-11-23

- Modifié — Dans le Dashboard Projet, la « File de merge » devient un indicateur cliquable, affiché dès qu'un merge attend ou tourne : il ouvre une petite fenêtre qui liste les merges (sujet, worktree, état) et permet de tout merger d'un clic.

## 0.84 — 2026-11-23

- Ajouté — Le Dashboard Projet devient un tableau de tickets Dev, Idée et Bug, de « À trier » à « Livré » : chaque ticket a sa fiche et son historique, avance seul quand l'agent dev le prend puis le merge, et « Nouveau ticket » le trie avec Claude à partir d'un texte libre (Haiku par défaut, « Modèle de saisie » dans Réglages) ou à la main. Les idées, les à-faire et les bugs existants y apparaissent ; une vérification KO de recette crée un bug en un clic.

## 0.83 — 2026-11-23

- Modifié — Dans la liste par projet, « Agents » ne garde que le dev et le moniteur de bugs ; les recherches et les recettes se rangent sous deux lignes repliables « Recherche » et « Recette », avec leurs badges, « Demander », « Lancer une recette » et leur modèle. « Ranger recherches et recettes », dans « Affichage et filtres », les remet à la racine du projet, et le formulaire de recherche propose aussi le modèle.

## 0.82 — 2026-11-23

- Modifié — Chaque question et chaque recette lance sa propre session, typée « recherche » ou « recette » : plusieurs peuvent tourner en parallèle (deux recettes à la fois par projet, dans les worktrees « qa » et « qa-2 »). Il n'y a plus d'agent researcher ni qa-tester en veille : « Recherche » et « Recette » restent dans le lanceur et le bandeau du projet, avec leur modèle et les propositions à valider.

## 0.81 — 2026-11-21

- Corrigé — Une recherche confiée au researcher (depuis « Nouvelle session » ou une question sur une tâche « À faire ») démarre vraiment : la session ne reste plus inactive, sans réponse ni « Bloquée au démarrage ».

## 0.80 — 2026-11-21

- Corrigé — L'agent dev ne recopie plus une ancienne question restée sans réponse à chaque relais de ses sessions enfants : il ne passe plus à tort en « Attend ta réponse » quand rien de nouveau ne t'attend.

## 0.79 — 2026-11-21

- Corrigé — « Relancer l'agent dev » fait enfin repartir la file de merge quand l'agent dev s'était arrêté sur une question : les merges en attente lui sont envoyés quand même.

## 0.78 — 2026-11-21

- Ajouté — Le Dashboard Projet lance tout depuis une seule ligne : on choisit l'agent par son avatar (dev, researcher, qa-tester, et bug-monitor dans Selo Ops), puis « Lancer… » ouvre la « Nouvelle session » préremplie (voie, questions, grill d'abord), « Demander… » lance une recherche, « Lancer la recette » une recette sur le modèle choisi et « Noter le bug » une fiche de bug ; la fenêtre « Nouvelle session » propose aussi le researcher et le qa-tester. ([blueprint](blueprints/2026-11-21-project-launcher.md))

## 0.77 — 2026-11-21

- Ajouté — Dans la file de merge du Dashboard Projet, « Tout merger » (ou « Merger la sélection » avec des cases à cocher) merge plusieurs PR en une seule session, avec une seule montée de version et une seule reconstruction ; l'agent dev regroupe aussi les merges de ses travaux parallèles. ([blueprint](blueprints/2026-11-21-release-train.md))

## 0.76 — 2026-11-21

- Ajouté — Un bouton « Ouvrir sur le téléphone » dans l'en-tête affiche un QR code de l'adresse tailnet de Selo Ops : scanne-le avec ton téléphone pour l'ouvrir ; sans nom tailnet configuré, il explique comment activer l'accès.

## 0.75 — 2026-11-21

- Ajouté — Dans l'onglet PR du Dashboard Projet, « Relancer l'agent dev » renvoie à l'agent dev les merges en attente qu'il n'a pas traités (événement manqué, agent arrêté ou occupé), en reprenant sa session si elle est arrêtée.

## 0.74 — 2026-11-21

- Ajouté — On joint des images (PNG, JPG, WebP, GIF) ou des PDF à « Répondre », à « Dev maintenant » et « Libre » et à la demande de « Nouvelle session », par glisser-déposer, collage ou le trombone « Joindre » ; Claude les lit, et la conversation les montre en vignettes. ([blueprint](blueprints/2026-11-21-chat-attachments.md))

## 0.73 — 2026-11-21

- Modifié — Le journal des changements regroupe les entrées par jour, avec l'heure de la journée à côté de sa date, et chaque entrée livrée à une autre heure affiche la sienne (HH:MM:SS) ; la version passe sur les entrées.

## 0.72 — 2026-11-21

- Modifié — L'estimation d'un à-faire s'exprime désormais en part de votre quota hebdomadaire et de votre quota 5 h (« M · 3 % sem. · 30 % 5 h ») au lieu d'une durée ; la taille S à XL reste, et les à-faire déjà estimés en heures ou en jours gardent leur durée.

## 0.71 — 2026-11-21

- Corrigé — Le détail d'une session qui travaille n'affiche plus « Question ouverte » ni « Commit en attente » dans « Peut-on fermer ? » une fois la question répondue ou le commit validé.

## 0.70 — 2026-11-21

- Ajouté — Chaque projet montre ses agents sous une ligne « Agents » repliable en tête de son bloc : l'agent dev, un researcher qui répond à tes questions et recherches et te propose développements, idées ou bugs à valider d'un « Oui » ou d'un « Non », et un qa-tester qui mène les recettes, ces deux derniers en veille jusqu'à ce qu'on leur confie un travail ; le bouton « Agent dev » disparaît. ([blueprint](blueprints/2026-11-21-project-agents.md))

## 0.69 — 2026-11-21

- Corrigé — Une session dont le tour s'est terminé sur une question écrite dans son texte peut de nouveau recevoir ta réponse : « Répondre » et « Dans cette session » sont de nouveau proposés, et un orchestrateur ou l'agent dev peut lui transmettre ta réponse.

## 0.68 — 2026-11-21

- Ajouté — Toute session non archivée, y compris une session lancée dans un terminal ou l'app Claude puis quittée, peut recevoir une réponse depuis Selo Ops : un bouton « Répondre » sur chaque ligne, carte et sous-session ouvre un champ sur place ; une session qui ne peut pas en recevoir garde le bouton grisé, avec la raison au survol. ([blueprint](blueprints/2026-11-21-reply-any-session.md))

## 0.67 — 2026-11-21

- Modifié — L'app de bureau lance toujours le front de dev sur http://localhost:3901, en « Build » comme en « Dev » : une seule adresse à publier pour le téléphone ; « Dev » a aussi sa propre API sur un port réservé, et le mode se change dans « Réglages ».

## 0.66 — 2026-11-21

- Corrigé — « Mettre à jour » dans l'app de bureau ouvre bien l'installeur : Windows Installer ne refuse plus le paquet comme introuvable.

## 0.65 — 2026-11-21

- Modifié — Le bouton et l'onglet qui ouvrent le Dashboard Projet portent une nouvelle icône de tableau de bord, plus explicite.

## 0.64 — 2026-11-21

- Corrigé — Dans l'app de bureau Windows, le bouton de la barre des tâches suit enfin l'état des sessions (question, au travail, terminé, au repos), comme l'icône de la zone de notification et l'onglet du navigateur.

## 0.63 — 2026-11-21

- Modifié — L'app de bureau sert désormais Selo Ops sur son propre port, http://127.0.0.1:3900, réservé et jamais pris par un serveur de dev, une démo ou un test ; le port 3000 reste celui du serveur de dev du slot 0, qui ne démarre plus sur le dossier principal tant que l'app de bureau tourne en « Build ». Au premier lancement sur ce port, la fenêtre de l'app reprend ses préférences locales et ses notifications à zéro.

## 0.62 — 2026-11-21

- Ajouté — Quand une version plus récente de Selo Ops a été construite sur cette machine, l'en-tête affiche « Mise à jour disponible » à côté du numéro de version ; un clic montre ce qui a changé depuis ta version et « Mettre à jour » recharge la page (en redémarrant l'API si besoin) ou, dans l'app de bureau, lance le nouvel installeur. ([blueprint](blueprints/2026-11-20-update-available.md))

## 0.61 — 2026-11-20

- Modifié — Le logo robot en haut à gauche de l'en-tête suit désormais l'état des sessions, comme l'icône de l'onglet, de la zone de notification et de la barre des tâches, et annonce cet état aux lecteurs d'écran.

## 0.60 — 2026-11-20

- Modifié — Le journal des changements est désormais rédigé en français, toutes ses entrées passées traduites, et le Journal, le détail d'une PR et sa carte « Récap » lisent aussi bien les entrées françaises qu'anglaises, chaque entrée gardant le lien vers la PR et la session qui l'ont écrite. ([blueprint](blueprints/2026-11-20-french-changelog.md))

## 0.59 — 2026-11-20

- Corrigé — Un orchestrateur que Selo Ops arrête pour lui transmettre les nouvelles de ses sous-sessions ne reste plus « Arrêtée » et fermé quand la reprise échoue ou que Selo Ops redémarre entre-temps : il reste reprenable et les nouvelles lui sont renvoyées une minute plus tard au lieu d'être perdues.

## 0.58 — 2026-11-20

- Ajouté — Une session arrêtée (« Arrêtée ») propose « Reprendre » dans son détail : la réponse s'ouvre pré-remplie avec « Continue. » et la même conversation reprend en arrière-plan, dans son dossier, même une fois Claude Code fermé.

## 0.57 — 2026-11-20

- Ajouté — Quand une session et le Dashboard Projet sont ouverts tous les deux, deux onglets au-dessus du détail passent de l'un à l'autre en un clic ou avec Ctrl + Tab (réglable dans Réglages › Raccourcis), chacun gardant son défilement, son segment et son brouillon.

## 0.56 — 2026-11-20

- Modifié — Une session de merge s'intitule désormais « Merge {worktree} » partout où s'affiche un titre de session, notifications comprises, et quand elle est l'unique sous-session d'une session, elle se place juste sous la ligne de celle-ci sur sa carte, en une ligne compacte sans repli.

## 0.55 — 2026-11-20

- Ajouté — La saisie multi-actions de l'agent dev, d'un orchestrateur et du Dashboard Projet propose « Libre » : le texte part à l'agent comme une simple conversation, à laquelle il répond sans lancer aucun travail.

## 0.54 — 2026-11-20

- Modifié — Archiver une session dans Sessions live archive aussi ses sessions de merge terminées, et la désarchiver les ramène ; un merge encore en cours reste dans la liste.

## 0.53 — 2026-11-20

- Corrigé — Dans la « File de merge » du Dashboard Projet, chaque entrée en attente se lit désormais sur deux lignes stables, son worktree et « en attente » d'abord, son sujet en dessous, au lieu de l'étiquette qui sautait d'une ligne à l'autre.

## 0.52 — 2026-11-20

- Modifié — Dans Sessions live, le bloc de chaque projet a désormais un bandeau d'en-tête à la couleur de son nouveau logo (ses initiales sur une couleur à lui), les sessions reposent sur des cartes plus claires, et « Fermées » et « Archivées » prennent le même aspect en gris, chaque ligne montrant le petit logo du projet. Un clic sur le logo d'un projet permet de changer ses initiales, son fond et la couleur de son texte, les mêmes sur tous les appareils.

## 0.51 — 2026-11-20

- Ajouté — Le détail d'une PR dans le Dashboard Projet ouvre ses changements dans l'explorateur de diff, par « Ouvrir dans l'explorateur » ou un clic sur le chemin d'un fichier, et Échap ramène au détail tel que vous l'aviez laissé.

## 0.50 — 2026-11-20

- Ajouté — Le logo de Selo Ops est désormais une puce robot, et l'icône de l'onglet du navigateur, l'icône de la zone de notification et le bouton de la barre des tâches montrent l'état des sessions d'un coup d'œil : une question en attente, des agents au travail, un job tout juste terminé (pendant 10 minutes), ou au repos. ([blueprint](blueprints/2026-11-20-logo-states.md))

## 0.49 — 2026-11-20

- Modifié — La carte « Récap » en tête du détail d'une PR et de ses sessions de développement et de landing est désormais un encadré vert.

## 0.48 — 2026-11-20

- Corrigé — Une session « Commit à valider », y compris l'enfant d'un agent dev, porte désormais un bouton « Oui, commit » dans la liste des sessions, sur sa carte et dans les « Sous-sessions » de son parent : un clic valide le commit sans ouvrir la session ni Claude.

## 0.47 — 2026-11-20

- Ajouté — Le Dashboard Projet gagne un segment « Recette » : lancez une recette libre de 30 minutes ou, depuis la saisie multi-actions, une recette ciblée ; chaque recette teste l'app seule dans un navigateur et rend ses vérifications OK, KO ou Bloqué, et une vérification KO peut être confiée à l'agent dev pour correction. ([blueprint](blueprints/2026-11-20-qa-tester.md))

## 0.46 — 2026-11-20

- Ajouté — Le détail d'une PR dans le Dashboard Projet, et le détail de la session qui l'a développée ou mergée, s'ouvrent désormais sur une carte « Récap » : l'entrée du changelog du travail, le récap final de sa session de développement, ses fichiers et lignes modifiés, et des liens vers la PR, la session de dev et la session de merge. ([blueprint](blueprints/2026-11-20-recap-card.md))

## 0.45 — 2026-11-20

- Modifié — La liste de Sessions live montre chaque arbre de sessions comme une carte compacte, un trait fin entre ses lignes, et dispose ses lignes selon la largeur de la colonne de la liste : élargissez la liste à côté d'une session ouverte ou du Dashboard Projet pour voir chaque détail en colonnes alignées, ses boutons toujours affichés dès 900 px.

## 0.44 — 2026-11-20

- Modifié — Un travail développé dans un worktree garde désormais son entrée de changelog dans un fichier à lui, intégré au changelog lors de son merge, de sorte que deux travaux mergés l'un après l'autre n'entrent plus en conflit sur le changelog ; chaque merge donne désormais une version mineure sans question, une majeure seulement sur demande. Son entrée s'affiche dans le détail de sa PR même quand elle n'a pas été transmise au merge. ([blueprint](blueprints/2026-11-20-changelog-fragments.md))

## 0.43 — 2026-11-20

- Modifié — Les pages des sessions et des projets se chargent plus vite : Selo Ops ne relit plus tout l'export à chaque rafraîchissement, et les projets dont le worktree ou le dossier a été supprimé ne le ralentissent plus.

## 0.42 — 2026-11-20

- Ajouté — Le segment « PR » du Dashboard Projet liste désormais les travaux mergés sous « Validées », et le détail d'une PR, ouverte ou mergée, montre chaque fichier modifié avec ses lignes ajoutées et supprimées et son diff (gros fichiers et lockfiles repliés d'abord) ; un clic sur le hash d'une entrée du Journal ouvre désormais ce détail au lieu de le copier. ([blueprint](blueprints/2026-11-20-pr-detail.md))

## 0.41 — 2026-11-20

- Corrigé — Le mode « Build » de l'app de bureau redémarre quand un autre programme écoute le port 3000 en IPv6 (un serveur de dev Angular ou Vite d'un autre projet) : il ouvre désormais Selo Ops sur http://127.0.0.1:3000 au lieu de signaler le port comme pris ; le proxy d'API du serveur de dev web n'atteint plus non plus cet autre programme.

## 0.40 — 2026-11-19

- Ajouté — Le segment « PR » du Dashboard Projet montre désormais la file des merges : le merge en cours avec un lien vers sa session, puis les travaux prêts à merger, les plus anciens d'abord, marqués « en attente » en mode Auto ou avec leurs boutons de merge sinon ; deux merges ne peuvent plus démarrer en même temps pour un projet.

## 0.39 — 2026-11-19

- Ajouté — Chaque entrée du Journal montre désormais le hash court de son commit de landing (un clic le copie) et « Session », qui ouvre dans Sessions live la session qui a développé le travail, entrées anciennes comprises, quand elles sont retrouvées.

## 0.38 — 2026-11-19

- Ajouté — Sous « Ce qui est attendu » d'un agent dev ou d'un orchestrateur, et en tête du Dashboard Projet, une zone de texte offre désormais quatre actions : « Dev maintenant » répond à la session, « Idée » note le texte dans les idées du projet, « Bug » confie sa correction à l'agent dev du projet et « À faire » l'ajoute à la liste des à-faire ; « Ajouter une sous-session » passe dans le menu « … ». ([blueprint](blueprints/2026-11-19-multi-action-input.md))

## 0.37 — 2026-11-19

- Corrigé — Dans la conversation d'une session, un message qui se termine par « Job done » n'affiche plus le message de commit qui le précède comme un bloc ambre « Commit à valider » : le commit est déjà fait, il reste donc un bloc de code ordinaire avec « Copier ».

## 0.36 — 2026-11-19

- Ajouté — Le Dashboard Projet de chaque projet a désormais une liste « À faire » : ajoutez, modifiez et supprimez des à-faire, chacun dimensionné de S à XL avec une durée estimée par Claude (ou par vous), lancez-en un par l'agent dev du projet avec « Lancer un dev », et transformez une idée en à-faire avec « Convertir en à-faire ». ([blueprint](blueprints/2026-11-19-todo-list.md))

## 0.35 — 2026-11-19

- Modifié — Une session de merge s'affiche désormais dans Sessions live sous la session qui a développé le travail qu'elle merge, quand Selo Ops la retrouve ; l'agent dev qui a lancé le merge le suit toujours et est informé de son avancement.

## 0.34 — 2026-11-19

- Modifié — La jauge de contexte d'une session mesure désormais son contexte par rapport au seuil d'auto-compactage que vous avez fixé pour son modèle dans les réglages de Claude Code (`modelSettings`), si bien qu'une session Opus qui compacte à 400 k affiche 75 % à 300 k au lieu de 30 % ; un modèle sans seuil garde la fenêtre de 200 k ou 1 M.

## 0.33 — 2026-11-19

- Corrigé — Un orchestrateur lancé par un autre, comme l'agent dev, n'est plus archivé quand il atteint « Job done » après que vous l'avez lu : il reste listé, reçoit toujours les nouvelles de ses enfants et poursuit son plan ; un enfant qui a lancé ses propres sessions ne quitte la liste qu'une fois qu'elles l'ont quittée.

## 0.32 — 2026-11-19

- Corrigé — Une analyse de bug lancée depuis « Faire un retour » « Bug » explique désormais chaque nouveau bug (son id, ce qui ne va pas, sa cause, ses conséquences) avant de demander s'il faut confier sa correction à l'agent dev, et ne répète pas cette explication après la réponse.

## 0.31 — 2026-11-19

- Ajouté — Dans le Dashboard Projet de Selo Ops lui-même, un segment « Bugs » liste les bugs ouverts et lance la correction d'un bug depuis son détail ; sur la page Bugs, la ligne de chaque bug ouvert propose « Lancer » pour confier sa correction à l'agent dev sans l'ouvrir. ([blueprint](blueprints/2026-11-19-launchable-bugs.md))

## 0.30 — 2026-11-19

- Ajouté — Dans Sessions live, chaque session montre à quel point la fenêtre de contexte de son modèle est remplie, par une petite jauge et un pourcentage dans sa ligne, sa ligne compacte, sa carte et son détail, qui passe à l'ambre au-delà de 70 % et au rouge au-delà de 90 % ; le survol donne le compte exact et la taille de la fenêtre.

## 0.29 — 2026-11-19

- Modifié — Dans Sessions live, le « Dashboard Projet » s'ouvre à la place du détail de la session, par-dessus la session ouverte ou à sa place quand aucune n'est ouverte, de sorte que la liste des sessions reste visible à gauche ; sur la page Projets, il s'ouvre toujours en fenêtre par-dessus la page.

## 0.28 — 2026-11-19

- Modifié — Le moniteur de bugs et les orchestrateurs, agent dev compris, ne se réveillent que pour ce qui leur demande d'agir, une rafale d'événements leur parvenant en un seul message après 30 s de calme (2 min au plus) ; le moniteur de bugs repart à neuf une fois son contexte au-delà de 150 000 tokens, ou chaque jour après 04:00, quand il est inactif.

## 0.27 — 2026-11-19

- Modifié — L'Atelier s'appelle désormais « Dashboard Projet » partout dans l'interface : son bouton dans Sessions live, le titre de sa fenêtre, ses infobulles et ses textes de chargement et d'erreur.

## 0.26 — 2026-11-19

- Modifié — La file de tâches disparaît : chaque session que l'agent dev ou vous lancez démarre aussitôt, sans limite de parallélisme ; l'Atelier s'ouvre de nouveau sur « PR », une idée part à l'agent dev avec « Confier au dev », et plus aucune session n'attend « En file ». ([blueprint](blueprints/2026-11-19-remove-task-queue.md))

## 0.25 — 2026-11-19

- Modifié — Les corrections de bugs, les tâches et les idées passent désormais par l'agent dev du projet, qui les lance par sa file de tâches : au-delà de « Tâches en parallèle », ses sessions attendent « En file », affichées avec leur position sous lui dans Sessions live et dans la « File » de l'Atelier ; toute autre session démarre toujours aussitôt. ([blueprint](blueprints/2026-11-19-session-queue.md))

## 0.24 — 2026-11-18

- Corrigé — Un orchestrateur qui relaie la question d'un enfant ne reste plus sur « Attend ta réponse » une fois que vous avez répondu dans l'enfant lui-même, même quand l'orchestrateur a demandé par la boîte de dialogue de Claude Code : il affiche « Tour terminé », sa question disparue.

## 0.23 — 2026-11-18

- Ajouté — L'Atelier a une « File » de tâches par projet : tapez une demande, ou mettez-y une idée ou un bug ouvert, et Selo Ops les démarre l'une après l'autre, chacune dans son propre worktree, autant à la fois que « Tâches en parallèle » le permet ; les merges d'un projet passent un par un. ([blueprint](blueprints/2026-11-18-task-queue.md))

## 0.22 — 2026-11-18

- Modifié — Ce que l'app appelait « landing » se lit désormais en pull requests et merges : le segment « PR » de l'Atelier avec « Merger » et « Lancer le merge », la tuile « PR » des Projets, « Prêt à merger » et « Mergé par » sur une session, le type de travail « merge », et les textes des réglages et de l'aide. ([blueprint](blueprints/2026-11-18-pull-request-rename.md))

## 0.21 — 2026-11-18

- Ajouté — Choisissez le modèle des sessions que Selo Ops lance : « Modèle des sessions » et « Modèle des orchestrateurs » dans Réglages (Opus par défaut, ou « Selon Claude Code »), un choix « Modèle » dans le récap de lancement et dans « Faire un retour » « Autre », un modèle par agent sur sa ligne ; chaque ligne et carte de session montre désormais son modèle (Opus, Sonnet, Haiku, Fable). ([blueprint](blueprints/2026-11-18-session-model.md))

## 0.20 — 2026-11-18

- Corrigé — Dans la fenêtre « Nouvelle session », « Avancé », le choix « Changer quelque chose » (fastlane) propose désormais « Nouveau worktree », activé par défaut, de sorte qu'une fastlane, comme une correction de bug lancée ainsi, tourne dans son propre worktree au lieu du checkout partagé.

## 0.19 — 2026-11-18

- Modifié — Dans Sessions live, une sous-session lancée par un orchestrateur, un agent dev ou le moniteur de bugs ne disparaît plus dès que son job est fini : elle reste listée sous son parent jusqu'à ce que vous l'ayez ouverte et ayez quitté son détail, puis elle est archivée.

## 0.18 — 2026-11-18

- Corrigé — Dans Sessions live, les quotas d'utilisation ne disparaissent plus quand Claude refuse de les donner un moment (trop de requêtes) : les derniers lus restent affichés, et Claude est interrogé au plus toutes les 5 minutes.

## 0.17 — 2026-11-18

- Corrigé — Dans Sessions live, l'agent dev et le moniteur de bugs ne ressemblent plus à du travail qui vous attend : celui qui est désactivé ou arrêté affiche « En pause » et ne compte plus « à traiter », et celui dont le tour est fini affiche « En attente » au lieu de « Tour terminé » ; aucune notification push ni de bureau ne part plus pour ces états, sauf le « Me notifier » propre à un agent dev.

## 0.16 — 2026-11-18

- Modifié — Dans l'Atelier, le journal du projet occupe désormais une colonne à droite, à côté de « À lander » et « Idées », au lieu d'un segment à lui ; repliez-le en une bande étroite quand vous avez besoin de place, dépliez-le de nouveau, et il reste comme vous l'avez laissé.

## 0.15 — 2026-11-18

- Corrigé — Le moniteur de bugs n'apparaît plus comme une sous-session de l'agent dev du projet, même relancé avant la correction précédente : il reste une session à part dans Sessions live, et n'est jamais archivé avec les enfants terminés de l'agent dev.

## 0.14 — 2026-11-18

- Corrigé — Le moniteur de bugs et l'agent dev ne se réveillent plus l'un l'autre en boucle sans fin : l'agent dev n'est plus prévenu quand le moniteur de bugs, son enfant, termine un tour.

## 0.13 — 2026-11-18

- Modifié — Dans Sessions live, l'agent dev de chaque projet ressort avec sa propre bande bleue, les sous-sessions pendent de leur parent par des lignes de guidage, un landing montre la version qu'il a produite, et chaque bloc de projet garde ses boutons « + », « Agent dev » et « Atelier » même avec une session ouverte ; l'Atelier gagne un « Journal » du changelog du projet. ([blueprint](blueprints/2026-11-18-list-readability.md))

## 0.12 — 2026-11-18

- Corrigé — Un moniteur de bugs relancé n'apparaît plus comme une sous-session de l'agent dev du projet : il reste une session à part.

## 0.11 — 2026-11-18

- Modifié — L'Atelier d'un projet s'ouvre désormais dans une fenêtre par-dessus la page où vous êtes (Projets ou Sessions live), au lieu de vous emmener sur une autre page ; le fermer vous ramène exactement où vous étiez.

## 0.10 — 2026-11-18

- Corrigé — Le moniteur de bugs et une analyse « Faire un retour » « Bug » ne signalent plus que des bugs de Selo Ops ou de selo : en observant une session d'un autre projet, ils ne listent jamais un défaut de l'application de ce projet, et un retour sur l'un d'eux obtient une explication au lieu d'une entrée.

## 0.9 — 2026-11-18

- Modifié — Un landing ne demande plus la version : c'est la mineure, sauf pour une grosse fonctionnalité (le travail d'un blueprint), qui la demande toujours. La session de landing et la session qu'elle lande montrent la version que donne le landing (« Version v0.8 prévue » jusqu'à ce que le landing l'ait écrite).

## 0.8 — 2026-11-18

- Ajouté — « Lancer le landing » de l'Atelier démarre le landing d'un worktree prêt directement depuis son entrée, même dans un projet sans agent dev ; il reste désactivé une fois ce landing démarré.

## 0.7 — 2026-11-18

- Modifié — La version de l'en-tête est désormais celle avec laquelle l'API en cours a démarré, elle dit donc ce qui tourne vraiment ; quand l'interface a été construite avec une autre version, les deux s'affichent (« v0.5 · interface v0.2 »).

## 0.6 — 2026-11-18

- Ajouté — « Lancer la correction » d'un bug dans une conversation reçoit un chevron pour ouvrir d'abord la correction dans « Nouvelle session… » ; cette fenêtre a désormais un choix « Agent » (« Aucun », l'agent dev ou le moniteur de bugs du projet) pour démarrer la session sous un agent, un agent inactif proposé à l'activation, et la correction d'un bug reste verrouillée sous le moniteur de bugs.

## 0.5 — 2026-11-18

- Corrigé — Un tour lancé par le message d'une autre session n'affiche plus une demande vide : la session affiche « Message de la session « nom » : … », dans sa liste et sa conversation.

## 0.4 — 2026-11-18

- Corrigé — Un travail lancé dans un projet qui a un agent dev (depuis l'orchestration d'une suite, par exemple) s'affiche désormais sous cet agent dev, et non comme une session libre dans le dossier du projet.

## 0.3 — 2026-11-18

- Corrigé — Une sous-session d'un orchestrateur ou du moniteur de bugs qui se termine dans un worktree pas encore landé reste désormais listée dans « Job done », de sorte que vous pouvez encore la lander depuis la liste ; elle est archivée une fois son travail landé.

## 0.2 — 2026-11-18

- Ajouté — L'en-tête montre la version de l'app à côté de « SELO OPS » (« v0.2 ») ; chaque landing d'un travail sur la branche de base l'augmente, et le « Journal des changements » d'un projet montre la version de chaque jour.

## 0.1 — 2026-10-27 to 2026-11-18

### 2026-11-18

- Modifié — « Questions » propose « Imprévus » entre « Aucune » et « Métier », dans « Réglages », dans les « Réglages selo » d'un projet et dans « Nouvelle session » : selo va jusqu'au bout sans demander et ne s'arrête que sur un choix métier qu'il n'avait pas prévu.
- Ajouté — Dans la conversation du moniteur de bugs et d'une analyse « Faire un retour », chaque bug noté affiche désormais « Lancer la correction » sous le message qui le note : un clic démarre aussitôt la correction, en fastlane dans son propre worktree, et le bug passe « lancé ».
- Corrigé — Quand vous répondez à la question d'une sous-session directement dans Selo Ops, l'orchestrateur qui l'a relayée ne reste plus sur « Attend ta réponse » avec cette question : il affiche « En cours » pendant que la sous-session travaille de nouveau.
- Corrigé — Dans l'« Atelier » d'un projet, une entrée dont git a encore le worktree n'affiche plus « Orphelin » quand Sessions live l'a perdue de vue, elle peut donc être landée ; « Lander » demande une fois à l'agent dev et marque l'entrée « Demandé à l'agent dev », une entrée déjà demandée avant que le projet passe en « Auto » est tout de même landée, et « Ouvrir le worktree » n'ouvre que le dossier propre au worktree.
- Corrigé — Le fichier de réglages selo propre à un projet qui est un lien symbolique n'est plus suivi, et le créer dans un checkout où git ne l'ignore pas le signale désormais sous les sélecteurs du projet ; l'aide enseigne « --questions » et le mode « Manuel · Supervisé · Auto » au lieu des anciens interrupteurs.
- Ajouté — Chaque projet a un « Atelier » : les worktrees dont le travail attend son landing, avec leur statut, leurs détails et un « Lander » qui demande à l'agent dev de les lander, et les idées notées, chacune démarrée comme nouvelle session avec « Lancer ». Sessions live l'ouvre depuis l'en-tête d'un projet, montre les sessions « landing » en cyan et dit dans le détail d'une session si son travail est prêt à lander, en cours de landing, landé ou en échec. ([blueprint](blueprints/2026-11-18-workbench.md))
- Modifié — « Réglages » fixe désormais un « Mode » (Manuel, Supervisé, Auto : quels commits et landings attendent votre oui) et « Questions » (Aucune, Métier, Toutes) à la place des trois interrupteurs, vos anciens choix repris ; chaque projet peut surcharger les deux sous « Réglages selo » dans sa vue, et « Nouvelle session » préremplit « Questions » d'après le projet où elle démarre. ([blueprint](blueprints/2026-11-18-selo-mode.md))
- Corrigé — Dans « Nouvelle session », un double clic sur « Lancer » (ou Entrée dans le champ du nom plus un clic) démarre désormais une session, et non deux identiques ; de même quand la correction d'un bug est lancée depuis « Bugs ».
- Modifié — Les anneaux de quota d'utilisation de Claude à côté de la recherche de « Sessions live » prennent désormais une couleur selon leur remplissage : vert sous 70 %, ambre dès 70 %, rose dès 90 %.
- Corrigé — Dans Sessions live, la taille du contexte d'une session (« ctx 142 k » sur sa ligne, « Contexte » sur sa carte) ne disparaît plus pendant que Claude travaille après un skill ou un long prompt : elle reste affichée jusqu'à ce que l'appel suivant la mette à jour.
- Corrigé — Quand une session rebase la branche de son worktree, « Sessions live » liste désormais les commits tels qu'ils sont après le rebase, et non leurs anciens hashes.
- Corrigé — Dans « Nouvelle session », retirer l'échange de la session libre (« Retirer », ou choisir un autre projet) vide désormais aussi le « Mets en œuvre ce que l’échange a conclu » prérempli, de sorte qu'une session ne démarre jamais sur une demande qui renvoie à un échange qu'elle n'a pas reçu ; une demande que vous avez réécrite reste.
- Ajouté — Quand une session d'un projet termine son travail commité sur la branche d'un worktree pas encore mergée, quel que soit celui qui l'a lancée (vous, le moniteur de bugs, un orchestrateur, l'« Agent dev »), l'« Agent dev » du projet est désormais chargé de la lander seul sur la branche de base : vous n'avez plus à le demander, et un conflit ou un fichier modifié vous revient toujours.
- Corrigé — Le moniteur de bugs ne reçoit plus une deuxième fois le « Job done » d'une session quand cette session reçoit un message sans nouveau tour terminé : chaque « Job done » lui parvient une seule fois.
- Ajouté — Sur « Bugs », « Ouvrir le dossier » ouvre dans l'explorateur de fichiers le dossier qui contient les fichiers de bugs, et « Supprimer », après confirmation, supprime définitivement un bug, son fichier compris.
- Corrigé — « Orchestrer la suite » transmet désormais l'échange de la session libre à la nouvelle session quelle que soit la carte choisie (« Rapide », « Prendre le temps », « Question / recherche »…), et pas seulement « Plusieurs sujets » : le pied affiche « + échange de la session libre », et la session libre s'affiche sous la nouvelle.
- Modifié — Les quotas d'utilisation de Claude à côté de la recherche de « Sessions live » sont désormais deux petites jauges en anneau avec leur part, plus compactes ; leur heure de réinitialisation s'affiche au survol.
- Modifié — Dans Sessions live, le moniteur de bugs s'appelle désormais « selo-ops/bug-monitor » et l'agent dev de chaque projet « {project}/dev » (« selo-ops/dev », « kookiz/dev »), pour savoir d'un coup d'œil de quel agent il s'agit ; les agents déjà en cours prennent leur nouveau nom d'eux-mêmes, un nom que vous leur aviez donné étant conservé.
- Ajouté — À côté de la recherche de « Sessions live », désormais plus étroite, vos quotas d'utilisation de Claude : la part de la limite de 5 heures et de la limite hebdomadaire déjà utilisée, chacune avec son heure de réinitialisation ; ils restent masqués tant que Claude ne peut pas être lu.
- Ajouté — La ligne et la carte de chaque session sur « Sessions live » montrent désormais la taille actuelle de son contexte (« ctx 142 k »), le compte exact au survol.
- Modifié — Sur « Bugs », un bug a un seul bouton « Lancer la correction » (« Envoyer au moniteur » disparaît) : sa fenêtre s'ouvre préremplie, selo choisissant la voie dans un nouveau worktree, chaque choix restant modifiable, et la correction s'affiche ensuite sous le moniteur de bugs dans Sessions live.
- Corrigé — Sur Sessions live, un agent dont la session est toujours ouverte mais masquée par un filtre ou une recherche n'apparaît plus comme une ligne « Agent dev · Fermé » : il est masqué comme toute autre session.
- Modifié — Sur Sessions live, une session parente comme un « Agent dev » ne liste plus ses sous-sessions archivées sous elle : sa ligne affiche « {N} archivées », un clic les réaffiche (« Masquer les {N} archivées » les masque), et d'ici là elles restent dans « Archivées » en bas.
- Ajouté — Dans Sessions live, l'« Agent dev » de chaque projet et le moniteur de bugs ont des boutons pour les désactiver, les activer et les réinitialiser : un agent désactivé est arrêté et laissé tranquille jusqu'à ce que vous le réactiviez, une réinitialisation le relance dans une session neuve, et sa ligne reste en place, « Désactivé » ou « Jamais lancé », quel que soit son état.
- Corrigé — « Lancer la correction » d'un bug s'ouvre de nouveau sur « Confier à l'agent » dans un nouveau worktree : selo choisit la voie de la correction et la mène seul, au lieu de toujours forcer la fastlane.
- Modifié — Le mode « Simple » de la fenêtre « Nouvelle session » propose désormais « Réfléchir » (« Question / recherche », « Me faire challenger ») et « Développer » (« Rapide », « Prendre le temps », « Maquetter d'abord », « Plusieurs sujets »), avec les interrupteurs « Autonome » et « Nouveau worktree » activés par défaut ; un orchestrateur, « Agent dev » compris, reçoit « Ajouter une sous-session », qui ouvre cette fenêtre et démarre la session sous lui.
- Ajouté — Quand l'analyse d'un retour « Bug » trouve un bug simple (une correction sur une page ou un composant), elle vous demande « Corriger … directement en fastlane ? » ; sur « Oui », la correction démarre dans son propre worktree, sous le moniteur de bugs dans Sessions live, et le bug passe « lancé ».
- Modifié — Sur Sessions live, l'« Agent dev » d'un projet affiche désormais « agent » comme type de travail, comme le moniteur de bugs, au lieu d'« orchestrateur », dans sa ligne, sa carte et son détail ; les autres orchestrateurs gardent « orchestrateur ».

### 2026-11-17

- Ajouté — Chaque bloc de projet dans Sessions live a un bouton « Agent dev » : il ouvre l'agent dev de ce projet, un orchestrateur « dev » gardé pour de bon et toujours épinglé en premier, ou le démarre ; il démarre chaque sujet dans son propre worktree avec la bonne voie, lande lui-même le travail fini sauf si vous avez demandé à le voir d'abord, et continue de vous rendre compte même après que Claude Code l'a fermé. ([blueprint](blueprints/2026-11-17-dev-agent.md))
- Modifié — « Faire un retour » « Bug » démarre désormais aussitôt sa propre session d'analyse, affichée comme sous-session sous le moniteur de bugs dans Sessions live, pour suivre chaque retour envoyé ; tant que le moniteur n'a pas démarré, l'envoi est refusé avec sa raison. ([blueprint](blueprints/2026-11-17-bug-feedback-monitor.md))
- Corrigé — Une session à laquelle vous avez répondu depuis Selo Ops ne reste plus « Arrêtée » une fois que la réponse l'a relancée : elle affiche de nouveau son état réel, « Job done » compris, même quand Claude Code continue dans le même run.
- Modifié — Sur Sessions live, les lignes de session, leurs sous-sessions et les blocs de projet sont plus serrés : moins de marge intérieure, des espaces plus petits et un retrait plus court, pour que plus de sessions tiennent à l'écran avec le même contenu.
- Modifié — Sur Sessions live, le type de travail du moniteur de bugs affiche désormais « agent » au lieu de « libre », dans sa ligne, sa carte et son détail.
- Corrigé — Après un `/clear` dans le moniteur de bugs, la session qui continue reste le moniteur de bugs : même nom, toujours épinglée en haut avec son compte de bugs, ses sous-sessions sous elle, et elle continue de recevoir les sessions à analyser ; aucun second moniteur ne démarre. ([blueprint](blueprints/2026-11-17-bug-monitor-clear.md))
- Modifié — Dans le détail d'une session sur Sessions live, « Analyser le bug » devient « Faire un retour » : vous choisissez « Bug » pour envoyer la session au moniteur de bugs comme avant, ou « Autre » pour démarrer une nouvelle session sur le même projet avec votre retour et une référence à la session d'origine.
- Modifié — Le moniteur de bugs écrit désormais chaque bug en français, son prompt de correction compris, qui dit ce qui ne va pas, où, et ce que la correction doit obtenir, même après une session en anglais ; la page « Bugs » formule ses échecs en français, « erreur inconnue » quand elle n'a pas de mots pour l'un d'eux. ([blueprint](blueprints/2026-11-17-bug-french.md))
- Ajouté — La page « Bugs » recherche et filtre désormais les bugs par statut, fixe à la main le statut d'un bug, et lance sa correction dans Selo Ops par « Nouvelle session » ; l'onglet « Bugs » et la session du moniteur de bugs montrent le nombre de bugs ouverts, et « Debug » disparaît. ([blueprint](blueprints/2026-11-17-bug-monitor-count.md))
- Ajouté — Le détail d'une session sur Sessions live a « Analyser le bug » : il envoie la session au « Moniteur de bugs » avec une note facultative sur ce qui ne va pas, quel que soit l'état de la session, et les bugs que le moniteur y trouve s'affichent dans « Bugs ». ([blueprint](blueprints/2026-11-17-session-bug-analysis.md))
- Modifié — Quand vous interrogez un orchestrateur sur un sujet que porte déjà l'une de ses sous-sessions, il reprend désormais cette sous-session (une réponse à celle-ci, ou une relance sur son worktree) au lieu d'en démarrer une nouvelle.
- Modifié — Sur Sessions live, le moniteur de bugs s'appelle désormais « bug-monitor » et reste toujours épinglé en haut, premier de son groupe et de son projet, avec une icône d'insecte et sa propre bande de couleur ; son épingle ne peut pas être retirée et il n'envoie jamais de notification « Me notifier ». ([blueprint](blueprints/2026-11-17-bug-monitor-session.md))
- Modifié — Sur Sessions live, un orchestrateur ou le « Moniteur de bugs » dont des sous-sessions travaillent encore affiche désormais « En cours » au lieu de « Tour terminé » ou « Job done », et sa notification « Job done » n'arrive qu'une fois qu'elles ont cessé de travailler. ([blueprint](blueprints/2026-11-17-orchestrator-activity.md))
- Ajouté — Le récap de lancement de « Nouvelle session » a un champ « Nom (facultatif) » : le nom que vous y tapez devient le titre de la nouvelle session sur Sessions live dès son démarrage, vous n'avez donc plus à la renommer une fois listée ; laissé vide, la session démarre nommée d'après sa demande comme avant. ([blueprint](blueprints/2026-11-17-session-name.md))
- Modifié — Une session libre depuis laquelle vous démarrez un orchestrateur s'affiche désormais sous cet orchestrateur comme l'une de ses sous-sessions, et le détail de chaque enfant affiche « Sous-session de {title} ». ([blueprint](blueprints/2026-11-17-free-session-embed.md))
- Ajouté — Un onglet « Bugs » liste les bugs notés par le « Moniteur de bugs », les plus récents d'abord, chacun avec son statut, son projet et son âge ; le détail d'un bug montre sa description, ses preuves et son prompt de correction avec un lien vers la session où il a été trouvé, et « Envoyer au moniteur » fait démarrer au moniteur une session de correction pour un bug ouvert, dans un nouveau worktree de son projet, affichée sous le moniteur dans Sessions live. ([blueprint](blueprints/2026-11-17-bugs-screen.md))
- Modifié — Sur Sessions live, « Épingler » remplace « Marquer comme importante » : une session épinglée vient désormais en premier dans sa liste, son groupe et son projet, et garde son interrupteur « Me notifier » ; vos marques existantes deviennent des épingles. ([blueprint](blueprints/2026-11-17-session-pin.md))
- Modifié — Le titre d'un orchestrateur sur Sessions live reste désormais la demande avec laquelle vous l'avez lancé, y compris un orchestrateur démarré depuis l'échange d'une session libre, au lieu de devenir votre dernière réponse courte (« oui », « go ») ; les orchestrateurs lancés avant ce changement gardent leur ancien titre.
- Corrigé — Un orchestrateur qui a besoin de votre réponse avant de continuer la pose désormais comme une question, de sorte que Sessions live l'affiche « Attend ta réponse » au lieu de « Tour terminé » avec « Rien d’attendu ».
- Ajouté — Sur Sessions live, une session qui travaille dans un worktree dont l'app tourne (un test ou un lancement de l'app) montre le numéro de slot à côté de son sapin, « Slot {n} » au survol, pour savoir sur quels ports répond l'app de ce worktree. ([blueprint](blueprints/2026-11-17-try-slot-badge.md))
- Ajouté — La fenêtre « Nouvelle session » a une carte « Libre » pour une simple question ou un échange, sans skill selo ni orchestration ; et le détail d'une session libre a « Orchestrer la suite », qui démarre un orchestrateur recevant ce que l'échange a dit, pour que ce que vous y avez tranché devienne du travail sans le redire. ([blueprint](blueprints/2026-11-17-free-session.md))
- Corrigé — Le titre du « Moniteur de bugs » sur Sessions live reste désormais votre dernier message à son intention au lieu de devenir « Selo Ops : de nouvelles sessions « Job done » à analyser » chaque fois que Selo Ops lui envoie des sessions terminées.
- Ajouté — « Réglages › Lancement » a un interrupteur « Moniteur de bugs » (utilisable une fois « Lancer les sessions en CLI » activé) : Selo Ops garde alors une session d'arrière-plan, toujours la même, qui analyse chaque session atteignant « Job done » et note les bugs trouvés dans une liste de bugs ; elle s'affiche dans Sessions live et vous pouvez lui parler à tout moment. ([blueprint](blueprints/2026-11-17-bug-monitor.md))
- Corrigé — Le titre d'un orchestrateur sur Sessions live reste désormais votre demande au lieu de devenir « Selo Ops : du nouveau dans tes sessions enfants… » chaque fois que Selo Ops l'informe de ses sous-sessions ; son « Déroulé » liste toujours ces messages.
- Corrigé — Une session qu'un orchestrateur démarre garde désormais ses lettres accentuées (é, è, ê) dans sa demande et son titre au lieu de losanges « � » ; les sessions déjà démarrées gardent leurs losanges, arrivés avec leur demande.
- Modifié — Dans le détail d'une session sur Sessions live, « Écran » est désormais un onglet après « Conversation », qui remplit le panneau, au lieu d'une section repliée en bas de « Détails » ; « Voir l'écran » ouvre cet onglet, et « Conversation » reste l'onglet affiché par défaut.
- Corrigé — Les sous-sessions qu'un orchestrateur démarre restent de nouveau imbriquées sous lui sur Sessions live : une seconde API Selo Ops démarrée sur le même checkout s'arrête désormais aussitôt au lieu de perdre en silence les liens qu'elle a enregistrés.
- Modifié — La fenêtre « Nouvelle session » s'ouvre désormais sur « Confier à l’agent », avec « Orchestrer » à côté et « Je reste là » plus petit en dessous ; une demande tourne par défaut dans son propre nouveau worktree, pour que plusieurs sujets avancent en parallèle, « Mode auto » est activé la première fois, et un orchestrateur démarre chaque sujet dans son propre worktree. ([blueprint](blueprints/2026-11-17-new-session-window.md))
- Modifié — « Dicter » transcrit désormais environ deux fois plus vite avec une version CPU de whisper.cpp, Whisper utilisant chaque thread du processeur ; pointer « Programme whisper.cpp » vers une version CUDA ou Vulkan la rend quasi instantanée.
- Modifié — Pendant que « Dicter » enregistre, son bouton passe au rose avec un anneau pulsant et montre le niveau en direct de votre micro en barres mouvantes à côté du temps écoulé ; pendant « Transcription… », son icône respire jusqu'à l'arrivée du texte.
- Modifié — Sur Sessions live, un orchestrateur affiche désormais « orchestrateur » en violet comme type de travail, dans la liste, les cartes, le détail et son « Déroulé de la session », au lieu de « libre ».
- Corrigé — « Dicter » n'échoue plus sans un mot quand le navigateur ne peut pas démarrer l'enregistrement : le champ dit désormais « Transcription impossible, réessaie. » et le micro est libéré.
- Corrigé — Un orchestrateur que vous arrêtez avec « Arrêter » reste désormais arrêté : Selo Ops garde les nouvelles de ses sous-sessions et ne les lui transmet qu'une fois que vous l'avez relancé vous-même et qu'il peut de nouveau recevoir un message.
- Ajouté — Un orchestrateur est désormais informé seul de ses sous-sessions : quand l'une termine, finit son tour, s'arrête, ou attend votre réponse, votre permission ou votre commit, Selo Ops prévient l'orchestrateur dès qu'il est libre, et il vous résume ce qui est fait et ce qui vous attend. ([blueprint](blueprints/2026-11-17-orchestrator-events.md))
- Modifié — Le worker « Vérificateur » disparaît : « Réglages › Lancement » n'affiche plus « Worker de vérification », et ses sessions passées s'affichent désormais comme des sessions ordinaires, sans « Exécutions précédentes » ; archivez-les ou effacez-les comme les autres. ([blueprint](blueprints/2026-11-17-remove-worker.md))
- Modifié — La dictée transcrit désormais sur cette machine avec votre propre modèle Whisper : dans « Réglages › Dictée », donnez le chemin complet du programme de whisper.cpp et de votre modèle ggml au lieu d'une clé OpenAI ; l'audio ne quitte jamais la machine, et un chemin qui ne mène à aucun fichier est refusé. ([blueprint](blueprints/2026-11-17-local-dictation.md))
- Modifié — Un orchestrateur transmet désormais vos réponses à ses sous-sessions : donnez-lui votre réponse à la question ou à la permission d'une sous-session, ou votre réponse à une session dont le tour est fini, et il l'y envoie, seulement à ses propres sous-sessions et seulement ce que vous avez dit.
- Ajouté — Chaque page affiche un bandeau ambre sous l'en-tête tant que la dernière reconstruction de l'API, de l'interface ou de l'app de bureau a été sautée faute d'installation ou a échoué, avec depuis quand et la commande à copier qui la débloque ; il disparaît une fois cette partie construite. Une interface sautée se reconstruit désormais une fois `npm ci` lancé, au lieu d'attendre indéfiniment. ([blueprint](blueprints/2026-11-17-build-pending.md))
- Corrigé — Sur Sessions live, quand les réglages ne peuvent pas être lus parce que l'API est injoignable, les boutons « Nouvelle session » désactivés disent désormais « API injoignable » au survol au lieu de demander d'activer le mode CLI.
- Corrigé — Sur Sessions live, « Nouvelle session » ne reste plus désactivé quand l'app Windows s'ouvre avant que l'API soit prête : les réglages sont relus toutes les 5 secondes jusqu'à leur chargement, sans rechargement.
- Modifié — Une sous-session terminée, démarrée en arrière-plan par un orchestrateur ou le « Vérificateur », est désormais arrêtée quand Selo Ops l'archive, comme le fait « Archiver », au lieu de rester ouverte dans Claude Code ; elle affiche « Arrêtée » sous son parent.
- Modifié — Sur Sessions live, le « Vérificateur » s'affiche comme une seule session, son exécution la plus récente, au lieu d'empiler ses lots passés dans la liste et dans « Archivées » ; son centre les liste sous « Exécutions précédentes », chacune s'ouvrant d'un clic. ([blueprint](blueprints/2026-11-17-worker-runs.md))
- Ajouté — Sur Sessions live, une session démarrée pour une autre (depuis « Action suivante » dans une nouvelle session, par le « Vérificateur » ou par un orchestrateur) s'affiche juste en dessous comme sous-session, repliable avec « {N} sous-sessions », et le parent se classe selon son enfant le plus urgent ; « Sous-sessions » et « Lancée par » les relient dans le détail. « Nouvelle session » › « Avancé » propose « Orchestrer » : une session à qui vous parlez, qui démarre chaque travail comme sous-session, et dont celles qui sont finies s'archivent seules. ([blueprint](blueprints/2026-11-17-sub-sessions.md))
- Ajouté — Chaque champ de texte sur plusieurs lignes (une réponse, une réponse à une attente, la demande d'une nouvelle session, une question à un projet) a un micro « Dicter » : parlez, et le texte entendu est inséré au curseur pour que vous le relisiez avant d'envoyer ; il demande votre clé OpenAI, enregistrée dans « Réglages » › « Dictée ». ([blueprint](blueprints/2026-11-17-dictation.md))
- Modifié — Sur Sessions live, le « Vérificateur » s'affiche désormais sous le titre « Worker Vérificateur », sa demande en dessous, au lieu de son long premier prompt, workers passés archivés compris ; vous pouvez le renommer ou effacer son nom comme tout autre nom. ([blueprint](blueprints/2026-11-17-worker-name.md))
- Ajouté — Sur Sessions live, une « Action suivante » déjà lancée affiche une marque grise « Déjà lancée » qui dit où et il y a combien de temps, et la relancer demande d'abord « Êtes-vous sûr ? », pour qu'un clic de trop ne démarre jamais deux fois le même travail. ([blueprint](blueprints/2026-11-17-next-launched.md))
- Ajouté — « Réglages » › « Lancement » contient « Worker de vérification » : tant que lui et « Lancer les sessions en CLI » sont activés, une session « Vérificateur » en arrière-plan lit les sessions qui finissent en « Job done » ou « Arrêtée », et vous demande sur vos appareils quelles corrections de Selo Ops lancer, chacune dans sa propre session. ([blueprint](blueprints/2026-11-17-workers.md))
- Ajouté — Sur Sessions live, vous pouvez renommer une session pour la retrouver dans la liste, lancer aussitôt une « Action suivante » dans la même session ou dans une nouvelle, et atteindre la commande de reprise, l'id de la session et son écran depuis « Plus d'actions ». ([blueprint](blueprints/2026-11-17-session-actions.md))
- Ajouté — « Réglages » contient désormais « Lancer pilot en autonome » (`SELO_PILOT`) et « Atterrir les worktrees sans me demander » (`SELO_LAND`) sous « Pendant le travail », et « Vos réglages » de l'aide explique les deux.
- Modifié — Sessions live tient sur un écran : l'en-tête tient sur une ligne, et une session ouverte s'affiche en trois colonnes (la liste compacte, la session et ses actions, un panneau avec les onglets « Détails », « Fichiers » et « Conversation »), la conversation rendue en Markdown avec ses appels d'outils condensés. ([blueprint](blueprints/2026-11-17-three-column-detail.md))
- Corrigé — L'app Windows installée montre désormais pourquoi Selo Ops n'a pas pu démarrer, avec « Réessayer », au lieu d'une fenêtre vide.
- Modifié — « Réglages » contient désormais « Répondre dans Selo Ops » et le délai d'attente des questions avant leur affichage dans Claude Code (1, 3, 5 ou 9 min 30, ou un nombre de secondes), ses sections disant quand chaque réglage s'applique ; l'en-tête n'affiche plus « Réponses dans Claude Code » en ambre que pendant que les réponses repartent vers Claude Code, un clic ouvrant « Réglages ». ([blueprint](blueprints/2026-11-17-answers-settings.md))
- Ajouté — L'app Windows accepte des commandes, pour que vous ou Claude la pilotiez sans la zone de notification : `selo-ops.exe --restart` redémarre ce qu'elle a démarré, `--mode build` ou `--mode dev` change son mode, sans amener sa fenêtre au premier plan.

### 2026-11-16

- Modifié — Les questions en attente d'une session sont plus faciles à répondre dans son détail : plusieurs questions s'affichent une à la fois, en diapositives avec un onglet par question coché une fois répondue, un choix passant à la suivante ; les options courtes se placent côte à côte en boutons, et « Autre réponse… » ne déplie le texte libre que si vous le voulez, si bien qu'une question unique se résume à des boutons à toucher.
- Ajouté — Selo Ops peut tourner comme une app Windows à part entière sur la machine hôte : sa fenêtre montre les mêmes pages, son icône dans la zone de notification porte le nombre de sessions « à traiter » et un menu (mode « Build » ou « Dev », redémarrer, démarrer avec Windows, quitter), et une session qui a besoin de vous déclenche une notification Windows qui l'ouvre. ([blueprint](blueprints/2026-11-16-desktop-app.md))
- Ajouté — Sur « Live », « Sélectionner des sessions » permet de cocher plusieurs sessions et de toutes les archiver d'un coup, après une confirmation qui résume ce qui mériterait une vérification (non terminées, notées, signalées, sessions CLI arrêtées d'abord).
- Ajouté — Une session lancée depuis Selo Ops s'affiche désormais aussitôt dans la liste, « Démarrage… », et passe à l'ambre « Bloquée au démarrage » quand elle n'a pas démarré après 30 s (une boîte de dialogue de Claude Code qui attend sur le PC) : vous voyez son « Écran » et pouvez l'« Arrêter », jusqu'à ce que la session démarre vraiment et prenne sa place. ([blueprint](blueprints/2026-11-16-launch-visible.md))
- Modifié — Les questions et permissions se répondent désormais dans Selo Ops par défaut : l'interrupteur de l'en-tête est renommé « Répondre dans Selo Ops », activé sauf si vous le désactivez (ambre quand il est désactivé), et chaque question ou permission en attente a « Répondre dans Claude Code » pour la renvoyer aussitôt à la boîte de dialogue de Claude Code. ([blueprint](blueprints/2026-11-16-answers-first.md))
- Ajouté — Le détail d'une session CLI en cours a désormais « Écran » : ce que Claude Code montre dans son terminal, en lecture seule, en texte brut disposé comme à l'écran et rafraîchi toutes les 5 s tant que la section est ouverte ; replié par défaut dans le panneau latéral. ([blueprint](blueprints/2026-11-16-session-screen.md))
- Corrigé — Répondre à une session CLI inactive depuis son détail relance désormais cette même session, au lieu d'en démarrer une copie à côté de l'originale.
- Modifié — La fenêtre « Nouvelle session » est retravaillée pour le téléphone : une colonne, chaque bouton et choix assez grand pour être touché, et « Lancer la session » reste visible au-dessus du clavier pendant la saisie ; son avis « WIP » disparaît.
- Ajouté — « Je suis au téléphone » dans l'en-tête : tant qu'il est activé, les questions et permissions de chaque session attendent jusqu'à 9 min 30 dans Selo Ops, affichées en entier avec leur temps restant, et vous y répondez depuis le détail de la session (une option, vos propres mots, ou autoriser / refuser avec un message) avant que Claude Code affiche sa boîte de dialogue. ([blueprint](blueprints/2026-11-16-phone-answers.md))
- Ajouté — Tant que « Lancer les sessions en CLI » est activé, le détail d'une session CLI dont le tour est fini ou qui s'est arrêtée permet d'y répondre depuis « Ce qui est attendu » : « Oui, commit », « Continue » ou vos propres mots, et la session reprend en arrière-plan, téléphone d'abord. ([blueprint](blueprints/2026-11-16-idle-reply.md))
- Modifié — Les notifications atteignent désormais votre téléphone et votre ordinateur même quand Selo Ops est fermé : touchez « Activer les notifications sur cet appareil » sous la cloche une fois par appareil, et les états cochés, les sessions signalées et leurs interrupteurs « Me notifier » sont les mêmes sur chaque appareil ; un appareil qui affiche l'app à l'écran reste silencieux. ([blueprint](blueprints/2026-11-16-web-push.md))
- Ajouté — Le détail d'une session a désormais « Conversation » : l'échange entre vous et Claude lu depuis son transcript, le plus récent en bas et mis à jour en direct, avec « Plus anciens » pour les messages précédents, les collages repliés et chaque appel d'outil sur une ligne ; cela marche aussi pour les sessions hors selo et se lit bien sur un téléphone. ([blueprint](blueprints/2026-11-16-conversation.md))
- Ajouté — Tant que « Lancer les sessions en CLI » est activé, une « Action suivante » reçoit « Lancer » à côté de « Copier » (un clic sur l'icône de la liste l'ouvre aussi) : après une courte confirmation donnant la commande, le dossier et le mode de permission, elle démarre la commande dans une nouvelle session d'arrière-plan, la session d'origine restant telle quelle. ([blueprint](blueprints/2026-11-16-next-start.md))
- Ajouté — Selo Ops peut désormais s'ouvrir depuis votre téléphone via un VPN privé (Tailscale), une fois le nom VPN de la machine listé dans `SELO_OPS_ALLOWED_HOSTS` (voir `docs/phone-access.md`) ; toute autre adresse, et toute modification envoyée depuis une page web étrangère, est refusée.
- Corrigé — Une session démarrée depuis Selo Ops est liée à sa vraie session Claude Code dès son lancement, de sorte que son étiquette « CLI » et « Arrêter » ne dépendent plus du fait que Selo Ops l'ait d'abord vue tourner.

### 2026-10-28

- Modifié — Un dossier sans planification selo (ni manifeste, ni spec, ni blueprint) qu'une session ouvre par hasard n'apparaît plus sur la page « Projets », ni dans son compte ni dans la liste des projets de « Nouvelle session » : ses sessions s'affichent toujours sur « Live » sous le nom de son dossier.
- Ajouté — Une session démarrée depuis Selo Ops, ou toute session d'arrière-plan de Claude Code, affiche désormais une petite étiquette « CLI » (« App » pour une session démarrée par l'app de bureau), s'ouvre dans l'app Claude par Remote Control avec « Ouvrir », et peut être arrêtée avec « Arrêter » : Claude Code l'arrête, elle affiche « Arrêtée depuis Selo Ops » jusqu'à son prochain tour, et « Archiver » sur une telle session l'arrête d'abord (« Arrêter et archiver ? »). ([blueprint](blueprints/2026-10-28-cli-sessions.md))
- Ajouté — « Nouvelle session » démarre désormais la session pour vous : une fois « Lancer les sessions en CLI » activé dans « Réglages », « Lancer la session » montre un récap (le projet, le dossier, la commande, un interrupteur « Mode auto ») et démarre une session Claude Code en arrière-plan avec Remote Control activé, à suivre ici ou dans les apps Claude ; tant que le mode est désactivé, les boutons « Nouvelle session » restent désactivés avec une indication. ([blueprint](blueprints/2026-10-28-cli-launch.md))
- Modifié — L'en-tête affiche désormais le logo de Selo Ops, l'icône de l'app à côté d'un logotype « SELO OPS » avec « OPS » dans la couleur d'accent, dans les deux thèmes.
- Corrigé — Le point pulsant d'une session « En cours » pulse désormais par paliers, de sorte qu'un onglet Selo Ops ouvert n'occupe plus la carte graphique en continu.
- Corrigé — Une session dont un sous-agent d'arrière-plan poursuit le travail n'affiche plus « Tour terminé » après chaque court échange avec elle : elle reste « En cours » jusqu'à ce que ce sous-agent termine.
- Corrigé — Une session dont le tour s'est terminé alors que le hook de fin de tour de selo n'a pas pu l'enregistrer ne reste plus « En cours » indéfiniment : elle affiche « Tour terminé » dès que Claude Code devient inactif, et son détail cesse d'y compter le temps.
- Ajouté — Un onglet « Stats » montre les tokens consommés par vos sessions et vos questions sur 7, 30 ou 90 jours ou depuis toujours, pour tous les projets ou un seul : des tuiles, un graphique par jour (par semaine au-delà de 90 jours) empilé par nature, la répartition par projet, par modèle et par type de travail, et les 10 sessions qui ont le plus consommé, chacune ouvrant son détail sur Live. ([blueprint](blueprints/2026-10-28-usage-stats.md))
- Ajouté — Sur un projet, « Demander à Claude » dans la section « Specs » pose une question sur toutes les specs à la fois ; chaque réponse montre désormais les tokens qu'elle a consommés, chaque nature au survol ; « Résume » disparaît, « Explique-moi vite » reste. ([blueprint](blueprints/2026-10-28-ask-claude-specs.md))
- Ajouté — La liste « Blueprints » d'un projet est groupée par période (« Cette semaine », « La semaine dernière », le reste du mois, puis un groupe replié par mois antérieur), et peut être filtrée par une recherche sur le titre et par des puces des pages et fiches de domaine que touche chaque blueprint ; les filtres restent dans l'adresse.
- Modifié — La vue d'un projet compte désormais ses blueprints fermés (« Terminé » ou « Legacy ») sur le total dans sa première tuile, « Blueprints fermés », au lieu des ouverts.

### 2026-10-27

- Ajouté — La page des projets peut interroger Claude sur un blueprint, une spec ou tout le projet : un onglet « Questions » sur le panneau d'un blueprint ou d'une fiche propose « Explique-moi vite », « Résume » ou une question libre, et « Demander à Claude » interroge sur tout le projet ; Claude ne fait que lire le projet, répond en français en quelques minutes, et les réponses restent jusqu'à leur suppression. ([blueprint](blueprints/2026-10-27-ask-claude.md))
- Modifié — L'avis « WIP » de la fenêtre « Nouvelle session » est désormais ambre, pour qu'il ressorte.
- Ajouté — La fenêtre « Fichiers modifiés » a un bouton « Plein écran » à côté de « Fermer » : la fenêtre remplit alors tout l'écran, explorateur et diff côte à côte sur toute sa largeur, pour lire le plus de code possible ; Échap ou le bouton la rétablit.
- Ajouté — La fenêtre « Nouvelle session » affiche un avis « WIP » sous sa ligne du haut : la fenêtre est à retravailler.
- Corrigé — L'en-tête montre de nouveau les plugins selo installés, sous leurs nouveaux noms « selo-flow » et « selo-feed », et chaque commande copiée depuis l'aide, « Nouvelle session » et l'étape suivante d'une session se lit `/selo-flow:…`. ([blueprint](blueprints/2026-10-27-plugin-rename.md))
- Corrigé — L'« Action suivante » d'une session ne liste plus deux fois la même étape suivante quand son prompt de reprise et son done footer donnent deux commandes pour le même blueprint (build, puis pilot) : la ligne du footer s'affiche une fois, avec son résumé, et la liste, les cartes et le détail copient cette même commande.
- Modifié — L'historique d'une session, désormais « Déroulé de la session », montre chaque prompt de la session, pas seulement le dernier : chaque prompt antérieur est une ligne repliée avec son heure, sa demande et sa durée, qui s'ouvre sur ses propres chapitres et sous-agents ; les chapitres du prompt en cours suivent, comme avant.
- Ajouté — Un mode zen sur Sessions live, par son bouton au bout de la barre de réglages ou la touche Z : les en-têtes et la barre de réglages laissent place à une fine bande avec les comptes, les réglages en vigueur en pastilles à retirer par « × », l'heure du rafraîchissement, « Nouvelle session » et la sortie ; il reste actif jusqu'à ce que vous le quittiez.
- Ajouté — La vue d'un projet montre désormais son changelog en frise : un nœud par jour, le plus récent d'abord, chaque changement étiqueté « Ajout », « Modification » ou « Correction » dans sa propre couleur, avec un lien qui ouvre son blueprint à côté de la page.
- Modifié — Une maquette validée et commitée dans un worktree reste désormais sous « Reprendre » dans « Nouvelle session » jusqu'au landing de son worktree sur la branche de base ; l'aide explique `--worktree`, sous la voie choisie et dans les options de chaque skill. ([blueprint](blueprints/2026-10-27-worktree-option.md))
- Modifié — Le « Déroulé du tour » d'une session se lit désormais en chapitres, du plus ancien au plus récent : un bloc bordé par étape dans la couleur de sa voie, avec sa durée et le temps passé à vous attendre ; seul le chapitre en cours est déplié, un clic ouvre un chapitre passé sur ses passages et sous-agents, et l'en-tête replié donne le chemin des voies (« pilot › blueprint › build · Étape 1 »).
- Corrigé — Dans l'explorateur de la fenêtre des fichiers, le fichier sélectionné se lit désormais comme une ligne légèrement teintée, au lieu d'une barre fine qui s'incurvait en croissant sur son bord gauche.
- Modifié — Les « Fichiers modifiés » d'une session montrent désormais le statut de chaque fichier et ses lignes ajoutées et supprimées, et ouvrent les fichiers dans une fenêtre à part, comme un éditeur : un explorateur avec un filtre à gauche, des onglets et le diff à droite, ses lignes numérotées, unifié ou côte à côte, avec une barre pour sauter entre ses commits.
- Modifié — Dans le « Déroulé du tour » d'une session, la même étape répétée à la suite se lit désormais comme une seule ligne, avec une pastille par passage et son temps total ; un chevron déplie les passages, et les sous-agents sont en retrait sous l'étape où ils ont démarré.
- Ajouté — Dans la liste des sessions, une session qui travaille dans un worktree montre un petit sapin ; le survoler ou le toucher donne le nom du worktree, sa branche et son dossier, et la recherche trouve aussi une session par le nom de son worktree.
