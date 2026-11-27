const base = process.env.TEST_BASE || 'http://127.0.0.1:27312';
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function login(identifier, password) {
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier, password })
  });
  const body = await response.json();
  const cookie = (response.headers.get('set-cookie') || '').split(';')[0];
  if (!response.ok) throw new Error(`login ${identifier} failed: ${JSON.stringify(body)}`);
  return { cookie, body };
}

async function call(cookie, method, path, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

const results = [];
function record(name, passed, detail) {
  results.push({ name, passed, detail });
  if (!passed) throw new Error(`${name}: ${detail}`);
}

const pony = await login('Pony', 'admin1234');
const kuro = await login('KuroSniper', 'demo1234');

record('admin login', Boolean(pony.cookie), pony.body.user?.username);
const beforePony = pony.body.rating || {};
const beforeKuro = kuro.body.rating || {};

const roster = {
  teamAName: 'Pony Unit',
  teamBName: 'Test Squad',
  scoreA: 4,
  scoreB: 1,
  teamA: [
    { username: 'Pony', kills: 12, deaths: 4, assists: 3 },
    { username: 'VoidStrike', kills: 8, deaths: 6, assists: 2 },
    { username: 'NEO_Snap', kills: 10, deaths: 5, assists: 1 }
  ],
  teamB: [
    { username: 'KuroSniper', kills: 7, deaths: 9, assists: 2 },
    { username: 'GhostPixel', kills: 5, deaths: 10, assists: 1 },
    { username: 'RektByAll', kills: 4, deaths: 11, assists: 3 }
  ],
  playedAt: new Date().toISOString(),
  proofImage: png,
  notes: 'automated 3v3 flow test'
};

const submitted = await call(pony.cookie, 'POST', '/api/matches', roster);
record('submit 3v3', submitted.status === 201, submitted.status);
const match = submitted.data.match;
record('mode is Team Strike 3v3', match?.mode === 'Team Strike · 3v3', match?.mode);
record('three players per team', match?.teamA.length === 3 && match?.teamB.length === 3, `${match?.teamA.length}/${match?.teamB.length}`);
record('submitter team auto-confirmed', Boolean(match?.confirmAAt) && !match?.confirmBAt, JSON.stringify({ a: match?.confirmAAt, b: match?.confirmBAt }));
record('pending before opponent confirms', match?.status === 'pending', match?.status);

const confirmed = await call(kuro.cookie, 'POST', `/api/matches/${match.id}/confirm`, { decision: 'confirm' });
record('opponent confirm succeeds', confirmed.status === 200, confirmed.status);
record('both teams auto-verify', confirmed.data.autoVerified === true, JSON.stringify(confirmed.data));
record('match is verified', confirmed.data.match?.status === 'verified', confirmed.data.match?.status);
record('auto verified flag set', confirmed.data.match?.autoVerified === true, confirmed.data.match?.autoVerified);

const mePony = await call(pony.cookie, 'GET', '/api/auth/me');
record('winner gains one win', mePony.data.rating?.wins === beforePony.wins + 1, JSON.stringify({ before: beforePony.wins, after: mePony.data.rating?.wins }));
record('winner rating moved up', mePony.data.rating?.elo > beforePony.elo, JSON.stringify({ before: beforePony.elo, after: mePony.data.rating?.elo }));

const meKuro = await call(kuro.cookie, 'GET', '/api/auth/me');
record('loser gains one loss', meKuro.data.rating?.losses === beforeKuro.losses + 1, JSON.stringify({ before: beforeKuro.losses, after: meKuro.data.rating?.losses }));
record('loser rating moved down', meKuro.data.rating?.elo < beforeKuro.elo, JSON.stringify({ before: beforeKuro.elo, after: meKuro.data.rating?.elo }));

const publicMatch = await call(null, 'GET', `/api/matches/${match.id}`);
record('verified match is public', publicMatch.status === 200 && publicMatch.data.match?.proofImageUrl, publicMatch.status);
record('proof image is attached', Boolean(publicMatch.data.match?.proofImageUrl), publicMatch.data.match?.proofImageUrl);

const overview = await call(null, 'GET', '/api/overview');
record('public overview counts verified matches', overview.data.stats?.verifiedMatches >= 1, overview.data.stats);
record('public feed contains this match', overview.data.feed?.some((item) => item.id === match.id) === true, overview.data.feed?.map((item) => item.id));

const allMatches = await call(null, 'GET', '/api/matches?status=all');
record('old 5v5 archive is hidden', !(allMatches.data.matches || []).some((item) => String(item.mode).includes('5v5')), allMatches.data.matches?.map((item) => item.mode));

const oldSeason = await call(null, 'GET', '/api/seasons/3');
record('old 5v5 season is hidden', oldSeason.status === 404, oldSeason.status);

const demoProfile = await call(null, 'GET', '/api/players/KuroSniper');
record('demo profile hidden from public', demoProfile.status === 404, demoProfile.status);
const adminDemoProfile = await call(pony.cookie, 'GET', '/api/players/KuroSniper');
record('admin can inspect demo profile', adminDemoProfile.status === 200, adminDemoProfile.status);

const invalidScore = await call(pony.cookie, 'POST', '/api/matches', { ...roster, scoreA: 5, scoreB: 3, notes: 'invalid score' });
record('5v5 score rejected', invalidScore.status === 400, invalidScore.data);
const invalidRoster = await call(pony.cookie, 'POST', '/api/matches', { ...roster, teamA: roster.teamA.slice(0, 2), notes: 'invalid roster' });
record('two-player team rejected', invalidRoster.status === 400, invalidRoster.data);
const noProof = await call(pony.cookie, 'POST', '/api/matches', { ...roster, proofImage: undefined, notes: 'no proof' });
record('missing proof rejected', noProof.status === 400, noProof.data);

const disputeSubmission = await call(pony.cookie, 'POST', '/api/matches', { ...roster, notes: 'dispute flow test' });
record('dispute test match created', disputeSubmission.status === 201, disputeSubmission.status);
const disputed = await call(kuro.cookie, 'POST', `/api/matches/${disputeSubmission.data.match.id}/confirm`, {
  decision: 'dispute',
  reason: 'scoreboard does not match'
});
record('dispute is accepted', disputed.status === 200 && disputed.data.needsReview === true, disputed.data);
record('dispute stays pending', disputed.data.match?.status === 'pending' && Boolean(disputed.data.match?.disputedAt), disputed.data.match?.status);

const adminOverview = await call(pony.cookie, 'GET', '/api/admin/overview');
record('admin counts published match', adminOverview.data.counts?.matches >= 1, adminOverview.data.counts);
record('admin queue contains a dispute', adminOverview.data.counts?.pending >= 1, adminOverview.data.counts?.pending);

console.log(JSON.stringify({ ok: results.every((item) => item.passed), results }, null, 2));
