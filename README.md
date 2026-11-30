# Minecraft CurseForge Manager

Extension VS Code pour gérer un modpack CurseForge rangé dans un repo git :

- tableau de bord ;
- mods modifiés et historique git de chaque mod ;
- côtés client / serveur ;
- lancement de Minecraft avec tout le pack, ou seulement quelques mods et leurs dépendances.

Elle s'appuie sur les scripts `mp` du repo du modpack, dont elle est un sous-module (dossier `vscode/`).

## Installer

- **Avec le repo du modpack :** `.\mp vscode`.
- **Sans le repo :** télécharge le `.vsix` de la dernière [release](../../releases/latest). Ensuite, dans VS Code : Extensions > `...` > *Install from VSIX*.

## Publier une version

Depuis le repo du modpack :

1. Monte `version` dans `package.json`.
2. Lance `.\mp vscode -Release`. La commande fabrique le `.vsix`, l'installe et crée la release GitHub `v<version>`.

Tests : `node model.test.js`.
