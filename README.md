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

Dans le tableau de bord, ouvrez **Plus → Dossier de synchronisation**. Collez le lien
Google Drive du dossier qui contient les fichiers de mods, puis sélectionnez ce même
dossier dans l'Explorateur avec Google Drive pour ordinateur. Chaque PC configure son
propre chemin. Vous pouvez aussi enregistrer et tester le lien seul. Le menu permet
ensuite de vérifier, modifier ou retirer le dossier.

Le test vérifie la réponse de la page Google Drive et la lecture du dossier local
séparément. L'accès à un partage privé passe par le compte connecté à Google Drive
pour ordinateur. Le test ne vérifie pas l'état de synchronisation des fichiers.

Les scripts `mp` compatibles récupèrent les fichiers manquants directement dans ce
dossier pour les mods hors CurseForge déclarés sans URL dans `mods.json`. Le nom et
l'empreinte SHA1 doivent correspondre à ceux du modpack. Placez les builds d'essai
dans un autre dossier.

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
