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

Sur Windows, ouvrez un dépôt de modpack contenant un `mods.json` au format [Minecraft-Serveur-Arcane-Sorcerer](https://github.com/Morgan-gh/Minecraft-Serveur-Arcane-Sorcerer). L’extension fournit ses commandes PowerShell et génère l’index `.mp/index.json` à partir du dépôt et du profil CurseForge. La version installée de l’extension détermine quelles commandes sont utilisées dans VS Code.

## Utilisation

1. Ouvrez le dossier du modpack dans VS Code.
2. Cliquez sur l'icône **CurseForge Mod Manager** dans la barre d'activité.
3. Lancez **Relire le modpack** pour actualiser la liste.
4. Cliquez sur un mod dans la barre latérale pour l'inspecter, ou sur **Tableau de bord** à côté du nom du modpack pour retrouver toutes les commandes.

Pour tester une série contiguë, cliquez sur le premier mod puis faites `Maj+clic` sur le dernier. `Ctrl+clic` ajoute ou retire un mod de la sélection.

## Dossier partagé Google Drive

Dans l'onglet **Google Drive**, enregistrez le lien du dossier partagé et utilisez
**Tester la connexion et les droits**. Le lien seul permet la lecture d'un dossier
public. Pour un dossier privé ou pour envoyer des JAR, activez Drive API dans votre
projet Google Cloud, créez un [client OAuth « Application de bureau »](https://developers.google.com/identity/protocols/oauth2/native-app),
puis sélectionnez son JSON avec **Connecter Google**. Si le projet est en mode
test, le compte doit figurer dans la liste des utilisateurs de test. L'extension
utilise les droits de ce compte sur le lien enregistré. Google demande l'e-mail et le mot de passe dans sa propre page. L'extension ne lit ni ne stocke le mot de passe. Le client et les jetons
sont conservés dans le stockage sécurisé de VS Code.

**Synchroniser** propose **Local** (le fichier `mods.json` local), **GitHub**
(la liste de la branche distante suivie) et **CurseForge** (le profil actif).
Local et CurseForge publient uniquement la liste et son document généré si la
branche GitHub est à jour. Pour les fichiers absents, la synchronisation essaie
la source officielle puis cherche le JAR exact sur Drive. Les nouveaux JAR hors
CurseForge sont envoyés lors de la synchronisation si le compte a les droits
d'ajout. GitHub conserve les métadonnées et les empreintes des mods.

Les JAR peuvent se trouver à la racine du dossier Drive ou dans son sous-dossier
`mods/`. L'onglet affiche les imports et leurs configurations locales. Les
fichiers introuvables restent visibles dans la liste avec le motif.

Lorsqu’une synchronisation propose de retirer des JAR du profil, **Oui** déplace le JAR affiché dans `mods-removed/`. **Oui pour tous** valide les retraits restants.

**Nettoyer les configs**, dans le tableau de bord, recherche les configurations dont le nom ne correspond à aucun mod connu. Après confirmation, les fichiers sélectionnés sont déplacés vers `config-removed/` dans le profil ou `.mp/config-removed/` dans le dépôt. La sortie CurseForge Mod Manager indique leur emplacement exact.

**Envoyer les mods locaux** compare les empreintes des JAR du profil déjà
présents sur Drive et propose les versions hors CurseForge à envoyer.

**Créer le ZIP CurseForge**, dans **Plus**, prépare une archive à importer via
**Minecraft → Import** dans CurseForge. Le ZIP référence les mods hébergés actifs
et embarque les fichiers locaux du pack.

## Installation

Recherchez **CurseForge Mod Manager** dans l'onglet Extensions de VS Code, ou ouvrez sa [page Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=arcane-sorcerer.curseforge-mod-manager).

Installation locale depuis le dépôt du modpack :

```powershell
.\mp vscode
```

Ou téléchargez le fichier `.vsix` depuis la dernière [release GitHub](https://github.com/Morgan-gh/MinecraftCurseforgeManager/releases/latest), puis utilisez **Extensions → … → Install from VSIX** dans VS Code.

## Développement

```powershell
node --test
```

Les problèmes et propositions sont suivis dans les [issues GitHub](https://github.com/Morgan-gh/MinecraftCurseforgeManager/issues).
