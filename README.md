# Cascado

Version 1.67 · PWA en français pour deux joueurs, principalement en portrait sur smartphone.

[Jouer à Cascado](https://hesge.github.io/Cascado/) · [Code source](https://github.com/HESGE/Cascado)

Tournez cinq roues communes pour faire descendre vos pions dans le bon ordre. Chaque joueur voit sa face. Une partie peut opposer deux humains, un humain et une IA, ou deux IA.

## Jouer

Dans **Options → Glissières et pions**, choisissez une glissière avec cinq pions ou deux glissières avec dix pions par face. Dix pions est le choix par défaut. Le choix est mémorisé pour les prochaines nouvelles parties ; une reprise et une revanche conservent le format de la partie.

Les deux formats partagent le calage et le départ reconstitués à partir de deux photos du même jeu original. Dans **Options → Ordre de départ**, choisissez les pions dans l’ordre (défaut) ou mélangés. Une nouvelle partie tire un mélange frais, identique pour les deux faces. Une reprise et une revanche conservent le mode et le mélange initial, même après changement d’option. Les sorties restent de 1 à 5 dans chaque série. Le premier joueur est tiré au sort à chaque nouvelle partie et revanche.

À votre tour, choisissez une roue et faites glisser le doigt autour de son centre. Vous pouvez changer de sens et reprendre cette même roue avant de terminer le tour. Le guidage centre les ouvertures sur les passages. La roue jouée précédemment par l’adversaire est interdite, sauf lorsque votre dernier pion est encore dans la roue 5.

Sortez les pions de 1 à 5 dans chaque série pour gagner. Avec dix pions, vous pouvez alterner les deux séries. Une sortie hors ordre fait perdre son propriétaire. Le résultat apparaît dès la chute décisive, après son animation, sans attendre la validation du tour.

Entre deux humains, **Terminer et masquer** cache le plateau avant le passage du téléphone. Le destinataire l’affiche avec un seul bouton à son prénom. Contre une IA, le plateau humain reste affiché pendant les rotations adverses.

Les règles proposent un aperçu lent en 3D des deux faces. Le QR code de **Partager l’application**, dans Options, partage uniquement l’adresse publique du jeu.

## IA et informations privées

Les quatre niveaux **Facile, Normal, Difficile et Expert** utilisent les mêmes règles et les mêmes informations autorisées. Ils reçoivent leur propre face et les informations mécaniques communes ; aucun jeton, trajet ni résultat caché adverse n’est fourni au planificateur.

Facile privilégie le gain immédiat et varie ses choix parmi des mouvements sûrs. Normal compare deux options avec leurs conséquences possibles, Difficile en compare trois. Expert examine une quatrième option et la retient seulement si elle améliore l’anticipation sans sacrifier la progression immédiate ni la sécurité estimées. Les réponses mécaniques simulées restent hypothétiques. Une recherche plus large ne garantit pas de gagner chaque duel.

Les calculs sont locaux. La vitesse **Lent / Normal / Rapide / Full**, modifiable pendant la partie, change les animations et les pauses sans changer le niveau.

## Installation, sauvegarde et son

Le jeu fonctionne dans Safari ou Chrome sans installation. Pour l’ajouter à l’écran d’accueil sur iPhone, ouvrez le lien dans Safari puis utilisez **Partager → Sur l’écran d’accueil**. Sur Android, utilisez **Installer l’application** dans le navigateur. Attendez l’indication **Prêt hors ligne** avant de couper la connexion.

Les parties, prénoms mémorisés, préférences et statistiques restent dans le navigateur de cet appareil. Ils ne sont pas inclus dans le lien de partage. Une ancienne sauvegarde utilisant un autre calage reste conservée mais ne peut pas être reprise dans cette interface ; seule une nouvelle partie explicitement lancée la remplace. La remise à zéro des statistiques demande confirmation et conserve les prénoms mémorisés et la partie.

Les sons et la musique ont des interrupteurs et volumes séparés dans Options. Le clic d’alignement concerne uniquement les passages de votre face ; les roues et les chutes adverses restent audibles avec un signal générique. Le masque, l’arrière-plan et les tours IA à vitesse Full restent silencieux. Si nécessaire sur iPhone, désactivez le mode silencieux et utilisez **Son : aide et test**. Les musiques de fond se chargent individuellement et peuvent manquer hors ligne.

Pour une mise à jour PWA, fermez les autres fenêtres du jeu, acceptez la mise à jour proposée à l’accueil, puis fermez et rouvrez l’application. La sauvegarde reste sur l’appareil.

## Géométrie

Le profil dix pions est `ddc-original-photos-v1` ; celui à cinq pions est `ddc-original-photos-five-v1`. Les décalages entre faces pour les roues 1 à 5 sont **[81,920° ; 96,680° ; 102,736° ; 20,663° ; 15,754°]**. Les angles physiques de départ sont **[355,920° ; 26,545° ; 114,113° ; 7,363° ; 34,605°]**.

Les constantes complètes et la convention de réflexion figurent dans [geometry.js](src/geometry.js), et le départ `original-v1` dans [starting-position.js](src/starting-position.js). Ces mesures photographiques restent estimées ; elles ne prouvent ni une reproduction exacte de toutes les éditions physiques ni un équilibre universel.

## Développement et vérification

Node.js 20 ou ultérieur suffit pour le serveur, les tests unitaires et le build :

```sh
npm run dev
npm run check
npm test
npm run build
node scripts/serve.mjs --dist
```

Le serveur utilise le port 4173 par défaut ; `PORT` permet de le changer. Arrêtez le serveur de développement avant de lancer celui de `dist/` sur le même port. Les tests navigateur nécessitent une installation Playwright avec Chromium et WebKit. `DDC_PLAYWRIGHT_MODULE` peut désigner son module externe et `DDC_BROWSER_TEST_URL` l’adresse du serveur de recette.

Le build copie les ressources locales dans `dist/` et calcule l’empreinte du cache hors ligne. Il ne publie rien. Les outils et documents ne sont pas inclus dans `dist/`. Le workflow GitHub Pages vérifie le projet, exécute les tests puis déploie ce dossier statique.

## Simuler sans interface

La simulation emploie le moteur réel et les mêmes IA, sans navigateur :

```sh
npm run simulate -- --games 100 --ai1 hard --ai2 hard --seed 42 --json
```

Le défaut est le départ photographique fixe avec dix pions ordonnés. Ajoutez `--tokens 5` pour une glissière. `--starts original` et `--starts classic` utilisent ce même départ sur le profil courant. Le premier joueur alterne entre les parties. `npm run simulate -- --help` décrit les options.

Normal, Difficile et Expert sont déterministes à position et paramètres identiques. Cent parties répètent donc ce départ avec les deux premiers joueurs ; elles ne sont pas cent essais indépendants ni cent positions différentes. La graine reproduit les choix variables de Facile et ne change pas les angles du départ original.

Les anciens profils et leurs protocoles restent des outils de laboratoire explicitement sélectionnés, sans option dans l’interface. La simulation ne lit ni ne modifie la sauvegarde ou les statistiques du navigateur. Une limite atteinte produit une partie inachevée, sans inventer d’égalité.

## Documentation et ressources

- [Spécifications de la PWA](docs/SPECIFICATIONS-PWA.md)
- [Sons et crédits](docs/SONS-LIBRES.md)
- [Fiche de recette](docs/RECETTE-V1.md)

Les licences des ressources audio accompagnent les fichiers distribués. Les documents de conception, tests et outils restent séparés des ressources du jeu.
