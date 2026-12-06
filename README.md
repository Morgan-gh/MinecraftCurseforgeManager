# CurseForge Mod Manager

Gérez un modpack Minecraft CurseForge directement dans VS Code : inventaire des mods, modifications locales, côtés client/serveur, historique Git et lancements de test ciblés.

> Cette extension est un outil communautaire indépendant. Elle n'est ni affiliée à CurseForge, ni approuvée par CurseForge ou Overwolf.

## Fonctionnalités

- tableau de bord synthétique du modpack ;
- liste filtrable et triable des mods, resource packs, shader packs et datapacks ;
- inspection des fichiers modifiés et comparaison avec le pack de référence ;
- gestion des côtés client, serveur ou commun ;
- historique Git par mod ;
- sélection multiple avec `Ctrl+clic` et sélection de plage avec `Maj+clic` ;
- lancement de Minecraft avec uniquement les mods sélectionnés et leurs dépendances ;
- accès aux commandes de synchronisation, export, test et packaging du projet.

## Prérequis

L'extension accompagne un dépôt de modpack utilisant les scripts `mp` de [Minecraft-Serveur-Arcane-Sorcerer](https://github.com/Morgan-gh/Minecraft-Serveur-Arcane-Sorcerer). Le dossier ouvert doit contenir `mp.cmd`, `mods.json` et l'index `.mp/index.json` généré par `mp index`.

## Utilisation

1. Ouvrez le dossier du modpack dans VS Code.
2. Cliquez sur l'icône **CurseForge Mod Manager** dans la barre d'activité.
3. Lancez **Relire le modpack** si l'index n'existe pas encore.
4. Utilisez le tableau de bord ou les vues latérales pour inspecter et tester les mods.

Pour tester une série contiguë, cliquez sur le premier mod puis faites `Maj+clic` sur le dernier. `Ctrl+clic` ajoute ou retire un mod de la sélection.

## Dossier partagé Google Drive

Dans le tableau de bord, ouvrez **Plus → Dossier de synchronisation**. Renseignez
le lien du dossier partagé et sélectionnez-le dans Google Drive pour ordinateur.
Chaque PC sélectionne son propre chemin vers le même dossier partagé. Le plugin
trouve les dossiers `mods/` et `config/` dans le profil CurseForge sélectionné.

- **Comparer avec Google Drive** liste les fichiers présents d'un seul côté et les différences de contenu.
- **Envoyer le profil** partage les JAR, y compris les mods hors CurseForge, les configurations et les icônes disponibles.
- **Récupérer le profil** applique cette copie au profil sélectionné et met à jour la liste des mods. Les fichiers remplacés ou retirés sont sauvegardés dans `.mp-drive-backups/` dans le profil.

Fermez Minecraft avant l'envoi ou la récupération. Attendez la fin du transfert
dans Google Drive pour ordinateur avant de lancer une action sur un autre PC.

## Installation

Recherchez **CurseForge Mod Manager** dans l'onglet Extensions de VS Code, ou ouvrez sa [page Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=arcane-sorcerer.curseforge-mod-manager).

Installation locale depuis le dépôt du modpack :

```powershell
.\mp vscode
```

Ou téléchargez le fichier `.vsix` depuis la dernière [release GitHub](https://github.com/Morgan-gh/MinecraftCurseforgeManager/releases/latest), puis utilisez **Extensions → … → Install from VSIX** dans VS Code.

## Développement

```powershell
node --test model.test.js shared-mods.test.js
```

Les problèmes et propositions sont suivis dans les [issues GitHub](https://github.com/Morgan-gh/MinecraftCurseforgeManager/issues).
