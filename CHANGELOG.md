# Changelog

## 0.15.0

- Teste réellement la lecture, l’upload et la suppression du fichier temporaire dans Google Drive.
- Explique que l’e-mail et le mot de passe sont saisis uniquement sur la page officielle Google.

## 0.14.0

- Ajoute correctement les mods et shaderpacks locaux dans `mods.json` avec l’indentation du fichier existant.
- Corrige le plantage de la barre latérale provoqué par une icône vide générée pour un mod sans icône.
- Le bouton d’ajout accepte maintenant les JAR de mods et les ZIP de shaderpacks.

## 0.13.1

- Compare aussi les JAR des dossiers Drive publics en calculant leur empreinte avant de proposer un choix.

## 0.13.0

- Détecte les versions locales et Google Drive différentes d’un même JAR et permet de choisir celle à conserver.
- Demande une confirmation avant de supprimer la version Google Drive ou la copie locale perdante.

## 0.12.1

- Place le nettoyage des configurations dans le menu « Plus » du tableau de bord.

## 0.12.0

- Corrige le rechargement de la liste des mods après synchronisation lorsqu’une configuration n’a pas de JAR associé.
- Embarque les commandes PowerShell dans l’extension pour les utiliser avec un dépôt de modpack compatible, quelle que soit la version de ses scripts `mp`.
- Transmet les options de commande comme `-Instance` lors de l’ajout de JAR et de la synchronisation.
- Ajoute un nettoyage manuel des configurations orphelines avec aperçu et sauvegarde des fichiers retirés.
- Demande confirmation avant de retirer des JAR lors d’une synchronisation depuis VS Code.

## 0.11.0

- Affiche les états Activé, Désactivé et ⚠ Introuvable dans les listes.
- Envoie sur Drive les versions locales hors CurseForge encore absentes, avec une progression par octets.
- Ouvre une liste des fichiers du mod avec les couleurs du thème Git de VS Code.
- Inclut les JAR hors CurseForge dans le ZIP d’import du modpack.
- Utilise l’identifiant Fabric attendu par CurseForge dans le manifeste du ZIP.

## 0.10.1

- Conserve le défilement et la sélection de mods à l’ouverture des menus de la barre latérale.

## 0.10.0

- Synchronisation à partir de la liste locale, de GitHub ou du profil CurseForge.
- Téléchargement Drive de secours avec vérification SHA1 et envoi des nouveaux JAR hors CurseForge après connexion Google.
- Liste des imports Drive, icônes, configurations associées et signalement des JAR introuvables.
- Compteur, filtres, choix du profil, ouverture de configuration et ajout local dans la barre latérale.
- Bouton de test de la sélection avec compteur.

## 0.9.0

- Tableau de bord réorganisé en trois onglets : Mods, Fichiers du pack et Google Drive.
- Écran Google Drive avec lien du dossier partagé, accès local facultatif, vérification et choix des mods manquants.
- Barre latérale centrée sur la liste des mods, avec le nom du profil actif et un bouton Tableau de bord.

## 0.8.1

- Au changement de profil CurseForge, propose de choisir les JAR manquants dans le dossier Google Drive configuré.
- Lit le lien d’un dossier accessible à tous les détenteurs du lien. Pour un dossier privé, utilise Google Drive pour ordinateur.
- Ajoute uniquement les mods sélectionnés et compatibles, sans écraser les JAR installés ni modifier les configurations.

## 0.8.0

- Compare les dossiers de mods et de configurations du profil CurseForge avec la copie partagée sur Google Drive.
- Envoie ou récupère le profil avec les JAR hors CurseForge et les icônes des mods.

## 0.7.0

- Dossier de synchronisation Google Drive configurable par modpack.
- Vérification de la réponse du lien Google Drive et de l'accès au dossier local.
- Récupération des mods locaux sans URL depuis le dossier partagé avec les scripts `mp` compatibles, après vérification SHA1.

## 0.6.0

- nouveau nom : **CurseForge Mod Manager** ;
- nouvelle icône originale pour VS Code et le Marketplace ;
- métadonnées et documentation adaptées au Visual Studio Marketplace ;
- sélection multiple des mods avec `Ctrl+clic`, `Maj+clic` et `Ctrl+Maj+clic` ;
- lancement de la sélection effective selon le tri et les filtres visibles.

## 0.5.1

- ajout de la sélection multiple et du lancement ciblé d'une série de mods.
