# Cascado — Spécifications de la PWA

Version 1.67 · Langue du produit : français

## Périmètre

Deux joueurs partagent un mécanisme de cinq roues à deux faces. Chaque place accepte un humain ou une IA locale : humain/humain, humain/IA ou IA/IA. L’interface privilégie le portrait sur smartphone, notamment les écrans de 414 × 896 pixels CSS. Le plateau utilise l’espace disponible sans défilement pendant les gestes de rotation.

**Options → Glissières et pions** propose cinq pions avec une glissière ou dix pions avec deux glissières par face. Dix pions est le défaut. La préférence locale `ddc-token-count` accepte uniquement 5 ou 10 et concerne les nouvelles parties. Une reprise et une revanche conservent le format de la partie, même après changement de préférence.

Le calage et le départ sont fixes, reconstitués à partir de deux photographies du même jeu. **Options → Ordre de départ** propose `ordered` (dans l’ordre, défaut) ou `shuffled` (mélangés), mémorisé sous `ddc-token-order`. Une nouvelle partie mélangée utilise une graine cryptographique fraîche ; le même ordre initial s’applique aux deux faces, séparément dans chaque série. Une reprise et une revanche conservent le mode et le mélange initial, même après changement des options. Les sorties restent de 1 à 5 dans chaque série. Le premier joueur est tiré au sort à chaque lancement, y compris en revanche. Aucun autre calage ou départ des roues n’est proposé.

## Géométrie et départ

Les profils sont `GEOMETRY_VERSION = ddc-original-photos-v1` pour dix pions et `ORIGINAL_FIVE_GEOMETRY_VERSION = ddc-original-photos-five-v1` pour cinq pions. Ils partagent les mêmes roues, décalages et angles initiaux. Les deux entrées du format dix pions sont remplacées par une entrée centrale dans le format cinq pions.

| Roue | Encoches par face | Décalage entre faces | Angle physique au départ |
| --- | --- | --- | --- |
| 1 | 1 | 81,920° | 355,920° |
| 2 | 3 | 96,680° | 26,545° |
| 3 | 2 | 102,736° | 114,113° |
| 4 | 4 | 20,663° | 7,363° |
| 5 | 5 | 15,754° | 34,605° |

Les valeurs complètes sont `ORIGINAL_PHOTO_DELTAS` et `ORIGINAL_PHOTO_START_ANGLES` dans [geometry.js](../src/geometry.js). Le décalage inclut la convention de réflexion de la face adverse définie par `notchAngle` ; il n’est pas une simple différence entre deux angles vus de face. [starting-position.js](../src/starting-position.js) associe le départ `original-v1` au profil.

Ces mesures photographiques sont estimées. Elles ne garantissent pas une reproduction exacte de toutes les éditions physiques ou l’équivalence de chaque situation entre les deux faces. Les profils historiques gardent leurs constantes propres pour la recherche et la lecture des données anciennes.

## Tour et résultat

À son tour, le joueur choisit une roue autorisée et peut la tourner dans les deux sens, s’arrêter et reprendre cette même roue. La dernière roue jouée par l’adversaire est interdite. L’exception s’applique lorsque le dernier pion du joueur est encore dans la roue 5.

Un pion passe quand les deux ouvertures se font face dans l’axe du conduit et qu’une réception libre existe. Le seuil commun est de 26 unités libres sur une ouverture de 28. Le moteur rejoue l’ensemble de la trajectoire angulaire ; une grande rotation ne saute pas les événements intermédiaires.

Le propriétaire des pions gagne lorsque toutes ses séries sortent dans l’ordre de 1 à 5. En dix pions, les deux séries peuvent alterner. Une sortie hors ordre fait perdre son propriétaire. Les sorties simultanées doivent former les prochains numéros consécutifs de chaque série concernée. Si des événements simultanés désignent des gagnants différents, la partie est nulle.

Dès qu’une chute décide du résultat, la rotation s’arrête. Les chutes visibles se terminent puis le résultat est annoncé automatiquement, sans attendre la validation du tour. Le résultat révélé est compté une seule fois dans les statistiques.

## Commandes et retour visuel

Le doigt peut saisir une roue ou une zone légèrement plus large autour d’elle. Le glisser circulaire est mesuré depuis son centre ; une zone neutre évite les rotations instables près du moyeu. Le guidage centre les ouvertures sur les passages de la face manipulée. Poursuivre le geste permet de quitter un cran.

Le repère devient doré quand la roue est calée. Le clic, le halo et la vibration facultative nécessitent un passage réellement ouvert entre deux ouvertures de cette face ; une préparation face à une réception fermée ne les déclenche pas. Le guidage ne lit aucun jeton adverse.

Au clavier, Entrée ou Espace sélectionne une roue ; les flèches gauche/droite avancent par crans assistés de 6° au maximum. Les boutons discrets du plateau permettent la pause et le réglage sonore.

Les jetons collectés de l’adversaire apparaissent en transparence dans le réceptacle inférieur, avec un compteur. Les autres jetons et trajectoires adverses restent cachés. Les glissières de collecte sont inclinées, avec le numéro 1 au point bas.

Les règles présentent une démonstration lente en 3D des deux faces, avec les moyeux en relief, pause et changement de face. Elle utilise le format de la partie compatible en cours, sinon celui des prochaines parties. Elle n’emploie aucune position de la sauvegarde.

## Passage du téléphone

Entre deux humains, **Terminer et masquer** sauvegarde le tour et masque le plateau. L’écran indique **Passe le téléphone à…**, puis un seul bouton **Je suis… — afficher mon plateau**. Une pause, un changement d’onglet ou une interruption retire l’autorisation de révélation.

En humain/IA, le plateau humain reste affiché pendant le tour de l’IA et ses roues tournent progressivement. Le téléphone ne change pas de main. En IA/IA, la partie est observable et peut être mise en pause. Les vitesses Lent, Normal, Rapide et Full sont modifiables pendant la partie et ne changent pas le niveau de calcul.

## IA

Les niveaux Facile, Normal, Difficile et Expert utilisent les mêmes règles et les mêmes informations autorisées : leur face, les roues communes et leur historique propre. Aucun emplacement, numéro, trajet ni verdict caché adverse ne parvient au planificateur.

Facile privilégie les gains immédiats avec des choix variables parmi les coups sûrs. Normal compare deux candidats avec leurs conséquences possibles ; Difficile en compare trois. Expert examine un quatrième candidat et le retient seulement s’il améliore l’anticipation sans réduire la progression immédiate ni la sécurité estimées. Les rotations adverses simulées sont des hypothèses mécaniques, sans observation de leurs pions ni connaissance de leur stratégie. Une recherche plus large ne garantit pas une victoire dans chaque duel.

Le calcul s’effectue dans un worker local. Les niveaux ne reçoivent aucune information différente selon la face ou le premier joueur. Les temps d’attente et d’animation sont indépendants du niveau.

## Noms, sauvegarde et statistiques

Un humain choisit un prénom mémorisé ou crée un nouveau nom, limité à 20 caractères et traité comme texte simple. Une petite croix retire un prénom de la liste locale sans changer les sauvegardes ni les profils statistiques. Une IA est nommée automatiquement et ne propose que son niveau.

La sauvegarde et son journal utilisent IndexedDB. Les écritures sont ordonnées et le passage de tour attend leur validation. Les noms et préférences sont mémorisés localement, sans compte ni synchronisation.

Les sauvegardes originales cinq/dix pions acceptent les deux ordres initiaux lorsque `isValidStartingTokens` valide leurs métadonnées. Une graine absente ou invalide, ou une propriété inattendue, rend une sauvegarde mélangée incompatible. Une sauvegarde d’un autre profil ou d’une variante retirée reste intacte. Elle n’est ni convertie ni réalignée ; l’accueil explique qu’une nouvelle partie est nécessaire et ne propose pas sa reprise. Seul un nouveau lancement explicite remplace la sauvegarde courante. Les statistiques historiques et les noms restent conservés.

Les statistiques comptent uniquement les résultats révélés, sans doublon au rechargement. Leur remise à zéro demande confirmation. Elle conserve la partie, les préférences et la liste séparée des prénoms mémorisés.

## Audio, partage et PWA

Les sons du jeu et la musique disposent d’interrupteurs et de volumes séparés. Le frottement mécanique suit la vitesse de rotation ; le clic net concerne seulement l’alignement de la face manipulée. Les roues et les chutes adverses restent audibles avec un signal générique, sans fournir de trajet privé. Les jingles de victoire ou de défaite accompagnent un résultat révélé.

Le masque, l’arrière-plan et les tours IA en Full restent silencieux. Aucun son n’est mis en attente pour une reprise ultérieure. L’aide au son relance explicitement l’audio pendant un geste utilisateur. Les licences et crédits figurent dans [SONS-LIBRES.md](SONS-LIBRES.md).

L’installation est facultative dans Safari et Chrome. Le service worker met en cache le jeu et les sons nécessaires ; les pistes de musique de fond se chargent séparément et peuvent manquer hors ligne. Le partage natif, la copie du lien et le QR code désignent uniquement l’adresse publique, sans sauvegarde ni prénom.

Le build produit uniquement les fichiers statiques de `dist/`. Les tests, outils, documents et données de développement ne sont pas distribués par le site. Les outils de simulation utilisent le moteur réel sans lire ni modifier le stockage du navigateur. Sur un départ fixe, les répétitions d’IA déterministes ne constituent pas des essais indépendants.
