const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const auth = require('./drive-auth');
const shared = require('./shared-mods');

async function sha1(file) {
  const digest = crypto.createHash('sha1');
  for await (const chunk of fs.createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}

async function openFolder(config, secrets) {
  const link = shared.parseDriveFolderLink(config?.url || '');
  if (!link) throw new Error('Configure le lien dans l’onglet Google Drive.');
  const token = await auth.getToken(secrets);
  if (!token) {
    const files = await shared.listSharedJars({ url: link.href });
    return { files, token: null, folder: null, write: false };
  }
  const folder = await auth.inspectFolder(auth.folderFromLink(link), token);
  if (!folder.read) throw new Error('Ce compte ne peut pas lire le dossier Google Drive.');
  const files = await auth.listJars(folder, token);
  return { files, token, folder, write: folder.write };
}

async function downloadJar(file, directory, token, targetName = file.name) {
  if (!shared.isJarName(targetName)) throw new Error('Nom de JAR invalide.');
  if (file.authenticated) {
    if (file.capabilities?.canDownload === false) throw new Error('Téléchargement interdit par le partage Drive.');
    return auth.download(file, path.join(directory, targetName), token);
  }
  return shared.stageJar(file, directory, targetName);
}

function findSharedJar(files, jar) {
  return files.find((file) => file.sha1Checksum && file.sha1Checksum.toLowerCase() === jar.sha1.toLowerCase());
}

async function uploadLocalJars(plan, directory, connection, log, progress = () => {}) {
  const files = connection?.files || [];
  const entries = new Map(plan.list.mods.map((mod) => [String(mod.fileID), mod]));
  const queued = (plan.uploads || []).filter((file) => !findSharedJar(files, file));
  const total = queued.reduce((sum, file) => sum + (file.bytes || 0), 0);
  let processed = 0;
  let uploaded = 0;
  let failed = 0;
  let present = 0;
  for (const file of plan.uploads || []) {
    const entry = entries.get(String(file.fileID));
    const wasQueued = queued.includes(file);
    try {
      const already = findSharedJar(files, file);
      if (already) {
        entry.driveId = already.id;
        present++;
      } else {
        if (!connection?.write) throw new Error('Un compte Google avec le droit d’ajout est nécessaire.');
        const uploadPath = path.join(directory, 'upload-' + file.fileID + '.jar');
        await fs.promises.copyFile(file.path, uploadPath, fs.constants.COPYFILE_EXCL);
        if (await sha1(uploadPath) !== file.sha1) throw new Error('Le JAR local a changé depuis la préparation.');
        progress({ loaded: processed, total, name: file.fileName });
        const remote = await auth.upload(connection.folder, { ...file, path: uploadPath }, connection.token, (bytes) => {
          progress({ loaded: processed + Math.min(bytes, file.bytes || 0), total, name: file.fileName });
        });
        files.push(remote);
        entry.driveId = remote.id;
        uploaded++;
        log('Envoyé vers Google Drive : ' + file.fileName);
      }
      delete entry.drivePending;
    } catch (error) {
      failed++;
      log(file.fileName + ' : ' + error.message);
    } finally {
      if (wasQueued) processed += file.bytes || 0;
    }
  }
  return { uploaded, present, failed };
}

async function transferPlan(plan, directory, config, secrets, log) {
  const missing = (plan.missing || []).filter((mod) => mod.folder === 'mods' && mod.fileName.toLowerCase().endsWith('.jar'));
  const uploads = plan.uploads || [];
  plan.reasons = (plan.missing || []).filter((mod) => !missing.includes(mod))
    .map((mod) => ({ fileID: mod.fileID, reason: 'Fichier indisponible à la source officielle.' }));
  if (!missing.length && !uploads.length) return { downloaded: 0, uploaded: 0, pending: 0 };
  let connection;
  let error;
  try { connection = await openFolder(config, secrets); }
  catch (e) { error = e.message; log('Google Drive : ' + error); }
  const files = connection?.files || [];
  const byID = new Map(plan.list.mods.map((mod) => [String(mod.fileID), mod]));
  let downloaded = 0;
  for (const mod of missing) {
    const name = mod.fileName.toLowerCase();
    const candidates = files.filter((file) => file.name.toLowerCase() === name || (mod.driveId && file.id === mod.driveId));
    let reason = error || 'JAR absent de Google Drive.';
    const target = String(mod.fileID) + '.jar';
    const output = path.join(directory, target);
    if (!/^[\da-f]{40}$/i.test(mod.sha1 || '')) {
      reason = 'Empreinte de référence absente de mods.json. Version Drive impossible à vérifier.';
    } else {
      for (const file of candidates) {
        try {
          if (file.sha1Checksum && file.sha1Checksum !== mod.sha1.toLowerCase()) throw new Error('Version Drive différente de celle de la liste.');
          await downloadJar(file, directory, connection?.token, target);
          if (await sha1(output) !== mod.sha1.toLowerCase()) throw new Error('Version Drive différente de celle de la liste.');
          const entry = byID.get(String(mod.fileID));
          entry.driveImported = true;
          if (file.id) entry.driveId = file.id;
          downloaded++;
          reason = null;
          log('Téléchargé depuis Google Drive : ' + mod.fileName);
          break;
        } catch (e) {
          reason = e.message;
          await fs.promises.rm(output, { force: true });
        }
      }
    }
    if (reason) {
      const official = mod.projectID > 0 ? 'CurseForge indisponible. ' : mod.url ? 'Téléchargement officiel indisponible. ' : 'Mod hors CurseForge. ';
      plan.reasons.push({ fileID: mod.fileID, reason: official + reason });
    }
  }
  const sent = await uploadLocalJars(plan, directory, connection, log);
  return { downloaded, uploaded: sent.uploaded, pending: sent.failed };
}

module.exports = { openFolder, downloadJar, transferPlan, uploadLocalJars, findSharedJar };
