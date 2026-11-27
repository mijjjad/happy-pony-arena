import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { audit, getActiveSeason, loadMatchRows, matchShape } from '../lib.js';
import { verifyMatch } from '../verify.js';

const router = express.Router();
const here = path.dirname(fileURLToPath(import.meta.url));

const MODE = 'Team Strike · 3v3';
const TEAM_SIZE = 3;
const MAX_SCORE = 4;
const MAX_PROOF_BYTES = 6 * 1024 * 1024;
const proofDir = path.join(here, '..', 'data', 'proofs');
fs.mkdirSync(proofDir, { recursive: true });

function normalizeTeam(list) {
  if (!Array.isArray(list)) return null;
  const cleaned = [];
  for (const entry of list) {
    const username = String(entry?.username || '').trim();
    if (!username) return null;
    cleaned.push({
      username,
      kills: Math.max(0, Math.min(99, Number(entry?.kills) || 0)),
      deaths: Math.max(0, Math.min(99, Number(entry?.deaths) || 0)),
      assists: Math.max(0, Math.min(99, Number(entry?.assists) || 0))
    });
  }
  return cleaned.length === TEAM_SIZE ? cleaned : null;
}

function proofExtension(mime) {
  if (mime === 'png') return 'png';
  if (mime === 'jpeg') return 'jpg';
  if (mime === 'webp') return 'webp';
  return null;
}

function hasImageMagic(buffer, mime) {
  if (mime === 'png') {
    return (
      buffer.length > 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mime === 'jpeg') {
    return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'webp') {
    return (
      buffer.length > 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function saveProofImage(dataUrl) {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!match) throw new Error('Proof image must be a PNG, JPEG or WebP data URL.');
  const mime = match[1].toLowerCase();
  const extension = proofExtension(mime);
  if (!extension) throw new Error('Proof image must be a PNG, JPEG or WebP image.');
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!buffer.length) throw new Error('Proof image is empty.');
  if (buffer.length > MAX_PROOF_BYTES) throw new Error('Proof image must be smaller than 6 MB.');
  if (!hasImageMagic(buffer, mime)) throw new Error('Proof image content does not match its file type.');

  const filename = `match-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${extension}`;
  fs.writeFileSync(path.join(proofDir, filename), buffer);
  return `/proofs/${filename}`;
}

function matchRow(id) {
  return db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name,
              su.username AS submitted_by_name, ru.username AS reviewed_by_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       LEFT JOIN users su ON su.id = m.submitted_by
       LEFT JOIN users ru ON ru.id = m.reviewed_by
       WHERE m.id = ?`
    )
    .get(id);
}

function shapedMatch(id) {
  const row = matchRow(id);
  if (!row) return null;
  const map = loadMatchRows([id]);
  return matchShape(row, map.get(id));
}

router.post('/', requireAuth, (req, res) => {
  const season = getActiveSeason();
  if (!season || season.status !== 'active') {
    return res.status(400).json({ error: 'There is no active season accepting results.' });
  }

  const teamA = normalizeTeam(req.body?.teamA);
  const teamB = normalizeTeam(req.body?.teamB);
  if (!teamA || !teamB) return res.status(400).json({ error: `Both teams need exactly ${TEAM_SIZE} players.` });

  const scoreA = Number(req.body?.scoreA);
  const scoreB = Number(req.body?.scoreB);
  if (
    !Number.isInteger(scoreA) ||
    !Number.isInteger(scoreB) ||
    scoreA < 0 ||
    scoreB < 0 ||
    scoreA > MAX_SCORE ||
    scoreB > MAX_SCORE
  ) {
    return res.status(400).json({ error: `Scores must be whole numbers between 0 and ${MAX_SCORE}.` });
  }
  if (scoreA === scoreB) return res.status(400).json({ error: 'Team Strike cannot end in a draw.' });
  if (Math.max(scoreA, scoreB) !== MAX_SCORE) {
    return res.status(400).json({ error: `The winning team must reach ${MAX_SCORE} rounds.` });
  }

  const usernames = [...teamA, ...teamB].map((player) => player.username);
  if (new Set(usernames.map((name) => name.toLowerCase())).size !== usernames.length) {
    return res.status(400).json({ error: 'A player cannot appear twice in the same match.' });
  }

  const users = db
    .prepare(
      `SELECT id, username, status, is_demo FROM users WHERE username COLLATE NOCASE IN (${usernames.map(() => '?').join(',')})`
    )
    .all(...usernames);
  if (users.length !== usernames.length) {
    return res.status(400).json({ error: 'One or more usernames do not exist.' });
  }
  const inactive = users.find((user) => user.status !== 'active');
  if (inactive) return res.status(400).json({ error: `${inactive.username} is suspended and cannot be rated.` });
  if (process.env.ALLOW_DEMO_MATCHES !== '1') {
    const demoPlayer = users.find((user) => user.is_demo);
    if (demoPlayer) {
      return res.status(400).json({ error: `${demoPlayer.username} is an archived demo account and cannot be in a public match.` });
    }
  }

  const byName = new Map(users.map((user) => [user.username.toLowerCase(), user]));
  const submitterTeam = teamA.some((player) => byName.get(player.username.toLowerCase()).id === req.user.id)
    ? 'A'
    : teamB.some((player) => byName.get(player.username.toLowerCase()).id === req.user.id)
      ? 'B'
      : null;
  if (!submitterTeam) {
    return res.status(400).json({ error: 'You must be listed in one of the two teams to submit this result.' });
  }

  const playedAt = req.body?.playedAt ? new Date(req.body.playedAt) : new Date();
  if (Number.isNaN(playedAt.getTime())) return res.status(400).json({ error: 'Invalid match date.' });
  if (playedAt.getTime() > Date.now() + 5 * 60 * 1000) {
    return res.status(400).json({ error: 'Match date cannot be in the future.' });
  }
  if (playedAt.toISOString() < season.start_at || playedAt.toISOString() > season.end_at) {
    return res.status(400).json({ error: `Match date must fall inside ${season.name}.` });
  }

  const proofUrl = String(req.body?.proofUrl || '').trim().slice(0, 400) || null;
  if (proofUrl && !/^https?:\/\//i.test(proofUrl)) {
    return res.status(400).json({ error: 'Proof link must start with http:// or https://' });
  }

  let proofPath = null;
  const proofImage = String(req.body?.proofImage || '');
  if (proofImage) {
    try {
      proofPath = saveProofImage(proofImage);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
  }
  if (!proofPath && !proofUrl) {
    return res.status(400).json({ error: 'Attach a scoreboard screenshot or a proof link.' });
  }

  const notes = String(req.body?.notes || '').trim().slice(0, 500) || null;
  const teamAName = String(req.body?.teamAName || '').trim().slice(0, 24) || 'Team A';
  const teamBName = String(req.body?.teamBName || '').trim().slice(0, 24) || 'Team B';
  const winner = scoreA > scoreB ? 'A' : 'B';
  const now = new Date().toISOString();

  const create = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO matches (season_id, mode, team_a_name, team_b_name, team_a_score, team_b_score, winner,
          status, source, is_public, played_at, created_at, submitted_by, notes, proof_url, proof_path,
          confirm_a_by, confirm_a_at, confirm_b_by, confirm_b_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 'manual', 1, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?)`
      )
      .run(
        season.id,
        MODE,
        teamAName,
        teamBName,
        scoreA,
        scoreB,
        winner,
        playedAt.toISOString(),
        now,
        req.user.id,
        notes,
        proofUrl,
        proofPath,
        submitterTeam === 'A' ? req.user.id : null,
        submitterTeam === 'A' ? now : null,
        submitterTeam === 'B' ? req.user.id : null,
        submitterTeam === 'B' ? now : null
      );
    const matchId = result.lastInsertRowid;
    const insertPlayer = db.prepare(
      `INSERT INTO match_players (match_id, user_id, team, kills, deaths, assists, score, mvp)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
    );

    teamA.forEach((player) => {
      const user = byName.get(player.username.toLowerCase());
      insertPlayer.run(matchId, user.id, 'A', player.kills, player.deaths, player.assists, player.kills * 100 + player.assists * 25);
    });
    teamB.forEach((player) => {
      const user = byName.get(player.username.toLowerCase());
      insertPlayer.run(matchId, user.id, 'B', player.kills, player.deaths, player.assists, player.kills * 100 + player.assists * 25);
    });

    return matchId;
  });

  const matchId = create();
  audit(req.user.id, 'match.submit', `Match #${matchId} submitted (${scoreA}-${scoreB}).`);

  res.status(201).json({ match: shapedMatch(matchId) });
});

router.post('/:id/confirm', requireAuth, (req, res) => {
  const matchId = Number(req.params.id);
  const decision = String(req.body?.decision || 'confirm').toLowerCase();
  if (!['confirm', 'dispute'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be confirm or dispute.' });
  }

  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return res.status(404).json({ error: 'Match not found.' });
  if (match.status !== 'pending') {
    return res.status(400).json({ error: 'Only pending results can be confirmed or disputed.' });
  }
  if (match.disputed_at) {
    return res.status(400).json({ error: 'This result is already disputed and waiting for admin review.' });
  }

  const player = db
    .prepare('SELECT team FROM match_players WHERE match_id = ? AND user_id = ?')
    .get(matchId, req.user.id);
  if (!player) return res.status(403).json({ error: 'Only players listed in this match can confirm it.' });

  if (decision === 'dispute') {
    const reason = String(req.body?.reason || '').trim().slice(0, 300) || 'A player disputed this result.';
    db.prepare('UPDATE matches SET disputed_at = ?, dispute_reason = ? WHERE id = ?').run(
      new Date().toISOString(),
      reason,
      matchId
    );
    audit(req.user.id, 'match.dispute', `Match #${matchId} disputed: ${reason}`);
    return res.json({
      ok: true,
      match: shapedMatch(matchId),
      needsReview: true,
      message: 'Dispute saved. An admin must resolve it before rating moves.'
    });
  }

  const now = new Date().toISOString();
  let newlyConfirmed = false;
  const confirm = db.transaction(() => {
    const current = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
    if (player.team === 'A' && !current.confirm_a_at) {
      db.prepare('UPDATE matches SET confirm_a_by = ?, confirm_a_at = ? WHERE id = ?').run(req.user.id, now, matchId);
      newlyConfirmed = true;
    } else if (player.team === 'B' && !current.confirm_b_at) {
      db.prepare('UPDATE matches SET confirm_b_by = ?, confirm_b_at = ? WHERE id = ?').run(req.user.id, now, matchId);
      newlyConfirmed = true;
    }
    return db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  });

  const updated = confirm();
  if (newlyConfirmed) {
    audit(req.user.id, 'match.confirm', `Match #${matchId}: team ${player.team} confirmed the result.`);
  }

  const bothConfirmed = Boolean(updated.confirm_a_at && updated.confirm_b_at);
  let autoVerified = false;
  if (bothConfirmed) {
    if (!updated.proof_path && !updated.proof_url) {
      return res.json({
        ok: true,
        match: shapedMatch(matchId),
        needsReview: true,
        message: 'Both teams confirmed, but this result has no evidence. An admin must review it.'
      });
    }
    try {
      verifyMatch(matchId, null, { auto: true });
      autoVerified = true;
    } catch (error) {
      return res.status(409).json({
        error: error.message,
        match: shapedMatch(matchId),
        confirmationSaved: true
      });
    }
  }

  res.json({ ok: true, match: shapedMatch(matchId), autoVerified });
});

router.get('/mine', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       WHERE m.submitted_by = ? ORDER BY m.created_at DESC LIMIT 12`
    )
    .all(req.user.id);
  const map = loadMatchRows(rows.map((row) => row.id));
  res.json({ matches: rows.map((row) => matchShape(row, map.get(row.id))) });
});

export default router;
