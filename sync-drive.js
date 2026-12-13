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

async function testConnection(config, secrets) {
  const connection = await openFolder(config, secrets);
  const result = { read: true, files: connection.files.length, write: false, uploaded: false, cleaned: false };
  if (!connection.token) {
    result.reason = 'Connecte un compte Google pour tester l’envoi.';
    return result;
  }
  if (!connection.write) {
    result.reason = 'Le compte peut lire le dossier, mais Google Drive refuse l’ajout.';
    return result;
  }
  const directory = await fs.promises.mkdtemp(path.join(require('os').tmpdir(), 'modpack-drive-test-'));
  const filePath = path.join(directory, '.modpack-connection-test.jar');
  const contents = Buffer.from('CurseForge Mod Manager connection test\n', 'utf8');
  await fs.promises.writeFile(filePath, contents, { flag: 'wx' });
  const sha1Value = crypto.createHash('sha1').update(contents).digest('hex');
  try {
    const uploaded = await auth.upload(connection.folder, {
      fileName: path.basename(filePath), path: filePath, sha1: sha1Value,
    }, connection.token);
    result.write = true;
    result.uploaded = true;
    if (uploaded.capabilities?.canDelete === false) {
      result.reason = 'Envoi réussi, mais Google Drive interdit la suppression automatique du fichier de test.';
      return result;
    }
    await auth.deleteFile(uploaded, connection.token);
    result.cleaned = true;
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
  return result;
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

function findVersionConflicts(plan, files) {
  const byName = new Map();
  for (const file of files || []) {
    const key = file.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(file);
  }
  return (plan.uploads || []).flatMap((local) => (byName.get(local.fileName.toLowerCase()) || [])
    .filter((remote) => remote.sha1Checksum && remote.sha1Checksum.toLowerCase() !== local.sha1.toLowerCase())
    .map((remote) => ({ local, remote })));
}

async function findDriveVersionConflicts(plan, files, directory, token) {
  const candidates = [];
  const byName = new Map();
  for (const file of files || []) {
    const key = file.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(file);
  }
  for (const local of plan.uploads || []) {
    for (const remote of byName.get(local.fileName.toLowerCase()) || []) {
      if (!remote.sha1Checksum) {
        const probe = path.join(directory, '.drive-conflict-' + crypto.createHash('sha1').update(remote.name + (remote.id || remote.source || '')).digest('hex') + '.jar');
        try {
          await downloadJar(remote, directory, token, path.basename(probe));
          remote.sha1Checksum = await sha1(probe);
        } catch { continue; }
        finally { await fs.promises.rm(probe, { force: true }); }
      }
      if (remote.sha1Checksum.toLowerCase() !== local.sha1.toLowerCase()) candidates.push({ local, remote });
    }
  }
  return candidates;
}

function localFileId(sha1Value) {
  return -parseInt(String(sha1Value).slice(0, 7), 16);
}

async function resolveVersionConflicts(plan, directory, connection, resolveConflict, log) {
  const conflicts = await findDriveVersionConflicts(plan, connection?.files, directory, connection?.token);
  for (const conflict of conflicts) {
    const choice = await resolveConflict(conflict);
    if (!choice) throw new Error('Résolution des versions annulée.');
    if (choice === 'local') {
      if (!connection.token || !connection.write) throw new Error('Connecte un compte Google avec le droit de suppression pour remplacer la version Drive.');
      if (conflict.remote.capabilities?.canDelete === false) throw new Error('La version Drive ne peut pas être supprimée avec ce compte.');
      await auth.deleteFile(conflict.remote, connection.token);
      connection.files = connection.files.filter((file) => file.id !== conflict.remote.id);
      log(`Version Drive supprimée : ${conflict.remote.name} (${conflict.remote.sha1Checksum})`);
      continue;
    }
    if (!conflict.remote.authenticated || !connection.token) throw new Error('La version Drive sélectionnée nécessite un compte Google connecté.');
    const entry = plan.list.mods.find((mod) => String(mod.fileID) === String(conflict.local.fileID));
    if (!entry) continue;
    const sha1Value = conflict.remote.sha1Checksum.toLowerCase();
    const targetName = conflict.remote.name;
    const target = path.join(directory, String(localFileId(sha1Value)) + '.jar');
    await downloadJar(conflict.remote, directory, connection.token, path.basename(target));
    await fs.promises.rm(conflict.local.path, { force: true });
    entry.fileID = localFileId(sha1Value);
    entry.fileName = targetName;
    entry.sha1 = sha1Value;
    entry.driveId = conflict.remote.id;
    entry.driveImported = true;
    delete entry.drivePending;
    plan.uploads = plan.uploads.filter((file) => file !== conflict.local);
    log(`Version locale remplacée par Google Drive : ${targetName} (${sha1Value})`);
  }
  return conflicts.length;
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

async function transferPlan(plan, directory, config, secrets, log, resolveConflict = null) {
  const missing = (plan.missing || []).filter((mod) => mod.folder === 'mods' && mod.fileName.toLowerCase().endsWith('.jar'));
  const uploads = plan.uploads || [];
  plan.reasons = (plan.missing || []).filter((mod) => !missing.includes(mod))
    .map((mod) => ({ fileID: mod.fileID, reason: 'Fichier indisponible à la source officielle.' }));
  if (!missing.length && !uploads.length) return { downloaded: 0, uploaded: 0, pending: 0, conflicts: 0 };
  let connection;
  let error;
  try { connection = await openFolder(config, secrets); }
  catch (e) { error = e.message; log('Google Drive : ' + error); }
  const files = connection?.files || [];
  let conflicts = 0;
  if (connection && resolveConflict && uploads.length) {
    conflicts = await resolveVersionConflicts(plan, directory, connection, resolveConflict, log);
  }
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
  return { downloaded, uploaded: sent.uploaded, pending: sent.failed, conflicts };
}

module.exports = { openFolder, testConnection, downloadJar, transferPlan, uploadLocalJars, findSharedJar, findVersionConflicts, findDriveVersionConflicts };
